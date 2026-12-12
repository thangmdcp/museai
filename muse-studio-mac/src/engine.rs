use crate::{
    browser::is_muse_url,
    cdp::{self, Cdp},
    store::{self, id, now, text, Store},
    Shared,
};
use anyhow::{bail, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{collections::HashSet, time::Duration};
use tokio::{
    io::AsyncWriteExt,
    sync::{OwnedMutexGuard, OwnedSemaphorePermit},
};
use tokio_util::sync::CancellationToken;

const HYDRATE: &str = include_str!("../resources/scripts/js_hydration_state.js");
const STATUS: &str = include_str!("../resources/scripts/js_poll_agent_status.js");
const ATTACHMENTS: &str = include_str!("../resources/scripts/js_get_attachments.js");
const SESSION: &str = include_str!("../resources/scripts/session.js");
const WAKE: &str = include_str!("../resources/scripts/wake.js");

pub fn model_kind(model: &str) -> &'static str {
    let m = model.to_lowercase();
    if ["image", "dall", "flux", "draw"]
        .iter()
        .any(|s| m.contains(s))
    {
        "image"
    } else if ["video", "sora", "veo"].iter().any(|s| m.contains(s)) {
        "video"
    } else {
        "chat"
    }
}

pub async fn resolve_image_value(
    client: &reqwest::Client,
    val: &Value,
    role: &str,
    default_name: &str,
) -> Option<Value> {
    // 1. Object with b64
    if let Some(b64) = val.get("b64").and_then(|v| v.as_str()) {
        if !b64.trim().is_empty() {
            let mut res = val.clone();
            res["role"] = json!(role);
            if res.get("name").is_none() {
                res["name"] = json!(default_name);
            }
            if res.get("mime").is_none() {
                res["mime"] = json!("image/jpeg");
            }
            return Some(res);
        }
    }

    // 2. String
    if let Some(s) = val.as_str() {
        let s = s.trim();
        if s.is_empty() {
            return None;
        }

        // 2a. Data URI: "data:image/...;base64,..."
        if s.starts_with("data:image/") {
            if let Some((header, b64_data)) = s.split_once(',') {
                let mime = header
                    .trim_start_matches("data:")
                    .split(';')
                    .next()
                    .unwrap_or("image/jpeg")
                    .trim();
                let b64 = b64_data.trim();
                if !b64.is_empty() {
                    return Some(json!({
                        "name": default_name,
                        "mime": mime,
                        "b64": b64,
                        "role": role,
                    }));
                }
            }
        }

        // 2b. HTTP / HTTPS URL
        if s.starts_with("http://") || s.starts_with("https://") {
            let fetch_res = client
                .get(s)
                .header(
                    "User-Agent",
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                )
                .send()
                .await;
            if let Ok(resp) = fetch_res {
                if resp.status().is_success() {
                    let mime = resp
                        .headers()
                        .get(reqwest::header::CONTENT_TYPE)
                        .and_then(|v| v.to_str().ok())
                        .map(|m| {
                            m.split(';')
                                .next()
                                .unwrap_or("image/jpeg")
                                .trim()
                                .to_string()
                        })
                        .unwrap_or_else(|| "image/jpeg".to_string());
                    if let Ok(bytes) = resp.bytes().await {
                        if !bytes.is_empty() && bytes.len() <= 20 * 1024 * 1024 {
                            return Some(json!({
                                "name": default_name,
                                "mime": mime,
                                "b64": STANDARD.encode(&bytes),
                                "role": role,
                            }));
                        }
                    }
                }
            }
        }

        // 2c. Raw base64 string
        if s.len() > 100 && !s.contains('/') && !s.contains(' ') {
            return Some(json!({
                "name": default_name,
                "mime": "image/jpeg",
                "b64": s,
                "role": role,
            }));
        }
    }

    None
}

pub async fn resolve_payload_references(client: &reqwest::Client, p: &mut Value) {
    let mut resolved = Vec::new();

    // 1. Character images: characterImages (array) or characterImage / modelImage (single)
    if let Some(char_arr) = p.get("characterImages").and_then(|v| v.as_array()).cloned() {
        for (i, cv) in char_arr.iter().enumerate() {
            if let Some(item) =
                resolve_image_value(client, cv, "character", &format!("character_{}.jpg", i + 1))
                    .await
            {
                resolved.push(item);
            }
        }
    } else {
        let char_val = p
            .get("characterImage")
            .or_else(|| p.get("modelImage"))
            .cloned();
        if let Some(cv) = char_val {
            if let Some(item) =
                resolve_image_value(client, &cv, "character", "character_kol.jpg").await
            {
                resolved.push(item);
            }
        }
    }

    // 2. Product images: productImages (array) or productImage (single)
    if let Some(prod_arr) = p.get("productImages").and_then(|v| v.as_array()).cloned() {
        for (i, pv) in prod_arr.iter().enumerate() {
            if let Some(item) =
                resolve_image_value(client, pv, "product", &format!("product_{}.jpg", i + 1)).await
            {
                resolved.push(item);
            }
        }
    } else if let Some(pv) = p.get("productImage").cloned() {
        if let Some(item) = resolve_image_value(client, &pv, "product", "product_1.jpg").await {
            resolved.push(item);
        }
    }

    // 3. Reference images: referenceImages (array) or referenceImage (single)
    if let Some(ref_arr) = p.get("referenceImages").and_then(|v| v.as_array()).cloned() {
        for (i, rv) in ref_arr.iter().enumerate() {
            let role = rv
                .get("role")
                .and_then(|r| r.as_str())
                .unwrap_or("reference");
            if let Some(item) =
                resolve_image_value(client, rv, role, &format!("ref_{}.jpg", i + 1)).await
            {
                resolved.push(item);
            }
        }
    } else if let Some(rv) = p.get("referenceImage").cloned() {
        let role = if resolved.iter().any(|r| r["role"] == "product") {
            "reference"
        } else {
            "product"
        };
        if let Some(item) = resolve_image_value(client, &rv, role, "product_1.jpg").await {
            resolved.push(item);
        }
    }

    // Remove temporary keys from payload
    if let Some(obj) = p.as_object_mut() {
        obj.remove("characterImages");
        obj.remove("characterImage");
        obj.remove("modelImage");
        obj.remove("productImages");
        obj.remove("productImage");
        obj.remove("referenceImage");
    }

    p["referenceImages"] = json!(resolved);
}

pub fn normalize_payload(mut p: Value, kind: &str) -> Result<Value> {
    if kind == "video" && p["creativeWorkflow"] == "muse_direct" {
        crate::brief::apply(&mut p)?;
    }
    if text(&p, "prompt", "").trim().is_empty() {
        bail!("Prompt không được để trống");
    }
    if text(&p, "prompt", "").len() > 200_000 {
        bail!("Prompt quá dài");
    }
    let mut refs = p["referenceImages"].as_array().cloned().unwrap_or_default();
    for (key, role) in [
        ("characterImage", "character"),
        ("productImage", "product"),
        ("referenceImage", "reference"),
    ] {
        if p[key]["b64"].is_string() {
            let mut v = p[key].clone();
            v["role"] = json!(role);
            refs.push(v);
        }
    }
    if refs.len() > 8
        || refs
            .iter()
            .any(|r| r["b64"].as_str().is_none_or(|b| b.len() > 28 * 1024 * 1024))
    {
        bail!("Tối đa 8 ảnh tham chiếu, mỗi ảnh tối đa 20 MB");
    }
    p["referenceImages"] = json!(refs);
    for key in [
        "characterImages",
        "characterImage",
        "modelImage",
        "productImages",
        "productImage",
        "referenceImage",
    ] {
        if let Some(obj) = p.as_object_mut() {
            obj.remove(key);
        }
    }
    p["mode"] = json!(kind);
    if kind == "video" {
        if p["characterMode"].is_string() {
            let count = p["referenceImages"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|r| r["role"] == "character")
                .count();
            crate::dialogue::character_mode(
                text(&p, "characterMode", ""),
                count,
                p["povPercent"] == 100 || p["cameraFocus"] == "pov",
            )?;
            if p["characterMode"] == "generated" {
                p.as_object_mut().unwrap().remove("voiceSample");
            }
        }
        crate::creative::validate_submission(&mut p)?;
    }
    if p["model"].is_null() {
        p["model"] = json!(match kind {
            "video" => "muse-video",
            "image" => "muse-image",
            _ => "muse-spark",
        });
    }
    Ok(p)
}
pub(crate) async fn resolve_local_kol_references(app: &Shared, p: &mut Value) {
    let mut keys: Vec<String> = Vec::new();
    for arr_key in ["characterImages", "referenceImages"] {
        if let Some(arr) = p.get(arr_key).and_then(Value::as_array) {
            for v in arr {
                if let Some(s) = v.as_str() {
                    if s.contains("/admin/kol-image/") {
                        keys.push(s.to_string());
                    }
                }
            }
        }
    }
    for key in ["characterImage", "modelImage", "kolImage"] {
        if let Some(s) = p.get(key).and_then(Value::as_str) {
            if s.contains("/admin/kol-image/") {
                keys.push(s.to_string());
            }
        }
    }
    if keys.is_empty() {
        return;
    }
    let (resolved_map, label_map): (
        std::collections::HashMap<String, String>,
        std::collections::HashMap<String, String>,
    ) = {
        let store = app.store.lock().await;
        let mut data_map = std::collections::HashMap::new();
        let mut names_map = std::collections::HashMap::new();
        for k in keys {
            if let Some(data) = store.resolve_kol_data_uri(&k) {
                data_map.insert(k.clone(), data);
            }
            if let Some(name) = store.resolve_kol_name(&k) {
                names_map.insert(k, name);
            }
        }
        (data_map, names_map)
    };
    if resolved_map.is_empty() && label_map.is_empty() {
        return;
    }
    let needs_labels = p
        .get("characterLabels")
        .and_then(Value::as_array)
        .is_none_or(|a| a.is_empty());
    let mut derived_labels: Vec<String> = Vec::new();
    if let Some(arr) = p.get_mut("characterImages").and_then(Value::as_array_mut) {
        for item in arr {
            if let Some(s) = item.as_str() {
                if needs_labels {
                    derived_labels.push(label_map.get(s).cloned().unwrap_or_default());
                }
                if let Some(data) = resolved_map.get(s) {
                    *item = json!(data);
                }
            }
        }
    }
    for key in ["characterImage", "modelImage", "kolImage"] {
        if let Some(s) = p.get(key).and_then(Value::as_str).map(str::to_string) {
            if needs_labels && derived_labels.is_empty() {
                if let Some(name) = label_map.get(&s) {
                    derived_labels.push(name.clone());
                }
            }
            if let Some(data) = resolved_map.get(&s) {
                p[key] = json!(data);
            }
        }
    }
    if needs_labels && derived_labels.iter().any(|l| !l.is_empty()) {
        p["characterLabels"] = json!(derived_labels);
    }
}

pub async fn submit(app: Shared, mut payload: Value, kind: &str) -> Result<Value> {
    if payload["controlledChild"] == true {
        bail!("Trường tác vụ con chỉ dùng nội bộ");
    }
    if kind == "video" && payload["creativeWorkflow"] == "muse_controlled" {
        return crate::controlled::submit(app, payload).await;
    }
    if app.shutdown.is_cancelled() {
        bail!("App đang thoát");
    }
    if kind == "video" && text(&payload, "variationSeed", "").is_empty() {
        let generated_seed = format!("srv_{}", uuid::Uuid::new_v4().simple());
        payload["variationSeed"] = json!(generated_seed);
        if let Some(ci) = payload.get_mut("creativeInput").and_then(Value::as_object_mut) {
            ci.entry("variationSeed").or_insert_with(|| json!(generated_seed));
        }
    }
    resolve_local_kol_references(&app, &mut payload).await;
    resolve_payload_references(&app.client, &mut payload).await;
    let mut p = normalize_payload(payload, kind)?;
    let linked = text(&p, "linkedImageFilename", "").to_string();
    if !linked.is_empty() {
        let path = app.store.lock().await.media_path(&linked)?;
        let data = tokio::fs::read(&path).await?;
        if data.len() > 20 * 1024 * 1024 {
            bail!("Ảnh liên kết quá lớn");
        }
        let mime = mime_guess::from_path(path)
            .first_or_octet_stream()
            .to_string();
        p["referenceImages"].as_array_mut().unwrap().push(
            json!({"name":linked,"mime":mime,"b64":STANDARD.encode(data),"role":"reference"}),
        );
    }
    let task =
        {
            let mut store = app.store.lock().await;
            if p["creativeWorkflow"] == "muse_direct" && !text(&p, "rowId", "").is_empty() {
                if let Some(existing) = store.tasks.iter().rev().find(|t| {
                    t["type"] == "video" && t["row_id"] == p["rowId"] && store::is_pending(t)
                }) {
                    return Ok(Store::public_task(existing));
                }
            }
            store.create_task(kind, p)?
        };
    launch_worker(app, task.clone(), false).await;
    Ok(Store::public_task(&task))
}

/// Extract the last 1..=99 percentage value preceding `%` in Muse status strings.
fn extract_percent_from_text(input: &str) -> Option<u64> {
    let bytes = input.as_bytes();
    let mut found: Option<u64> = None;
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'%' {
            let mut j = idx;
            while j > 0 && bytes[j - 1] == b' ' {
                j -= 1;
            }
            let mut start = j;
            while start > 0 && bytes[start - 1].is_ascii_digit() {
                start -= 1;
            }
            if start < j {
                if let Ok(val) = input[start..j].parse::<u64>() {
                    if (1..=99).contains(&val) {
                        found = Some(val);
                    }
                }
            }
        }
    }
    found
}

pub async fn launch_worker(app: Shared, task: Value, recover: bool) {
    let task_id = text(&task, "id", "").to_string();
    let token = CancellationToken::new();
    // Recovery requests and startup recovery can race. Only one worker may
    // monitor a task, including while it waits for its account's slot.
    {
        let mut workers = app.cancellations.lock().await;
        if workers.contains_key(&task_id) {
            return;
        }
        workers.insert(task_id.clone(), token.clone());
    }
    tokio::spawn(async move {
        let account_id = text(&task, "account_id", "").to_string();
        let outcome = tokio::select! {
            _=token.cancelled()=>Err(anyhow::anyhow!("Đã hủy tác vụ")),
            _=app.shutdown.cancelled()=>Err(anyhow::anyhow!("App đang thoát")),
            r=async{
                let _slot=acquire_slot(&app,&account_id).await?;
                app.task_update(&task_id,json!({"status":"running","stage":if recover{"recovering"}else{"opening"},"monitoring_started_at":now(),"progress":5,"progress_indeterminate":false,"progress_text":"5%"})).await?;
                run_task(app.clone(),&task_id,recover).await
            }=>r
        };
        let mut kept = false;
        match outcome {
            Ok(result) => {
                let finished = now();
                let current = app
                    .store
                    .lock()
                    .await
                    .task(&task_id)
                    .unwrap_or_else(|_| task.clone());
                let started_at = current["render_started_at"]
                    .as_i64()
                    .filter(|n| *n > 0)
                    .or_else(|| current["monitoring_started_at"].as_i64().filter(|n| *n > 0))
                    .unwrap_or_else(|| task["created_at"].as_i64().unwrap_or(finished));
                let duration_ms = (finished - started_at).max(0) * 1000;
                let _ = app
                    .task_update(
                        &task_id,
                        json!({"status":"succeeded","stage":"done","progress":100,"progress_indeterminate":false,"progress_text":"Hoàn tất","result":result,"error":"","finished_at":finished,"duration_ms":duration_ms}),
                    )
                    .await;
            }
            Err(e) => {
                let current = app
                    .store
                    .lock()
                    .await
                    .task(&task_id)
                    .unwrap_or(task.clone());
                let submitted = matches!(text(&current, "submission", ""), "sent" | "uncertain");
                let status = if submitted {
                    "interrupted"
                } else if token.is_cancelled() || app.shutdown.is_cancelled() {
                    "cancelled"
                } else {
                    "failed"
                };
                kept = submitted;
                let msg = if submitted {
                    format!("{e}. Yêu cầu có thể vẫn chạy trên Muse.ai; app không tự gửi lại. Kiểm tra thread trước khi chạy lại.")
                } else {
                    e.to_string()
                };
                let _=app.task_update(&task_id,json!({"status":status,"stage":status,"error":msg,"progress_text":if submitted{"Gián đoạn — kiểm tra thread"}else{"Đã dừng"},"finished_at":now()})).await;
                app.log(format!("Tác vụ {task_id}: {e}"), "warn").await;
            }
        }
        // Preserve an uncertain task's thread for inspection/recovery. Only
        // successful tasks close their own tab; idle cleanup closes the browser.
        if !kept {
            let snapshot = { app.store.lock().await.task(&task_id) };
            if let Ok(current) = snapshot {
                let target = text(&current, "target_id", "");
                if !target.is_empty() {
                    if let Some(r) = app
                        .browsers
                        .records()
                        .await
                        .into_iter()
                        .find(|r| r.account_id == account_id)
                    {
                        let _ = app.browsers.close_page(&r, target).await;
                    }
                }
            }
        }
        app.browsers.unpin(&account_id).await;
        app.cancellations.lock().await.remove(&task_id);
        app.changed.notify_waiters();
    });
}

/// Account lock is acquired before a global slot, so a backlog for one account
/// cannot monopolize global permits while waiting for that account.
async fn acquire_slot(
    app: &Shared,
    account_id: &str,
) -> Result<(OwnedMutexGuard<()>, OwnedSemaphorePermit)> {
    let account = app.account_lock(account_id).await.lock_owned().await;
    let semaphore = app.permits.read().await.clone();
    let global = semaphore.acquire_owned().await?;
    Ok((account, global))
}

pub async fn wait_task(app: &Shared, id: &str) -> Result<Value> {
    loop {
        let notified = app.changed.notified();
        let t = app.store.lock().await.task(id)?;
        if !store::is_pending(&t) {
            if t["status"] == "succeeded" {
                return Ok(t["result"].clone());
            }
            bail!(
                "{}",
                if text(&t, "error", "").is_empty() {
                    text(&t, "progress_text", "Tác vụ đã dừng")
                } else {
                    text(&t, "error", "")
                }
            );
        }
        tokio::select! {_=notified=>{},_=tokio::time::sleep(Duration::from_secs(1))=>{}}
    }
}
pub async fn cancel(app: &Shared, id: &str) -> Result<()> {
    let task = app.store.lock().await.task(id)?;
    if !store::is_pending(&task) {
        return Ok(());
    }
    if let Some(token) = app.cancellations.lock().await.get(id) {
        token.cancel();
        return Ok(());
    }
    // Task is still queued/pending without an active worker token: cancel immediately in store.
    let _ = app
        .task_update(
            id,
            json!({
                "status": "cancelled",
                "stage": "cancelled",
                "error": "Đã hủy tác vụ",
                "progress_text": "Đã dừng",
                "finished_at": now()
            }),
        )
        .await;
    Ok(())
}

pub async fn recover_task(app: Shared, task_id: &str, thread_url: &str) -> Result<Value> {
    let controlled = app
        .store
        .lock()
        .await
        .task(task_id)
        .is_ok_and(|t| t["controlled_workflow"] == true);
    if controlled {
        let current = app.store.lock().await.task(task_id)?;
        if current["status"] == "succeeded"
            || current["draft"]["filename"].is_string()
            || app.cancellations.lock().await.contains_key(task_id)
        {
            return Ok(Store::public_task(&current));
        }
        let t=app.task_update(task_id,json!({"status":"recovering","error":"","finished_at":0,"progress_text":"Tiếp tục từng bước đã lưu"})).await?;
        crate::controlled::launch(app.clone(), t.clone()).await;
        return Ok(Store::public_task(&t));
    }
    let workflow = app
        .store
        .lock()
        .await
        .task(task_id)
        .is_ok_and(|t| t["creative_workflow"] == true);
    if workflow {
        let current = app.store.lock().await.task(task_id)?;
        if current["status"] == "succeeded" || app.cancellations.lock().await.contains_key(task_id)
        {
            return Ok(Store::public_task(&current));
        }
        let task=app.task_update(task_id,json!({"status":"recovering","error":"","progress_text":"Tiếp tục luồng từ bước đã lưu"})).await?;
        crate::creative_ai::launch(app.clone(), task.clone()).await;
        return Ok(Store::public_task(&task));
    }
    let worker_active = app.cancellations.lock().await.contains_key(task_id);
    let task = {
        let mut store = app.store.lock().await;
        let task = match store.task(task_id) {
            Ok(task) => task,
            Err(_) => store.restore_video_task(task_id, thread_url)?,
        };
        if task["status"] == "succeeded" || store::is_pending(&task) {
            return Ok(Store::public_task(&task));
        }
        if worker_active {
            bail!("Phiên theo dõi trước đang kết thúc; kiểm tra lại sau vài giây");
        }
        if !matches!(text(&task, "submission", ""), "sent" | "uncertain") {
            bail!("Tác vụ chưa gửi tới Muse; không có thread để kiểm tra lại");
        }
        let url = text(&task, "thread_url", "");
        if !valid_thread_url(url) {
            bail!("Thiếu URL thread Muse đã gửi; không tự tạo yêu cầu mới");
        }
        store.task_payload(&task)?;
        store.update_task(task_id, json!({"status":"recovering","stage":"recovering","error":"","finished_at":0,"progress_indeterminate":true,"progress_text":"Đang kiểm tra lại thread đã gửi"}))?
    };
    launch_worker(app.clone(), task.clone(), true).await;
    Ok(Store::public_task(&task))
}

pub(crate) fn valid_thread_url(raw: &str) -> bool {
    url::Url::parse(raw).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host_str() == Some("muse.ai")
            && u.username().is_empty()
            && u.password().is_none()
            && u.port().is_none()
            && u.path()
                .strip_prefix("/thread/")
                .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok())
    })
}

fn monitoring_timeout(settings: &Value, p: &Value, kind: &str) -> i64 {
    if kind == "video" && duration(p) > 10 {
        settings["videoTimeout"]
            .as_i64()
            .unwrap_or(600)
            .max(duration(p) as i64 * 35)
            .max(900)
    } else {
        settings[if kind == "video" {
            "videoTimeout"
        } else {
            "genTimeout"
        }]
        .as_i64()
        .unwrap_or(240)
    }
}

fn complete_video(a: &Value, seconds: u64) -> bool {
    a["dur"]
        .as_f64()
        .is_some_and(|d| d.is_finite() && d >= seconds as f64 * 0.90)
}

fn valid_finished_video(a: &Value) -> bool {
    a["dur"].as_f64().is_some_and(|d| d.is_finite() && d >= 3.0)
}

fn upstream_video_error(agent_text: &str) -> Option<&'static str> {
    let lower = agent_text.to_lowercase();
    if lower.contains("502 upstream unavailable") || lower.contains("503 service overloaded") {
        Some("Muse báo dịch vụ render không khả dụng hoặc quá tải (502/503); chưa có video hoàn chỉnh. Thử lại sau trong thread Muse cũ")
    } else {
        None
    }
}

fn extract_limit_reset_hint(tail: &str) -> Option<String> {
    tail.lines().map(str::trim).find_map(|line| {
        let l = line.to_lowercase();
        for pat in ["đặt lại", "resets ", "reset ", "làm mới", "重置"] {
            if let Some(pos) = l.find(pat) {
                if let Some(sub) = l.get(pos..) {
                    return Some(sub.trim().chars().take(90).collect::<String>());
                }
            }
        }
        None
    })
}

fn detect_muse_usage_limit(tail: &str) -> Option<String> {
    let lower = tail.to_lowercase();
    let matched = [
        "đạt đến giới hạn sử dụng",
        "giới hạn sử dụng hàng tuần",
        "vượt quá giới hạn sử dụng",
        "hết token",
        "out of credits",
        "ran out of credits",
        "weekly usage limit",
        "usage limit",
        "reached your limit",
        "token limit",
        "达到使用上限",
        "额度不足",
        "积分不足",
    ]
    .iter()
    .any(|marker| lower.contains(marker));
    if !matched {
        return None;
    }
    let reset_hint = extract_limit_reset_hint(tail);
    match reset_hint {
        Some(hint) => Some(format!(
            "Tài khoản Muse.ai đã hết hạn mức token ({hint}). Đổi tài khoản khác hoặc chờ đến giờ đặt lại"
        )),
        None => Some(
            "Tài khoản Muse.ai đã hết hạn mức token. Hãy thêm/đổi tài khoản khác hoặc chờ reset"
                .to_string(),
        ),
    }
}

fn merge_quota_with_limit_notice(existing: &Value, tail: &str, limit_msg: &str) -> Value {
    let mut quota = if existing.is_object() {
        existing.clone()
    } else {
        json!({})
    };
    let reset_hint = extract_limit_reset_hint(tail);
    let lower = tail.to_lowercase();
    let window_payload = |label: &str| {
        json!({
            "label": label,
            "used_percent": 100.0,
            "used_text": "100%",
            "remaining_percent": 0.0,
            "reset_text": reset_hint,
            "limit_reached": true
        })
    };
    if lower.contains("hàng tuần") || lower.contains("weekly") || lower.contains("tuần") {
        quota["weekly"] = window_payload("Giới hạn hàng tuần");
    } else if lower.contains("5 giờ")
        || lower.contains("5-hour")
        || lower.contains("5 hour")
        || lower.contains("5h")
        || lower.contains("session")
        || lower.contains("phiên")
    {
        quota["five_hour"] = window_payload("Giới hạn 5 giờ");
    }
    quota["used_percent"] = json!("100%");
    quota["limit_reached"] = json!(true);
    quota["summary"] = json!(limit_msg);
    quota["source"] = json!("chat_limit_notice");
    quota["checked_at"] = json!(now());
    quota
}

fn is_likely_video_candidate(a: &Value) -> bool {
    let src = text(a, "selected_src", "").to_ascii_lowercase();
    if src.is_empty()
        || [".jpg", ".jpeg", ".png", ".webp", ".gif"]
            .iter()
            .any(|ext| src.contains(ext))
    {
        return false;
    }
    src.starts_with("blob:")
        || src.contains("final_stitched")
        || [".mp4", ".webm", ".mov"]
            .iter()
            .any(|ext| src.contains(ext))
        || a["hasVideo"] == true
}
async fn apply_cookies_changed(c: &Cdp, account: &Value) -> Result<bool> {
    let current = c
        .send(
            "Network.getCookies",
            json!({"urls":["https://muse.ai","https://www.muse.ai"]}),
        )
        .await?;
    let sess = |cookies: &Value| {
        cookies
            .as_array()
            .and_then(|a| a.iter().find(|c| c["name"] == "hatch_sess"))
            .and_then(|c| c["value"].as_str())
            .unwrap_or("")
            .to_string()
    };
    if !sess(&current["cookies"]).is_empty()
        && sess(&current["cookies"]) == sess(&account["cookies"])
    {
        return Ok(false);
    }
    let cookies = store::parse_cookies(account["cookies"].clone())?;
    for old in current["cookies"].as_array().into_iter().flatten() {
        c.send(
            "Network.deleteCookies",
            json!({"name":old["name"],"domain":old["domain"],"path":old["path"]}),
        )
        .await?;
    }
    for mut cookie in cookies {
        if cookie["expires"].as_f64().is_some_and(|n| n <= 0.) {
            cookie.as_object_mut().unwrap().remove("expires");
        }
        let r = c.send("Network.setCookie", cookie).await?;
        if r["success"] == false {
            bail!("Chrome từ chối cookie Muse.ai");
        }
    }
    Ok(true)
}
async fn apply_cookies(c: &Cdp, account: &Value) -> Result<()> {
    apply_cookies_changed(c, account).await?;
    Ok(())
}
async fn sync_cookies(app: &Shared, id: &str, c: &Cdp) -> Result<Value> {
    let r = c
        .send(
            "Network.getCookies",
            json!({"urls":["https://muse.ai","https://www.muse.ai"]}),
        )
        .await?;
    let cookies: Vec<_> = r["cookies"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| {
            let d = text(c, "domain", "").trim_start_matches('.');
            d == "muse.ai" || d.ends_with(".muse.ai")
        })
        .cloned()
        .collect();
    let normalized = store::parse_cookies(json!(cookies))?;
    let exp = store::session_cookie_expiry(&normalized);
    app.store.lock().await.update_account(id,json!({"cookies":normalized,"cookie_expires":exp,"last_keepalive":now(),"last_error":"","status":"live","verified_live":true,"vm_state":"RUNNING"}))
}
async fn ready(c: &Cdp) -> Result<()> {
    let end = tokio::time::Instant::now() + Duration::from_secs(40);
    let mut stable = 0;
    let mut woke = false;
    let mut last = "loading".to_string();
    while tokio::time::Instant::now() < end {
        if let Ok(state) = c.eval(HYDRATE).await {
            last = state.as_str().unwrap_or("loading").into();
            if last == "logged-out" {
                let s = c.eval(SESSION).await?;
                if s["status"] != "assigned" {
                    bail!("Cookie hết hạn hoặc Muse.ai chưa đăng nhập. Hãy đăng nhập lại.");
                }
            }
            if !woke && last != "loading" {
                woke = true;
                let _ = c.eval(WAKE).await;
            }
            if last == "ready" {
                stable += 1;
                if stable >= 1 {
                    return Ok(());
                }
            } else {
                stable = 0;
            }
        }
        tokio::time::sleep(Duration::from_millis(350)).await;
    }
    bail!("Muse.ai chưa sẵn sàng ({last}). Kiểm tra Chrome, mạng hoặc giao diện Muse.ai.")
}
async fn attach(c: &Cdp, refs: &Value) -> Result<()> {
    if refs.as_array().is_none_or(|a| a.is_empty()) {
        return Ok(());
    }
    c.eval(include_str!("../resources/scripts/js_clear_attachments.js"))
        .await?;
    let js = include_str!("../resources/scripts/buildInjectAttachmentsJs.js")
        .replace("__ITEMS_JSON__", &refs.to_string());
    let result = c.eval(&js).await?;
    if result["ok"] != true {
        bail!("Không tải được ảnh tham chiếu: {}", result["err"]);
    }
    for _ in 0..45 {
        let r = c.eval("(() => {
            const btns = Array.from(document.querySelectorAll('button[aria-label]'));
            const hasRemove = btns.some(b => /remove\\s*attachment|移除附件|删除附件/i.test(b.getAttribute('aria-label') || ''));
            const f = document.querySelector('textarea')?.closest('form') || document;
            const count = f.querySelectorAll('img, video').length;
            const busy = !!f.querySelector('[role=progressbar], .animate-spin, svg.animate-spin');
            return { busy, count, hasRemove };
        })()").await?;
        if r["busy"] != true && (r["hasRemove"] == true || r["count"].as_u64().unwrap_or(0) >= 1) {
            tokio::time::sleep(Duration::from_millis(300)).await;
            return Ok(());
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    bail!("Ảnh tham chiếu chưa được Muse.ai xác nhận; dừng trước khi gửi prompt")
}
async fn send_once(
    app: &Shared,
    task_id: &str,
    c: &Cdp,
    prompt: &str,
    followup: bool,
) -> Result<()> {
    let set = include_str!("../resources/scripts/set_prompt.js")
        .replace("__PROMPT_JSON__", &json!(prompt).to_string());
    if c.eval(&set).await? != true {
        bail!("Không nhập được prompt");
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    // Persist BEFORE performing the non-idempotent browser action. A crash,
    // timeout or lost CDP reply after this point never authorizes a resend.
    app.task_update(task_id,json!({"submission":"uncertain","stage":"submitting","followup":followup,"progress_text":"Đang gửi yêu cầu một lần"})).await?;
    let clicked = c
        .eval(include_str!("../resources/scripts/send_once.js"))
        .await?;
    if clicked == "no-button" {
        c.send("Input.dispatchKeyEvent",json!({"type":"keyDown","key":"Enter","code":"Enter","windowsVirtualKeyCode":13,"nativeVirtualKeyCode":36})).await?;
        c.send("Input.dispatchKeyEvent",json!({"type":"keyUp","key":"Enter","code":"Enter","windowsVirtualKeyCode":13,"nativeVirtualKeyCode":36})).await?;
    } else if clicked != "clicked" {
        bail!("Nút gửi chưa sẵn sàng; yêu cầu chưa được xác nhận");
    }
    let started = app.store.lock().await.task(task_id)?["render_started_at"]
        .as_i64()
        .filter(|n| *n > 0)
        .unwrap_or_else(now);
    app.task_update(task_id,json!({"submission":"sent","render_started_at":started,"last_submission_at":now(),"stage":"waiting","progress":30,"progress_indeterminate":false,"progress_text":"30%"})).await?;
    Ok(())
}

fn is_niche_word_char(c: char) -> bool {
    c.is_alphanumeric()
}

pub(crate) fn contains_term(haystack_lower: &str, term: &str) -> bool {
    let mut start = 0;
    while let Some(pos) = haystack_lower[start..].find(term) {
        let abs = start + pos;
        let before_ok = haystack_lower[..abs]
            .chars()
            .next_back()
            .is_none_or(|c| !is_niche_word_char(c));
        let after_idx = abs + term.len();
        let after_ok = haystack_lower[after_idx..]
            .chars()
            .next()
            .is_none_or(|c| !is_niche_word_char(c));
        if before_ok && after_ok {
            return true;
        }
        let step = haystack_lower[abs..]
            .chars()
            .next()
            .map(|c| c.len_utf8())
            .unwrap_or(1);
        start = abs + step;
    }
    false
}

fn any_term(haystack_lower: &str, terms: &[&str]) -> bool {
    terms.iter().any(|k| contains_term(haystack_lower, k))
}

fn classify_niche_text(lower: &str) -> &'static str {
    // 1. Furniture, Storage & Bedroom/Bedding (checked early so "tủ quần áo cho bé", "sofa uống cà phê", "gối công thái học" stay here)
    if !contains_term(lower, "thảm yoga")
        && any_term(
            lower,
            &[
                "kệ sách",
                "tủ sách",
                "giá sách",
                "kệ để đồ",
                "kệ đa năng",
                "kệ ngăn kéo",
                "tủ nhựa",
                "tủ quần áo",
                "tủ đựng",
                "tủ giày",
                "giá giày",
                "kệ giày",
                "kệ bếp",
                "khay ngăn kéo",
                "hộp sắp xếp",
                "giá để",
                "bàn học",
                "bookshelf",
                "storage shelf",
                "organizer",
                "sofa",
                "ghế sofa",
                "ghế bập bênh",
                "ghế lười",
                "bàn trà",
                "gối ngủ",
                "gối công thái học",
                "gối memory foam",
                "gối tựa",
                "gối cổ",
                "gối nằm",
                "memory foam",
                "nệm ngủ",
                "nệm cao su",
                "chăn ga",
                "giường ngủ",
            ],
        )
    {
        return "furniture_storage";
    }

    // 2. Mom & Baby, Toys & Kids (higher priority than vehicles_tools & electronics for "xe tập đi", "xe đẩy")
    let is_mom_baby_toy = (any_term(
        lower,
        &[
            "xe tập đi",
            "xe đẩy",
            "đồ chơi",
            "cho bé",
            "trẻ em",
            "em bé",
            "sơ sinh",
            "bỉm",
            "tã",
            "bình sữa",
            "gặm nướu",
            "lego",
            "thú bông",
            "gấu bông",
            "montessori",
            "toy",
            "kid",
            "walker",
            "stroller",
            "núm ti",
            "ghế ăn dặm",
            "yếm cho bé",
            "yếm ăn dặm",
            "nôi",
            "cũi",
            "máy hút sữa",
            "tiệt trùng bình sữa",
            "xúc xắc",
            "lục lạc",
            "xếp hình",
            "búp bê",
            "đồ chơi gỗ",
            "thảm chơi cho bé",
            "ngựa bập bênh",
            "bình tập uống",
            "chậu tắm bé",
        ],
    ) || (contains_term(lower, "baby") && !contains_term(lower, "babydoll")))
        && !contains_term(lower, "váy babydoll")
        && !contains_term(lower, "đầm babydoll");

    if is_mom_baby_toy {
        return "mom_baby_toys";
    }

    // 3. Gardening & Agriculture (before vehicles_tools so "kéo tỉa cành" stays in gardening)
    if any_term(
        lower,
        &[
            "cây cảnh",
            "kéo tỉa",
            "cắt cành",
            "nông cụ",
            "bình tưới",
            "phân bón",
            "hạt giống",
            "chậu cây",
            "sen đá",
            "cây kiểng",
            "bonsai",
            "làm vườn",
            "vườn",
            "cuốc",
            "xẻng",
            "gardening",
            "plant",
            "shears",
            "pruner",
            "flower",
            "cây cối",
            "trồng cây",
            "máy cắt cỏ",
            "cắt cỏ",
            "đất trồng",
            "giá thể",
            "vòi tưới",
            "tỉa cành",
        ],
    ) {
        return "gardening_plants";
    }

    // 4. Vehicles, Motorbike Gear & Hardware Tools (before fashion_apparel so "mũ bảo hiểm", "baga", "tuốc nơ vít" match cleanly)
    if any_term(
        lower,
        &[
            "baga",
            "ba ga",
            "gác ba ga",
            "gac ba ga",
            "giá chở hàng",
            "chở hàng",
            "cảng sau",
            "xe máy",
            "xe đạp điện",
            "ô tô",
            "xe hơi",
            "xe tải",
            "mũ bảo hiểm",
            "nón bảo hiểm",
            "gương xe",
            "bơm lốp",
            "khóa đĩa",
            "bạt phủ xe",
            "chắn bùn",
            "dầu nhớt",
            "camera hành trình",
            "bút thử điện",
            "tuốc nơ vít",
            "tua vít",
            "máy khoan",
            "máy mài",
            "máy hàn",
            "cờ lê",
            "mỏ lết",
            "kìm điện",
            "kìm cắt",
            "thước kẹp",
            "thước dây",
            "súng bắn keo",
            "dụng cụ sửa chữa",
            "bộ dụng cụ",
        ],
    ) {
        return "vehicles_tools";
    }

    // 5. Home Appliances & Kitchen
    if any_term(
        lower,
        &[
            "nồi",
            "bếp",
            "lò nướng",
            "nồi chiên",
            "máy hút bụi",
            "máy giặt",
            "tủ lạnh",
            "máy xay",
            "ấm siêu tốc",
            "bàn ủi",
            "bàn là",
            "máy tăm nước",
            "máy lọc không khí",
            "máy hút ẩm",
            "máy cạo râu",
            "máy sấy tóc",
            "máy làm sữa hạt",
            "robot hút bụi",
            "appliance",
            "blender",
            "cooker",
            "vacuum",
            "grill",
            "fryer",
            "bếp nướng",
            "lẩu nướng",
            "ấm đun",
            "lau nhà",
            "nồi cơm",
        ],
    ) {
        return "home_appliances";
    }

    // 6. Beauty & Cosmetics
    if any_term(
        lower,
        &[
            "son",
            "serum",
            "kem dưỡng",
            "sữa rửa mặt",
            "nước tẩy trang",
            "kem chống nắng",
            "toner",
            "mascara",
            "nước hoa",
            "dầu gội",
            "sữa tắm",
            "dưỡng ẩm",
            "mặt nạ",
            "trang điểm",
            "skincare",
            "cosmetics",
            "lipstick",
            "lotion",
            "cleanser",
            "retinol",
        ],
    ) {
        return "beauty_cosmetics";
    }

    // 7. Tech Gadgets & Electronics
    if any_term(
        lower,
        &[
            "tai nghe",
            "bluetooth",
            "loa",
            "loa bluetooth",
            "sạc dự phòng",
            "củ sạc",
            "cáp sạc",
            "chuột máy tính",
            "chuột không dây",
            "bàn phím",
            "bàn phím cơ",
            "điện thoại",
            "pin dự phòng",
            "smartwatch",
            "đồng hồ thông minh",
            "laptop",
            "usb",
            "hub",
            "webcam",
            "headphone",
            "earphone",
            "keyboard",
            "mouse",
            "speaker",
            "charger",
            "gadget",
            "boombox",
            "đèn led rgb",
            "đèn led",
            "dây đèn led",
            "dây đèn",
            "đèn đom đóm",
            "đèn trang trí",
            "đèn nháy",
            "đèn rèm",
            "quấn cây thông",
            "trang trí giáng sinh",
            "đèn bàn",
            "đèn ngủ",
        ],
    ) {
        return "tech_gadgets";
    }

    // 8. Sports & Fitness (checked before fashion & food; avoid ambiguous single word "tạ")
    if any_term(
        lower,
        &[
            "con lăn",
            "tập bụng",
            "tập cơ",
            "máy chạy bộ",
            "xà đơn",
            "ghế tập",
            "bóng tập",
            "xe đạp tập",
            "treadmill",
            "ab roller",
            "ab wheel",
            "gym",
            "thể thao",
            "tập gym",
            "yoga",
            "thảm yoga",
            "chạy bộ",
            "giày chạy bộ",
            "giày thể thao",
            "quả tạ",
            "tạ tay",
            "tạ đơn",
            "tạ đòn",
            "tập tạ",
            "bình nước thể thao",
            "quần tập",
            "áo tập",
            "dây nhảy",
            "nhảy dây",
            "đá cầu",
            "quả cầu đá",
            "cầu lông",
            "vợt cầu lông",
            "bóng đá",
            "bóng rổ",
            "pickleball",
            "vợt pickleball",
            "fitness",
            "workout",
            "sport",
            "running shoes",
            "jump rope",
        ],
    ) {
        return "sports_fitness";
    }

    // 9. Food & Beverage
    let is_lighting_or_craft = any_term(
        lower,
        &[
            "đèn",
            "led",
            "dây đồng",
            "cây thông",
            "chuỗi hạt",
            "vòng hạt",
            "hạt cườm",
            "hạt xốp",
            "hạt nở",
        ],
    );

    if !is_lighting_or_craft
        && any_term(
            lower,
            &[
                "ăn vặt",
                "bánh",
                "kẹo",
                "trà",
                "cà phê",
                "hạt điều",
                "hạt dẻ",
                "hạt macca",
                "hạt óc chó",
                "hạt hướng dương",
                "hạt chia",
                "hạt sen",
                "ngũ cốc hạt",
                "hạt dinh dưỡng",
                "hạt đậu",
                "hạt sấy",
                "hạt bí",
                "hạt dưa",
                "khô bò",
                "khô gà",
                "muối tôm",
                "snack",
                "bánh tráng",
                "mì gói",
                "gia vị",
                "đồ ăn",
                "nước ép",
                "food",
                "drink",
                "beverage",
                "chocolate",
                "socola",
            ],
        )
    {
        return "food_beverage";
    }

    // 10. Fashion & Apparel (explicit compounds for "ví"/"tất"/"vớ" + word-bounded "áo"/"quần"/"váy")
    if any_term(
        lower,
        &[
            "áo",
            "quần",
            "váy",
            "đầm",
            "chân váy",
            "áo khoác",
            "hoodie",
            "thun lạnh",
            "set bộ",
            "bộ đồ",
            "túi xách",
            "ví da",
            "ví nam",
            "ví nữ",
            "ví cầm tay",
            "bóp ví",
            "giày",
            "sandal",
            "sneaker",
            "tất chân",
            "tất cổ",
            "đôi tất",
            "tất vớ",
            "vớ chân",
            "mũ lưỡi trai",
            "nón kết",
            "babydoll",
            "dress",
            "shirt",
            "pants",
            "shoes",
            "jacket",
        ],
    ) {
        return "fashion_apparel";
    }

    "general_lifestyle"
}

pub fn detect_product_niche(text_to_scan: &str) -> &'static str {
    let trimmed = text_to_scan.trim();
    if trimmed.is_empty() {
        return "general_lifestyle";
    }
    let first_line = trimmed
        .split(['\n', '\r'])
        .next()
        .unwrap_or(trimmed)
        .split("Điểm nổi bật:")
        .next()
        .unwrap_or(trimmed)
        .trim();
    if !first_line.is_empty() && first_line.len() < trimmed.len() {
        let from_title = classify_niche_text(&first_line.to_lowercase());
        if from_title != "general_lifestyle" {
            return from_title;
        }
    }
    classify_niche_text(&trimmed.to_lowercase())
}

pub fn resolve_bgm_description(
    genre: &str,
    raw: &str,
    effective_niche: &str,
    custom_setting: &str,
    preset_id: &str,
    voiceover: bool,
) -> Option<String> {
    let g = genre.trim().to_lowercase();
    let base = match g.as_str() {
        "off" | "none" | "muted" => return None,
        "upbeat" => {
            "Upbeat Trendy Commercial Pop / Energetic TikTok Review Beat (nhịp tươi sáng bắt tai, 100% royalty-free)"
                .to_string()
        }
        "lofi" => {
            "Warm Soft Lofi Acoustic Guitar & Cozy Chill Beats (nhạc lofi acoustic êm dịu thư thái, 100% royalty-free)"
                .to_string()
        }
        "luxury" => {
            "Luxury Aesthetic Soft Piano & Sleek Cinematic Ambient Lounge (nhạc piano/lounge sang trọng tinh tế, 100% royalty-free)"
                .to_string()
        }
        "dramatic" => {
            "Dynamic Punchy Skit / Urgent Retail Pulse Beat (nhịp dồn dập kịch tính hợp tiểu phẩm đối đầu & khan hiếm, 100% royalty-free)"
                .to_string()
        }
        "festive" => {
            "Warm Festive Holiday Bells & Joyful Celebration Melody (nhạc lễ hội rộn ràng ấm áp, 100% royalty-free)"
                .to_string()
        }
        _ => detect_contextual_bgm_with_context(
            raw,
            effective_niche,
            custom_setting,
            preset_id,
            voiceover,
        ),
    };
    Some(format!(
        "{base} · PURE INSTRUMENTAL UNDERSCORE ONLY (zero singing, zero vocals, zero humming, zero lyrics, zero recognizable copyrighted pop melody/hook — safe for Meta Rights Manager & Partnership Ads)"
    ))
}

pub fn detect_contextual_bgm(raw: &str, effective_niche: &str, voiceover: bool) -> String {
    detect_contextual_bgm_with_context(raw, effective_niche, "", "", voiceover)
}

pub fn detect_contextual_bgm_with_context(
    raw: &str,
    effective_niche: &str,
    custom_setting: &str,
    preset_id: &str,
    voiceover: bool,
) -> String {
    let lower = format!("{} {}", raw, custom_setting).to_lowercase();

    // 1. Vietnamese Lunar New Year / Tet Festive context / Áo Dài
    if lower.contains("tết")
        || lower.contains("tet")
        || lower.contains("áo dài")
        || lower.contains("ao dai")
        || lower.contains("du xuân")
        || lower.contains("chúc tết")
        || lower.contains("năm mới")
        || lower.contains("lì xì")
    {
        return if !voiceover {
            "Vietnamese Lunar New Year / Tet Festive Melodic Fusion (Rộn ràng sắc xuân Việt Nam, hòa tấu đàn tranh & sáo trúc truyền thống kết hợp beat hiện đại vui tươi đón Tết, 100% royalty-free no-copyright commercial safe for TikTok & Facebook Reels)"
        } else {
            "Upbeat Vietnamese Lunar New Year Festive Acoustic Melody (Nhạc Tết Việt Nam rộn ràng sắc xuân, 100% royalty-free commercial safe)"
        }.to_string();
    }

    // 2. Christmas / Holiday Season
    if lower.contains("noel") || lower.contains("giáng sinh") || lower.contains("christmas") {
        return if !voiceover {
            "Cozy Christmas Holiday Acoustic Bells / Warm Festive Lofi Jingle (100% royalty-free commercial safe for TikTok & Reels)"
        } else {
            "Cozy Christmas Acoustic Holiday Jingle / Festive Bells Lofi (100% royalty-free)"
        }.to_string();
    }

    // 3. Preset & Scenario-aware mood before falling back to niche
    match preset_id {
        "scarcity_fomo" => {
            return if !voiceover {
                "Urgent Upbeat Retail Rhythm & Crisp Acoustic Percussion (nhịp dồn dập khẩn trương hợp chốt đơn hàng khan hiếm, 100% royalty-free)"
            } else {
                "Energetic Fast-Paced Retail Pulse / Light Driving Beat (nhịp nhanh khẩn trương nhẹ dưới thoại, 100% royalty-free)"
            }.to_string();
        }
        "family_gift_care" => {
            return "Warm Heartfelt Family Acoustic Guitar & Gentle Piano Melody (giai điệu gia đình ấm áp chân tình, nhẹ nhàng dễ nghe, 100% royalty-free)".to_string();
        }
        "drama_skit" | "heated_debate" => {
            return "Playful Comedic Plucked Acoustic & Quirky TikTok Skit Beat (nhịp hài hước đối đáp duyên dáng, 100% royalty-free)".to_string();
        }
        "luxury_aesthetic" => {
            return if !voiceover {
                "Luxury Aesthetic Piano & Cinematic Minimalist Lounge (piano tinh tế sang trọng, 100% royalty-free)"
            } else {
                "Soft Luxury Cinematic Piano & Warm Ambient Pad (piano dịu nhẹ sang trọng, 100% royalty-free)"
            }.to_string();
        }
        "asmr_unboxing" => {
            return "Ultra-Minimal Soft Ambient Pad keeping tactile product ASMR sounds crisp and dominant (100% royalty-free)".to_string();
        }
        _ => {}
    }

    // 4. Setting-aware mood (warehouse/factory, cafe, garden)
    if lower.contains("kho") || lower.contains("xưởng") || lower.contains("nhà máy") || lower.contains("warehouse") {
        return "Clean Modern Industrial Corporate & Confident Acoustic Tech Beat (nhịp kho xưởng sản xuất chuyên nghiệp, 100% royalty-free)".to_string();
    }
    if lower.contains("cafe") || lower.contains("cà phê") {
        return "Cozy Minimalist Cafe Acoustic Indie & Warm Lofi Guitar (giai điệu quán cafe thư giãn, 100% royalty-free)".to_string();
    }

    if lower.contains("người lớn tuổi")
        || lower.contains("người già")
        || lower.contains("bố mẹ")
        || lower.contains("ông bà")
        || lower.contains("ghế bập bênh")
        || lower.contains("máy đo huyết áp")
        || lower.contains("thuốc giảm đau")
        || lower.contains("xương khớp")
    {
        return "Warm Heartfelt Family Acoustic Guitar & Gentle Piano Melody (giai điệu gia đình ấm áp nhẹ nhàng, 100% royalty-free)".to_string();
    }

    // 5. Sports / Fitness / Gym / Outdoor Stadium, Park, Square
    if lower.contains("gym")
        || lower.contains("thể thao")
        || lower.contains("chạy bộ")
        || lower.contains("tập luyện")
        || lower.contains("sân vận động")
        || lower.contains("công viên")
        || lower.contains("quảng trường")
        || lower.contains("đường chạy")
        || lower.contains("stadium")
        || lower.contains("park")
        || lower.contains("square")
        || lower.contains("fitness")
        || lower.contains("workout")
        || effective_niche == "sports_fitness"
    {
        return if !voiceover {
            "High-Energy Workout Electronic Beat / Driving Rhythm Motivation (100% royalty-free commercial safe for TikTok & Reels)"
        } else {
            "Energetic Workout Electronic Beat / High BPM Motivation (100% royalty-free)"
        }.to_string();
    }

    // 6. By Niche with richer, royalty-free descriptors tailored to voiceover vs no-voiceover
    let desc = match effective_niche {
        "mom_baby_toys" => {
            if !voiceover {
                "Playful Cheerful Kids Music Box & Whimsical Toyland Melody (Vui tươi thiếu nhi, âm sắc chuông đồ chơi đáng yêu tinh nghịch, 100% royalty-free no-copyright for TikTok & Facebook)"
            } else {
                "Playful Cheerful Nursery & Bright Happy Toyland Melodic (100% royalty-free)"
            }
        }
        "home_appliances" => {
            if !voiceover {
                "Warm Cozy Kitchen Acoustic Guitar & Upbeat Household Rhythm (Acoustic đời sống ấm áp, giai điệu thư giãn chân thực, 100% royalty-free no-copyright)"
            } else {
                "Warm Household Upbeat Acoustic Melody (100% royalty-free)"
            }
        }
        "gardening_plants" => {
            if !voiceover {
                "Sunny Organic Acoustic Folk, Birds Chirping & Nature Garden Chill (Giai điệu mộc mạc thiên nhiên, tiếng chim hót & đàn guitar mộc thư thái, 100% royalty-free no-copyright)"
            } else {
                "Sunny Acoustic Folk / Nature Chill Ukulele (100% royalty-free)"
            }
        }
        "beauty_cosmetics" => {
            if !voiceover {
                "Luxurious Spa Aesthetic Piano & Gentle Lofi Chill Beats (Nhạc spa thư giãn, piano nhẹ nhàng thanh lịch quý phái, 100% royalty-free no-copyright)"
            } else {
                "Lofi Chill Beats / Relaxing Aesthetic Lounge (100% royalty-free)"
            }
        }
        "tech_gadgets" => {
            if !voiceover {
                "Sleek Future Synthwave & Modern Minimalist Tech House (Nhạc điện tử công nghệ hiện đại, nhịp điệu tương lai bắt tai, 100% royalty-free no-copyright)"
            } else {
                "Modern Electronic Minimal / Lo-fi Future Beats (100% royalty-free)"
            }
        }
        "fashion_apparel" => {
            if !voiceover {
                "Trendy Catwalk Fashion House Beat & Chic R&B Aesthetic (Giai điệu sàn diễn thời trang sành điệu, beat cuốn hút bắt trend TikTok, 100% royalty-free no-copyright)"
            } else {
                "Fashion House Deep Lounge / Chill R&B Beat (100% royalty-free)"
            }
        }
        "vehicles_tools" => {
            if !voiceover {
                "Driving Upbeat Industrial Pop Rock & Energetic Automotive Groove (Giai điệu thực tế mạnh mẽ khoẻ khoắn, 100% royalty-free no-copyright)"
            } else {
                "Driving Clean Acoustic Rock / Practical Gear Beat (100% royalty-free)"
            }
        }
        "food_beverage" => {
            if !voiceover {
                "Upbeat Funky Kitchen Vlog / Mouthwatering Happy Acoustic Pop (Giai điệu ẩm thực vui vẻ bắt tai kích thích vị giác, 100% royalty-free no-copyright)"
            } else {
                "Upbeat Happy Vlog / Funky Pop Acoustic (100% royalty-free)"
            }
        }
        _ => {
            if !voiceover {
                "Bright Engaging Commercial Acoustic Beat & Chill Lifestyle Rhythm (Giai điệu đời sống tích cực, tươi sáng cuốn hút, 100% royalty-free no-copyright)"
            } else {
                "Cheerful Easy Listening / Soft Acoustic Melody (100% royalty-free)"
            }
        }
    };
    desc.to_string()
}

fn optimize_cinematic_safety_prompt(raw: &str) -> String {
    let mut out = raw.to_string();
    let replacements = [
        (
            "va đập tròng kính sẽ không vỡ gây hại mắt",
            "tròng kính chịu lực đàn hồi cao cấp chống nứt vỡ, bảo vệ mắt an toàn tối ưu",
        ),
        (
            "va đập tròng kính không vỡ",
            "tròng kính chịu lực dẻo dai chống nứt vỡ",
        ),
        ("va đập", "chịu lực đàn hồi cao"),
        (
            "chạy xe test kính ngoài đường",
            "trải nghiệm lái xe thực tế với góc nhìn quang học trong trẻo, cản gió bụi hiệu quả",
        ),
        (
            "chạy xe test kính",
            "trải nghiệm lái xe thực tế với tầm nhìn trong trẻo",
        ),
        (
            "chống nổ áp cao",
            "chịu áp lực nước vượt trội, gia cố đa lớp bền bỉ",
        ),
        ("chống nổ cao su", "cao su gia cường chịu áp lực cao bền bỉ"),
        ("chống nổ", "chịu áp lực cao"),
        (
            "thuốc trừ sâu độc hại",
            "dung dịch chế phẩm bảo vệ thực vật sinh học an toàn",
        ),
        ("thuốc trừ sâu", "dung dịch phun sương chăm sóc vườn cây"),
        ("đâm đụng", "di chuyển thực tế"),
        ("tai nạn", "tình huống bất ngờ"),
        ("gãy vỡ", "uốn cong dẻo dai"),
    ];
    for (from, to) in replacements {
        let title_case = {
            let mut chars = from.chars();
            match chars.next() {
                None => String::new(),
                Some(f) => f.to_uppercase().collect::<String>() + chars.as_str(),
            }
        };
        out = out.replace(from, to);
        out = out.replace(&title_case, to);
        out = out.replace(&from.to_uppercase(), to);
    }
    out
}

pub(crate) fn meta_ads_compliance_prompt(ad_ready: bool) -> &'static str {
    if !ad_ready {
        return "";
    }
    "- META PARTNERSHIP ADS & REELS COMPLIANCE (AD-READY CREATIVE):\n  \
     * ZERO WATERMARKS, LOGOS OR FAKE UI OVERLAYS: Never burn watermarks, AI/editor corner marks (Muse, Sora, Veo, Kling, TikTok, CapCut), fake Shopee/discount tags (\"Sale 90%\", \"Free Ship\"), fake Buy-Now buttons, QR boxes, or interactive poll/quiz stickers.\n  \
     * REELS SAFE FRAME: Keep presenters, hero products, and any concise text safely inside the center zone—avoid top 15%, bottom 25%, and right 15% edges where Facebook Reels captions, handle badges, and CTA buttons sit.\n  \
     * POLICY-SAFE CLAIMS & HONEST DEMO: Never state absolute or unverified medical guarantees (\"100% hiệu quả\", \"chữa khỏi\", \"trị dứt điểm\", \"trắng bật tông ngay\", \"giảm cân thần tốc\", \"bán chạy số 1\", \"triệu đơn\"), never attack viewer body insecurities (\"bạn bị mụn/béo/hói\"), and never stage fake split-screen before-and-after body transformations. AI presenters must look like ordinary everyday shoppers, never resembling real celebrities or public figures.\n"
}

fn generation_prompt(p: &Value, kind: &str) -> String {
    if p["controlledChild"] == true {
        return text(p, "prompt", "").to_string();
    }
    if kind == "video" && p["creativeWorkflow"] == "muse_direct" {
        return text(p, "prompt", "").to_string();
    }
    if kind == "video" && matches!(p["creativePlan"]["version"].as_u64(), Some(1..=4)) {
        return text(&p["creativePlan"], "prompt", "").to_string();
    }
    let prompt = legacy_generation_prompt(p, kind);
    if kind == "video" {
        format!("{prompt}\nDuration is approximate: keep the full output when longer; accept slightly shorter (at least 90% requested). Do not trim or speed up video to hit the exact target.")
    } else {
        prompt
    }
}

fn legacy_generation_prompt(p: &Value, kind: &str) -> String {
    let raw_source = text(p, "prompt", "");
    let raw = optimize_cinematic_safety_prompt(raw_source);
    if kind == "chat" {
        return raw;
    }
    let custom_setting = text(p, "customSetting", "");
    let ratio = text(p, "aspectRatio", "9:16");
    let quality = if !text(p, "resolution", "").is_empty() {
        text(p, "resolution", "")
    } else {
        text(p, "quality", "1080p")
    };
    let duration = duration(p);
    let language = text(p, "language", "vi");
    let lang_instruction = match language {
        "en" | "en_us" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native American English.",
        "en_uk" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native British English.",
        "zh" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Mandarin Chinese (简体中文).",
        "ja" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Japanese (日本語).",
        "ko" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Korean (한국어).",
        "th" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Thai (ภาษาไทย).",
        "ms" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Bahasa Melayu (Malaysia).",
        "id" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Bahasa Indonesia.",
        "fr" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native French (Français).",
        "es" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Spanish (Español).",
        "de" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native German (Deutsch).",
        "ru" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Russian (Русский).",
        "pt" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Portuguese (Português).",
        "ar" => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be fluent native Arabic (العربية).",
        _ => "Voiceover, narration, on-screen text, subtitles, and dialogue must strictly be natural modern Vietnamese (Tiếng Việt review Shopee/TikTok tự nhiên, lôi cuốn).",
    };

    let raw_niche = text(p, "niche", "auto");
    let effective_niche = if raw_niche.is_empty() || raw_niche == "auto" {
        detect_product_niche(&raw)
    } else {
        raw_niche
    };

    let camera_focus = text(p, "cameraFocus", "pov");
    let explicit_pov_percent = p.get("povPercent").and_then(|v| v.as_i64());
    let pov_percent = explicit_pov_percent.unwrap_or(if camera_focus == "balanced" {
        50
    } else if camera_focus == "kol" {
        20
    } else {
        85
    });
    let voiceover = p.get("voiceover").and_then(|v| v.as_bool()).unwrap_or(true);
    let refs = p["referenceImages"].as_array().cloned().unwrap_or_default();
    let char_count = refs.iter().filter(|r| r["role"] == "character").count();
    let req_main_kol = p
        .get("mainKolCount")
        .and_then(|v| v.as_i64())
        .unwrap_or(if char_count > 0 { char_count as i64 } else { 1 });
    let is_pov = pov_percent >= 100;
    let is_no_kol = !is_pov && req_main_kol == 0 && char_count == 0;
    let no_face = is_pov || is_no_kol;

    let crowd_extras = match p.get("crowdExtras").and_then(|v| v.as_i64()) {
        Some(n) if n >= 0 => n as u64,
        _ => crate::brief::resolve_auto_crowd_extras(
            text(p, "presetId", ""),
            custom_setting,
            0,
            ["kho", "xưởng", "nhà máy", "warehouse", "factory"]
                .iter()
                .any(|w| custom_setting.to_lowercase().contains(w)),
            no_face,
        ) as u64,
    };
    let legacy_seed = text(p, "variationSeed", "");
    let (legacy_angle_idx, legacy_angle) = crate::brief::resolve_story_angle(
        if legacy_seed.is_empty() { &raw } else { legacy_seed },
    );
    let raw_bgm = text(p, "bgmGenre", "auto");
    let raw_duck = p.get("duckVolume").and_then(|v| v.as_f64()).unwrap_or(0.2);
    let bgm_pct = if raw_bgm == "off" {
        0
    } else {
        (raw_duck * 100.0).round().clamp(0.0, 60.0) as u64
    };
    let effective_bgm = resolve_bgm_description(
        raw_bgm,
        &raw,
        effective_niche,
        custom_setting,
        text(p, "presetId", ""),
        voiceover,
    );

    let is_no_unbox = raw.to_lowercase().contains("không mở hộp")
        || raw.to_lowercase().contains("không bóc hộp")
        || raw.to_lowercase().contains("không xé bao bì")
        || raw.to_lowercase().contains("no unbox")
        || raw.to_lowercase().contains("no unboxing");

    let (niche_setting, niche_wardrobe) = match effective_niche {
        "furniture_storage" => (
            "- SETTING & ENVIRONMENT (HOME STORAGE & FURNITURE): Setting MUST be a clean, realistic, well-lit modern bedroom, study corner, or living room beside wooden wardrobes or storage walls, with wide-enough medium framing to showcase the FULL furniture/rack/organizer dimensions cleanly in use.\n",
            "- CONTEXTUAL KOL WARDROBE (HOME STORAGE & LIFESTYLE): The character(s) MUST wear clean, practical everyday home casual attire: neat crewneck t-shirt, polo, or comfortable linen shirt and tidy trousers suitable for carrying, assembling, and organizing household shelves.\n"
        ),
        "gardening_plants" => (
            "- SETTING & ENVIRONMENT (GARDENING & AGRICULTURE): Setting MUST strictly be an authentic outdoor lush green garden, sunlit patio nursery, or vegetable/flower patch with rich potting soil and vibrant foliage. Demonstrations include precision branch pruning with shears, soil aeration, misting water droplets on green leaves, and handling garden tools with authentic outdoor ambience.\n",
            "- CONTEXTUAL KOL WARDROBE (GARDENING & WORKWEAR): The character(s) MUST be dressed in practical, realistic gardening/outdoor workwear: durable denim overalls or comfortable utility cargo work pants, breathable cotton t-shirt or rolled-up sleeve work shirt, sturdy outdoor boots/shoes, and protective gardening gloves (rubber-coated or leather work gloves). Absolutely NO formal dresses, evening wear, or office suits in the garden.\n"
        ),
        "home_appliances" => (
            "- SETTING & ENVIRONMENT (HOME & KITCHEN APPLIANCES): Setting MUST be a sleek, modern, brightly-lit kitchen or living room with clean marble/granite countertops and contemporary cabinetry. Video features an active hands-on working demo: plugging in / powering on with LED indicators, realistic motor hum/whirring, and practical food prep, cooking, cleaning, or vacuuming.\n",
            "- CONTEXTUAL KOL WARDROBE (KITCHEN & HOME APPLIANCES): The character(s) MUST be dressed in clean, stylish domestic casual attire: a neat modern linen or cotton apron worn over a comfortable casual knit/cotton top, rolled sleeves ready for cooking or operating appliances, and tidy, practical hair. Neat, warm, and approachable home chef / homemaker aesthetic.\n"
        ),
        "beauty_cosmetics" => (
            "- SETTING & ENVIRONMENT (BEAUTY & SKINCARE): Setting MUST be an aesthetic vanity table with soft ring lighting, a luxury minimalist marbled bathroom, or a bright contemporary bedroom. Video showcases active texture demo: pumping serum drops on skin, testing rapid absorption, swatch on hands, and non-greasy glowing finish.\n",
            "- CONTEXTUAL KOL WARDROBE (BEAUTY & SKINCARE): The character(s) MUST wear elegant, relaxed indoor loungewear: soft pastel silk or ribbed cotton loungewear, cozy spa robe, or chic minimalist casual indoor clothing, with a soft fabric spa headband or hair neatly pinned up to keep face and neck clear.\n"
        ),
        "tech_gadgets" => (
            if is_no_unbox {
                "- SETTING & ENVIRONMENT (TECH & GADGETS): Setting MUST be a minimalist modern desk setup with subtle ambient LED light bars, computer monitor, and clean studio workspace. Video shows hands holding and operating the ready-to-use device, tactile button clicks, port connections, and screen display.\n"
            } else {
                "- SETTING & ENVIRONMENT (TECH & GADGETS): Setting MUST be a minimalist modern desk setup with subtle ambient LED light bars, computer monitor, and clean studio workspace. Video shows unboxing seal peeling, plugging Type-C cable with indicator light, tactile button clicks, and screen display.\n"
            },
            "- CONTEXTUAL KOL WARDROBE (TECH & GADGETS): The character(s) MUST wear modern, youthful tech reviewer / smart-casual attire: minimalist solid-color crewneck t-shirt, relaxed hoodie, or casual button-up shirt, clean smartwatch or minimalist accessory. Sleek, knowledgeable tech-enthusiast aesthetic.\n"
        ),
        "fashion_apparel" => (
            "- SETTING & ENVIRONMENT (FASHION & APPAREL): Setting MUST be a minimalist sunlit dressing room with full-length mirror, modern aesthetic boutique studio, or chic lifestyle city street. Video showcases 360-degree try-on, zipper glide, fabric drape, and macro weave texture.\n",
            "- CONTEXTUAL KOL WARDROBE (FASHION & APPAREL): The character(s) MUST wear or try on the featured fashion garment, styled with complementary minimalist basics and accessories that accentuate the product's cut, fit, and colorway.\n"
        ),
        "food_beverage" => (
            "- SETTING & ENVIRONMENT (FOOD & SNACKS): Setting MUST be an inviting wooden dining table with ceramic dishware or open kitchen snack bar. Video features package tear, dipping/seasoning, breaking food to show filling, and crunchy ASMR bite.\n",
            "- CONTEXTUAL KOL WARDROBE (FOOD & SNACKS): The character(s) MUST wear friendly, appetizing everyday casual clothes: neat crewneck, clean pastel cardigan, or casual shirt, giving a hygienic, warm, and joyful foodie vibe.\n"
        ),
        "mom_baby_toys" => (
            "- SETTING & ENVIRONMENT (MOM & BABY, TOYS & KIDS): Setting MUST be a warm, safe, cheerful nursery, sunlit kids playroom, or clean wooden-floor living room with colorful child-friendly decor. Video showcases hands-on interactive play: demonstrating fun mechanical movements, wheels rolling, music/light buttons, safe rounded edges, and durable material tests.\n",
            "- CONTEXTUAL KOL WARDROBE (MOM & BABY, TOYS & KIDS): The character(s) MUST wear warm, comfortable, family-friendly casual clothes: soft cotton sweater or relaxed tee, comfortable stretch pants suitable for sitting on play mats or playing with kids. Friendly and approachable parenting aesthetic.\n"
        ),
        "sports_fitness" => (
            "- SETTING & ENVIRONMENT (SPORTS & FITNESS — ACTIVE FULL-BODY WORKOUT): Setting MUST be a modern home gym, workout mat studio, or bright athletic room/track. KOL MUST ACTIVELY USE AND EXERCISE ON/WITH THE PRODUCT at high effort (e.g. kneeling on a mat rolling an ab wheel back and forth across multiple reps engaging core & arms; stepping ONTO the running treadmill belt and actively running/jogging; pulling resistance/lifting weights) — NEVER stand passively next to fitness gear just talking! Show realistic physical exertion cues: slight forehead/temple/neck sweat sheen, flushed cheeks, and deep athletic breathing.\n",
            "- CONTEXTUAL KOL WARDROBE (SPORTS & FITNESS): The character(s) MUST wear active athletic sportswear: breathable moisture-wicking athletic top, workout leggings or athletic shorts, sports watch, and running sneakers. Fit, energetic, and visibly sweating during active workout scenes.\n"
        ),
        "vehicles_tools" => (
            "- SETTING & ENVIRONMENT (VEHICLES, MOTORBIKE GEAR & HARDWARE TOOLS): Setting MUST be a bright outdoor driveway/courtyard beside a real motorbike/car OR a tidy technical workbench/home workshop with natural daylight. Video shows practical hands-on mounting, tightening, load testing, or electrical/mechanical operation on the real vehicle or work surface.\n",
            "- CONTEXTUAL KOL WARDROBE (VEHICLES & HARDWARE TOOLS): The character(s) MUST wear practical utility casual attire: durable polo or crewneck t-shirt, jeans or work trousers, closed-toe shoes suitable for workshop or outdoor motorbike assembly.\n"
        ),
        _ => (
            if is_no_unbox {
                "- SETTING & ENVIRONMENT (GENERAL LIFESTYLE): Setting must be a realistic, well-lit indoor home environment tailored to the product's primary use case with hands-on in-depth practical demonstration.\n"
            } else {
                "- SETTING & ENVIRONMENT (GENERAL LIFESTYLE): Setting must be a realistic, well-lit indoor home environment tailored to the product's primary use case with hands-on unboxing and practical demonstration.\n"
            },
            "- CONTEXTUAL KOL WARDROBE (GENERAL LIFESTYLE): The character(s) MUST wear natural, comfortable everyday lifestyle clothing appropriate for the activity and home setting.\n"
        )
    };

    let effective_setting = if !custom_setting.trim().is_empty() {
        format!(
            "- SETTING & ENVIRONMENT (CUSTOM USER DIRECTIVE): Setting MUST strictly be {}. All character actions, hands-on demonstrations, camera angles, lighting, and ambient atmosphere must realistically take place in this exact location. Maintain absolute physical realism and spatial continuity in this setting across all scenes.\n",
            custom_setting.trim()
        )
    } else {
        niche_setting.to_string()
    };

    let niche_rules = if no_face {
        effective_setting
    } else {
        format!("{effective_setting}{niche_wardrobe}")
    };

    let camera_focus_rules = if is_pov {
        let pov_extras_note = if crowd_extras > 0 {
            format!(" Background MAY naturally show ~{crowd_extras} silent background extras (e.g. joggers, passersby in park/stadium/square, or workers in warehouse) staying strictly in depth-of-field without speaking.")
        } else {
            String::new()
        };
        if is_no_unbox {
            format!("- CAMERA & POV FOCUS (100% PRODUCT-ONLY POV, NO CHARACTER FACE · FIRST-PERSON EYE-LEVEL POV): Camera sits at the user's eye level looking straight down at both hands holding and operating the product! Keep 0 KOL faces on camera while the narrator speaks beside/behind camera and hands operate the real product at 1:1 scale. STRICTLY NO unboxing or packaging.{pov_extras_note}\n")
        } else {
            format!("- CAMERA & POV FOCUS (100% PRODUCT-ONLY POV, NO CHARACTER FACE · FIRST-PERSON EYE-LEVEL POV): Camera sits at the user's eye level looking straight down at both hands holding, unboxing, and operating the product! Keep 0 KOL faces on camera while the narrator speaks beside/behind camera and hands demonstrate real features at 1:1 scale.{pov_extras_note}\n")
        }
    } else if is_no_kol {
        let no_kol_extras = if crowd_extras > 0 {
            format!(" Keep ~{crowd_extras} silent background extras naturally active in the setting (e.g. jogging, walking, working in depth-of-field).")
        } else {
            String::new()
        };
        format!("- CAMERA FOCUS (0-KOL HERO PRODUCT · FLEXIBLE EXTERNAL CAMERA + HANDS-IN-FRAME): Do NOT render a KOL face on camera! Frame the product prominently as the 1:1 hero centerpiece using flexible external camera angles (tabletop, floor-level, or wide stadium/park/square shot), while the presenter stands closely just beside the camera narrating/introducing the product (if voiceover is enabled) and reaching hands/forearms cleanly into frame to touch, point, or operate it.{no_kol_extras}\n")
    } else if pov_percent >= 70 {
        "- CAMERA & POV FOCUS (PRODUCT-CENTRIC 85% · HANDS-ON MEDIUM 3/4 DEMO): Frame the product at true 1:1 scale dominating ~65-75% of the sharp foreground in an angled three-quarter medium shot while the presenter leans/stands cleanly beside or behind it (~25-35% of frame), looking toward the product and speaking naturally WHILE actively operating it with both hands (like tending the fire, operating switches, exercising, or testing). The character's face appears mostly in natural side/angled working profile or only very brief 1-2s glances — STRICTLY FORBIDDEN: tight talking-head/selfie face close-ups pushing the product into the blurred background!\n".to_string()
    } else if camera_focus == "balanced" || (40..70).contains(&pov_percent) {
        "- CAMERA FOCUS (BALANCED 50/50) · PRODUCT-FIRST HANDS-ON DEMO: Keep the camera at a medium three-quarter side angle where the sharp foreground product stays prominent (~65-75% foreground) while the presenter stands/leans beside it (~25-35% frame) speaking while actively working on the product; NEVER cut to tight talking-head face close-ups that shrink or blur the product in the background.\n".to_string()
    } else {
        "- CAMERA FOCUS (KOL REVIEW · MEDIUM/WIDE ANTI-SELFIE FRAMING): Frame the character/KOL at a clean medium or wide shot presenting and actively operating the product in full sharp view in the foreground (~50-65% clarity), alternating smoothly with close-ups of the product in action; NEVER crop into a giant selfie face close-up pushing the product out to a blurry background.\n".to_string()
    };

    let target_age_group = crate::brief::detect_target_age_group(&raw, "", text(p, "presetId", ""));
    let age_cast_directive = match target_age_group {
        crate::brief::TargetAgeGroup::SeniorFamily => "- AGE-APPROPRIATE CASTING (SENIOR / FAMILY CARE): Do NOT default to young/generic reviewers! Match the product's real users: cast warm, relatable Vietnamese seniors (~58-68yo, silver-streaked hair, gentle elder wardrobe) as primary testers, OR pair an adult child (~26-32yo) gifting and guiding mom/dad/grandparent (~58-66yo) trying the product in a cozy home setting.\n",
        crate::brief::TargetAgeGroup::YoungFamily => "- AGE-APPROPRIATE CASTING (YOUNG PARENTS): Cast relatable young parents (~27-35yo) comfortably testing/demonstrating the product in a warm family space.\n",
        crate::brief::TargetAgeGroup::YouthActive => "- AGE-APPROPRIATE CASTING (YOUTHFUL / ATHLETIC): Cast energetic young adults (~19-26yo) wearing sporty/youthful attire suited for dynamic outdoor stadium/park/square or Gen-Z reviews.\n",
        crate::brief::TargetAgeGroup::MatureDiverse => "- AGE-APPROPRIATE CASTING (NATURAL AGE VARIETY): Vary presenter ages organically across ~24-48yo based on context instead of locking every video to a single narrow middle age.\n",
    };

    let mut specs = format!("aspect ratio {ratio}, resolution {quality}, high detail");
    if !no_face {
        if char_count == 1 {
            specs.push_str(
                "; strictly preserve the exact face, facial features, and hairstyle of the attached character reference image across all frames and scenes. DO NOT force the clothing shown in the reference image; instead, dynamically dress the character in the realistic contextual wardrobe defined in the NICHE WARDROBE rules above",
            );
        } else if char_count == 2 {
            specs.push_str(
                "; DUO KOL REVIEW: strictly preserve the exact faces, distinct facial features, and individual hairstyles of BOTH attached character reference images (Character 1 and Character 2) whenever they appear. Maintain dynamic scene staging (Scene 1: Character 1 alone, then duo interaction) without mixing up their facial identities. Both characters wear coordinated, context-appropriate outfits matching the product setting as defined in NICHE WARDROBE rules",
            );
        } else if char_count >= 3 {
            specs.push_str(
                &format!("; MULTI-KOL ENSEMBLE ({char_count} CHARACTERS): strictly preserve the exact facial identities, features, and hairstyles of ALL {char_count} attached character reference images whenever they appear. Maintain dynamic scene staging (Scene 1: Character 1 alone, then duo interaction, then group finale) with each character clearly distinguishable. All {char_count} characters wear coordinated, context-appropriate attire matching the product setting as defined in NICHE WARDROBE rules"),
            );
        }
    }
    if refs.iter().any(|r| r["role"] == "product") {
        specs.push_str("; strictly preserve the exact 1:1 appearance, model, wire/nozzle details, logo, packaging, and colors of the attached product reference images; print [[PRODUCT_TITLE: exact product title visible in the reference image, or NONE]]");
    }

    let crowd_directive = if crowd_extras > 0 {
        let kol_label = if char_count >= 2 {
            format!("{char_count} primary KOL characters")
        } else if char_count == 1 {
            "1 primary KOL character".to_string()
        } else {
            "primary presenter".to_string()
        };
        format!(
            "- BACKGROUND EXTRAS & AMBIENT CROWD ({crowd_extras} PEOPLE): Populate the background/environment naturally with approximately {crowd_extras} incidental extras (e.g., passersby, fellow shoppers, customers, pedestrians, or lifestyle background figures appropriate to the setting). STRICT HIERARCHY RULE: ONLY the {kol_label} are the protagonists who actively speak, demonstrate, hold, and review the product in the foreground. All {crowd_extras} extras remain strictly in the background as silent, non-speaking ambient presence adding organic social proof, realism, and vibrant atmosphere to the scene.\n"
        )
    } else {
        String::new()
    };

    let is_vi = language == "vi" || language.is_empty();
    let pronunciation_rules = if voiceover && is_vi {
        "- VIETNAMESE PRONUNCIATION FOR ENGLISH LOANWORDS, ELECTRICAL SYMBOLS & LARGE NUMBERS: Speak ALL mixed English words and electrical/electronic units naturally in smooth Vietnamese phonetics (NEVER spell letter-by-letter or switch into jarring foreign accents): 'LED'->'lét' (đèn lét), 'Noel'->'nô en', 'W/Watt/Wath'->'oát', 'kW'->'ki lô oát', 'V/Volt/Von'->'vôn', 'A/Amp/Ampere/Ampe'->'am pe', 'mA'->'mi li am pe', 'mAh'->'mi li am pe giờ', 'Hz'->'héc', 'Ω/Ohm'->'ôm', 'DC'->'đê xê', 'AC'->'a xê', 'USB'->'u ét bê', 'Type-C'->'tai xi', 'RGB'->'rờ gờ bê', 'WiFi'->'oai phai', 'Bluetooth'->'bờ lu tút'. For hundreds/thousands/hundred-thousands (e.g. 500, 1.500, 20.000, 100.000), write out clean full Vietnamese words in the spoken script ('năm trăm', 'hai mươi nghìn', 'một trăm nghìn') without raw dotted digits, without stuttering/extra 'không trăm' on round hundreds of thousands, and mention at most 1–2 key numbers ONCE in the whole video (NEVER repeat the same number across scenes).\n"
    } else {
        ""
    };
    let dialogue_quality_rules = if voiceover {
        format!("- NARRATIVE FLOW, ANTI-REPETITION & NATURAL COLLOQUIAL CTA: Write the entire spoken script as ONE connected train of thought before splitting into clips. Scene 2 MUST continue directly from Scene 1's remark or question without re-greeting or re-introducing the product from scratch; Scene 3 MUST add one fresh takeaway then glide smoothly into the ending CTA. STRICT ANTI-REPETITION: NEVER repeat the full product title across scenes (refer to it naturally as 'this set/model/it' from Scene 2 onward) and NEVER reuse filler hype adjectives ('amazing/super/perfect/everyone needs this') or duplicate sentence starters. For the final CTA, speak warmly and casually like a real TikTok/Reels friend (e.g. casual phrasing pointing to the link below; FORBIDDEN: robotic telesales/announcement lines like 'mời xem sản phẩm ở link đính kèm', 'chọn mẫu phù hợp', 'nhanh tay đặt hàng ngay hôm nay').\n{pronunciation_rules}")
    } else {
        String::new()
    };
    let voice_continuity_rule = if char_count == 2 {
        format!("- VOICE & DIALOGUE (1-SPEAKER-PER-CLIP DUO CONVERSATION + OPTIONAL UNISON CTA): Alternating scenes between Character 1 and Character 2 ({lang_instruction}), STRICTLY isolated per clip during hook & demo! FLEXIBLE VOICEOVER-OVER-ACTION: Keep crisp on-camera lip-sync in the opening hook & final CTA scenes; during middle action-heavy usage/workout/testing clips, keep review voiceover flowing naturally OVER the action without forcing presenters to face camera and move lips continuously while exercising, running on a treadmill, rolling an ab wheel, or doing heavy physical labor. Both characters MAY appear together in frame interacting with the product while keeping both identities 100% consistent, as long as ONLY ONE assigned speaker speaks per hook/demo clip and the listener keeps their mouth 100% closed. In Scene 1 ONLY Character 1 speaks; in Scene 2 ONLY Character 2 directly picks up Character 1's point over active full-body/hands-on usage. In the final CTA scene, EITHER 1 character delivers a casual, natural CTA while the other reacts silently, OR (optional unison finale) BOTH characters speak ONE short natural 5-8 word CTA phrase together in chorus blending male & female voices. NEVER have two speakers talk over each other with different lines in one clip.\n{dialogue_quality_rules}")
    } else if char_count >= 3 {
        format!("- VOICE & DIALOGUE (1-SPEAKER-PER-CLIP GROUP ENSEMBLE + OPTIONAL UNISON CTA): Turn-based scenes across all {char_count} characters ({lang_instruction}) forming ONE seamless connected dialogue. FLEXIBLE VOICEOVER-OVER-ACTION: Keep on-camera lip-sync focused at opening hook & closing CTA; during middle heavy-action demo/workout clips, voiceover narrates smoothly OVER real high-effort usage without forcing speakers to look at camera and move lips continuously. Characters MAY share the frame while demonstrating together (maintaining 100% consistent faces/outfits across all scenes), with STRICTLY ONE active speaker per hook/demo clip matching their face gender 100% and non-speaking co-hosts keeping mouths 100% closed. In the final CTA scene, EITHER Character 3 delivers a casual natural CTA alone OR (optional unison finale) ALL {char_count} characters together speak ONE short natural 5-8 word CTA phrase in chorus (blended male+female voices). NEVER mix different lines from multiple speakers in one clip.\n{dialogue_quality_rules}")
    } else {
        format!("- VOICE & DIALOGUE (SINGLE-SPEAKER VOICE CONTINUITY): Narration across ALL scenes MUST strictly be performed by the EXACT SAME single speaker / voice profile ({lang_instruction}) as one uninterrupted conversational flow. FLEXIBLE VOICEOVER-OVER-ACTION: Use crisp on-camera lip-sync mainly in the opening hook and closing CTA; in the middle action-heavy demonstration clips, run natural review voiceover OVER continuous high-effort physical usage (e.g. actually exercising on/with fitness gear, running on treadmill, operating tools) so the KOL does NOT have to face the camera and move lips nonstop while working. Do NOT switch voices or change speaker pitch between scenes.\n{dialogue_quality_rules}")
    };

    let foley_desc = if is_no_unbox {
        "tactile button clicks, motor hum/device whirring, switch clicks, surface touch, material friction, water/air movement, and mechanical feedback. STRICT REQUIREMENT: DO NOT include any box tearing, tape peeling, or unboxing carton SFX"
    } else {
        "unboxing/box opening, tape peeling, carton tear, mechanical button clicks, motor hum/device whirring, surface tapping, material friction"
    };

    let bgm_rule = match &effective_bgm {
        None => "- BACKGROUND MUSIC (BGM): DISABLED (100% OFF). Do NOT add any background music track; keep only clean voiceover and authentic product Foley/SFX.".to_string(),
        Some(bgm_desc) => {
            if voiceover {
                format!("- ROYALTY-FREE INSTRUMENTAL BGM: {bgm_desc}, PURE INSTRUMENTAL ONLY (zero vocals, zero singing, zero humming, zero lyrics, no commercial pop melody), ducked smoothly at ~{bgm_pct}% under the voiceover so spoken dialogue remains 100% dominant and crystal clear with zero copyright claims on Facebook Reels / Meta Rights Manager.")
            } else {
                format!("- IMMERSIVE ROYALTY-FREE INSTRUMENTAL BGM ({bgm_desc}): PURE INSTRUMENTAL ONLY (zero vocals/singing/lyrics), mixed cleanly at ~{bgm_pct}% volume balanced with crisp tactile Foley SFX, perfectly synced to scene cuts. 100% copyright-safe for Meta Reels & Partnership Ads.")
            }
        }
    };
    let ad_compliance = meta_ads_compliance_prompt(p.get("adReady").and_then(|v| v.as_bool()).unwrap_or(true));
    let audio_sfx_rules = if voiceover {
        format!(
            "{voice_continuity_rule}\n\
             - ACTION SOUND EFFECTS (FOLEY / SFX): In addition to clear voiceover, embed rich, realistic scene-action Foley sound effects: {foley_desc}, balanced cleanly under the voiceover.\n\
             {bgm_rule}"
        )
    } else {
        format!(
            "- STRICT NO-VOICEOVER MODE (SILENT REVIEW): There must be NO spoken voiceover, NO dialogue, NO narration, and NO talking character audio at any point! The video relies entirely on visual demonstration, expressive physical actions, and crisp on-screen subtitles/captions.\n\
             {bgm_rule}\n\
             - TACTILE ACTION SOUND EFFECTS (FOLEY / SFX): Highly amplified, crisp, rich, and authentic Foley sound effects: {foley_desc}, synchronized precisely with visual actions to create a deeply satisfying tactile ASMR atmosphere."
        )
    };

    let speech_pacing_line = if voiceover {
        "- VOICEOVER PACE & TIMING: Presenters MUST speak at a brisk, energetic, punchy creator cadence (~1.25x-1.35x natural lively pace from 0s) with crisp articulation and zero awkward pauses between sentences.\n"
    } else {
        ""
    };
    let product_rules = format!(
        "{speech_pacing_line}\
         - ORIGINAL UNIQUE SCRIPT MANDATE (Variant: {legacy_seed} · Angle #{legacy_angle_idx}: {legacy_angle}): Create a 100% BRAND-NEW original storyline, fresh opening hook, distinct real-life testing situation, and completely freshly written dialogue tailored to this angle — NEVER repeat plots, openers, or lines from any earlier video of the same product.\n\
         - MANDATORY FULL PRODUCT APPEARANCE AT 0s & PRODUCT ALWAYS IN FRAME WITH EVERY PRESENTING KOL (NO EMPTY TALKING-HEAD SHOTS): The ENTIRE reviewed product MUST be cleanly visible inside the frame from 0s in its TRUE real-world physical scale relative to human presenters (keep ONE identical real-world scale from 0s to the end; NEVER shrink large furniture like wardrobes/bookshelves/racks to tiny handheld miniatures in Scene 1 then enlarge them in Scene 2!). CRITICAL FRAMING LOCK ACROSS ALL SCENES: Whenever ANY KOL appears or speaks in ANY scene (opening hook, testing demo, or final CTA), the attached reference product (product_p0) MUST remain visibly present in frame right alongside/held/operated by the KOL — NEVER cut to a standalone talking-head shot where a presenter talks continuously without the product visible in frame! For small handheld items, hold or rest on desk beside KOL; for medium/large/bulky items (wardrobes, cabinets, shelves, tables, appliances), stand the full-height product naturally on the floor/room beside presenter(s) touching/opening doors/drawers or carrying/pushing the full-size unit together (keeping non-speaking carriers' mouths 100% closed).\n\
         - ACTION-HEAVY REAL PRODUCT USAGE & NATURAL PRESET-MATCHED EMOTIONS (SWEAT + REALISTIC ACTING): Prioritize continuous, intense real physical usage across middle demo clips (never let the presenter just stand beside equipment or talk endlessly with minimal product interaction: e.g., ab wheel = actively kneeling & rolling multiple reps; treadmill = running on the belt; appliances/tools/furniture = actively operating, loading, scrubbing, testing). KEEP OPENING EXPRESSIONS (0s-3s) COMPLETELY NATURAL AND BELIEVABLE — NEVER overact, contort the face, bulge eyes, or fake-gasp at the start! Match facial emotion progression smoothly to the selected scenario/preset mood: natural curiosity or mild thoughtful skepticism in Scene 1 -> focused physical effort in Scene 2 with authentic physiological signs when exercising or working hard (light sweat sheen on forehead/temples/neck, flushed cheeks, natural breathing) -> genuine relieved smile or delighted enthusiasm in Scene 3.\n         - PRODUCT FIDELITY & EXACT 1:1 REPLICATION (ZERO MORPHING): Every product instance across all scenes (foreground hero unit AND every background/secondary unit on tables, trays, conveyors, or warehouse/factory shelves) MUST remain 100% physically identical to the attached product reference image (product_p0) in silhouette, form factor, true dimensions, exact colorway, wire/body material, nozzle/fitting/button placement, and branding/labels. NEVER morph, simplify, restyle, or substitute generic placeholder shapes on background shelves or during motion/close-ups (e.g., if the reference shows a green copper-wire fairy light with rice-bead micro LEDs, do NOT generate flat strip lights; if it shows a yellow high-pressure braided sprayer hose, do NOT generate a plain green garden hose; in a warehouse/factory setting, stacked boxes/items on racks/conveyors MUST replicate the exact attached reference product rather than random generic goods).\n\
         - PHYSICAL OPERATIONAL REALISM & SOURCE LOGIC: All working demonstrations must obey authentic physical laws:\n\
           * Water/fluid sprayers, hoses, pumps, high-pressure washers, irrigation pipes: Water NEVER sprays magically from a disconnected, floating hose in mid-air! The hose or spray tool MUST be visibly connected to an authentic water source (outdoor garden faucet, electric/petrol water pump, or backpack sprayer tank with tight couplings). Water spraying from the nozzle must exhibit realistic fluid dynamics, high-pressure stream/atomized mist, surface splashing, and genuine wetting.\n\
           * Lights & electrical appliances: Plug-in devices must have visible power connection to an electrical outlet/power adapter, or a visible battery box with switch ON matching the reference image. Illumination must match the exact LED bead color, density, and glow.\n\
           * Tools & devices: Switches, levers, and triggers must be physically engaged before operation with authentic mechanical feedback."
    );

    if kind == "image" {
        format!("Please generate an image ({specs}): {raw}")
    } else if duration <= 10 {
        format!(
            "STEP 1: Outline a concise 1-scene review hook for this product.\n\
             STEP 2: Generate a {duration}-second video ({specs}).\n\
             NICHE & CAMERA REQUIREMENTS:\n\
             {niche_rules}\
             {age_cast_directive}\
             {camera_focus_rules}\
             {crowd_directive}\
             {ad_compliance}\
             AUDIO & SOUND REQUIREMENTS:\n\
             {audio_sfx_rules}\n\
             {product_rules}\n\
             Product & Style: {raw}"
        )
    } else {
        let clips = duration.div_ceil(10);
        let scene_breakdown = if pov_percent >= 100 || (camera_focus == "pov" && char_count == 0) {
            if clips == 2 {
                if is_no_unbox {
                    "- Scene 1 (Direct In-Use Hook 0-10s): Engaging first-person POV hook with hands directly holding and operating the ready-to-use product (STRICTLY NO box opening, NO packaging). Immediate curiosity test / surprising hook demonstrating real-world value with authentic operating SFX. Focus 90% on product.\n\
                     - Scene 2 (Hands-on Working Demo & Final Verdict 10-20s): Extreme macro close-up testing key features, practical working action in realistic setting with authentic operating SFX, and immediate visible benefits.".to_string()
                } else {
                    "- Scene 1 (POV Hook 0-10s): Engaging first-person POV unboxing / introduction with hands holding the product, showing clean packaging and crisp unboxing SFX. Focus 90% on product.\n\
                     - Scene 2 (Hands-on Working Demo & Final Verdict 10-20s): Extreme macro close-up testing key features, practical working action in realistic setting with authentic operating SFX, and immediate visible benefits.".to_string()
                }
            } else {
                let mid_end = clips - 1;
                if is_no_unbox {
                    format!(
                        "- Scene 1 (Direct In-Use Hook 0-10s): Engaging first-person POV hook, hands holding and actively using ready-to-use product (STRICTLY NO box opening, NO packaging), focusing immediately on functional details and authentic tactile SFX.\n\
                         - Scenes 2 to {mid_end} (Hands-on Working Demo): Extreme macro details, active operating demonstration in realistic environment, demonstrating practical problem-solving with authentic mechanical/device SFX. Smooth continuous hands-on action between scenes.\n\
                         - Scene {clips} (Final Verdict & Macro Result): Final close-up inspection, flawless result display, clear on-screen recommendation."
                    )
                } else {
                    format!(
                        "- Scene 1 (POV Hook 0-10s): Engaging first-person POV hook, hands unboxing product with crisp package-opening SFX, focusing immediately on product details.\n\
                         - Scenes 2 to {mid_end} (Hands-on Working Demo): Extreme macro details, active operating demonstration in realistic environment, demonstrating practical problem-solving with authentic mechanical/device SFX. Smooth continuous hands-on action between scenes.\n\
                         - Scene {clips} (Final Verdict & Macro Result): Final close-up inspection, flawless result display, clear on-screen recommendation."
                    )
                }
            }
        } else if char_count == 2 {
            if clips == 2 {
                if is_no_unbox {
                    "- Scene 1 (Solo Dramatic Skeptic Hook · Product-First 0-10s): Medium 3/4 shot keeping the full product sharp in foreground (~65% frame) while Character 1 leans beside it actively testing and stating a relatable doubt ('Đừng vội mua nếu...', NO tight talking-head face close-up). Only Character 1 is on screen.\n\
                     - Scene 2 (Character 2 Testing & Proof 10-20s): Cut to Character 2 in medium 3/4 hands-on demo proving product performance with crisp tactile SFX (if Character 1 appears nearby, Character 1 looks at the product with mouth 100% closed). Only Character 2 speaks in this clip, matching Character 2's gender voice.".to_string()
                } else {
                    "- Scene 1 (Solo Dramatic Skeptic Hook · Product-First 0-10s): Medium 3/4 shot keeping the full product sharp in foreground (~65% frame) beside open box while Character 1 leans in actively checking it and stating a relatable doubt (NO tight talking-head face close-up). Only Character 1 is on screen.\n\
                     - Scene 2 (Character 2 Testing & Proof 10-20s): Cut to Character 2 in medium 3/4 hands-on demo unboxing and proving product performance with crisp tactile SFX (if Character 1 appears nearby, Character 1 looks at the product with mouth 100% closed). Only Character 2 speaks in this clip, matching Character 2's gender voice.".to_string()
                }
            } else {
                let mid_end = clips - 1;
                if is_no_unbox {
                    format!(
                        "- Scene 1 (Solo Dramatic Skeptic Hook · Product-First 0-10s): Medium 3/4 shot placing full product sharp in foreground (~65% frame) while Character 1 leans beside it actively inspecting/testing and stating a relatable doubt (NO tight face selfie close-up). Only Character 1 is on screen during the hook; Character 2 has NOT appeared yet.\n\
                         - Scenes 2 to {mid_end} (Character 2 Hands-On Demo & Proof): Cut to Character 2 in medium 3/4 angle operating the product continuously while speaking over/during action with crisp mechanical sounds (if Character 1 is present, Character 1 watches silently with mouth 100% closed).\n\
                         - Scene {clips} (Duo Verdict & Optional Unison CTA): Product stays prominent in foreground as both characters finish testing: ONE speaks CTA casually or both speak ONE short shared 5-8 word CTA in unison."
                    )
                } else {
                    format!(
                        "- Scene 1 (Solo Dramatic Skeptic Hook · Product-First 0-10s): Medium 3/4 shot placing full product sharp in foreground (~65% frame) beside open box while Character 1 leans beside it testing and stating a relatable doubt (NO tight face selfie close-up). Only Character 1 is on screen during the hook; Character 2 has NOT appeared yet.\n\
                         - Scenes 2 to {mid_end} (Character 2 Hands-On Demo & Proof): Cut to Character 2 in medium 3/4 angle operating the product continuously while speaking over/during action with crisp mechanical sounds (if Character 1 is present, Character 1 watches silently with mouth 100% closed).\n\
                         - Scene {clips} (Duo Verdict & Optional Unison CTA): Product stays prominent in foreground as both characters finish testing: ONE speaks CTA casually or both speak ONE short shared 5-8 word CTA in unison."
                    )
                }
            }
        } else if char_count >= 3 {
            let mid_end = clips - 1;
            if is_no_unbox {
                format!(
                    "- Scene 1 (Solo Dramatic Hook · Product-First 0-10s): Medium 3/4 shot with full product sharp in ~65-75% foreground while Character 1 leans beside it starting active hands-on use with crisp operating SFX (NO tight face selfie close-up!). STRICT REQUIREMENT: Only Character 1 is on screen during the hook to maintain focal intensity and suspense; Characters 2 and 3 do NOT appear yet.\n\
                     - Scenes 2 to {mid_end} (Hands-on POV & Character 2 Solo Demo): Medium 3/4 product-focused angle with Character 2 speaking while operating the product (only Character 2 speaks).\n\
                     - Scene {clips} (Trio Ensemble Verdict & Optional Unison CTA): NOW and only now, Character 3 joins in a dynamic wide group shot: either Character 3 speaks the final CTA ALONE while Characters 1 and 2 react silently, OR all {char_count} characters speak ONE short shared CTA together in unison chorus."
                )
            } else {
                format!(
                    "- Scene 1 (Solo Dramatic Hook · Product-First 0-10s): Medium 3/4 shot with full product sharp in ~65-75% foreground while Character 1 leans beside it opening/checking it with crisp SFX (NO tight face selfie close-up!). STRICT REQUIREMENT: Only Character 1 is on screen during the hook to maintain focal intensity and suspense; Characters 2 and 3 do NOT appear yet.\n\
                     - Scenes 2 to {mid_end} (Hands-on POV & Character 2 Solo Demo): Medium 3/4 product-focused angle with Character 2 speaking while operating the product (only Character 2 speaks).\n\
                     - Scene {clips} (Trio Ensemble Verdict & Optional Unison CTA): NOW and only now, Character 3 joins in a dynamic wide group shot: either Character 3 speaks the final CTA ALONE while Characters 1 and 2 react silently, OR all {char_count} characters speak ONE short shared CTA together in unison chorus."
                )
            }
        } else if clips == 2 {
            if is_no_unbox {
                "- Scene 1 (Solo High-Impact Hook · Product-First 0-10s): Medium 3/4 side-angle shot with the product taking ~65-75% sharp foreground while Character 1 leans/stands beside it actively starting real use and speaking the hook WHILE working (NO tight selfie face close-up, STRICTLY NO box opening).\n\
                 - Scene 2 (Hands-on Demo & Final Verdict 10-20s): Continuous medium 3/4 angle showing real working action & key details (~70% product foreground) while Character 1 completes the demo and delivers a casual CTA without hogging the frame.".to_string()
            } else {
                "- Scene 1 (Solo High-Impact Hook · Product-First 0-10s): Medium 3/4 side-angle shot with the product taking ~65-75% sharp foreground while Character 1 leans/stands beside it actively unboxing/testing and speaking the hook WHILE working (NO tight selfie face close-up).\n\
                 - Scene 2 (Hands-on Demo & Final Verdict 10-20s): Continuous medium 3/4 angle showing real working action & key details (~70% product foreground) while Character 1 completes the demo and delivers a casual CTA without hogging the frame.".to_string()
            }
        } else {
            let mid_end = clips - 1;
            if is_no_unbox {
                format!(
                    "- Scene 1 (Solo High-Impact Hook · Product-First 0-10s): Medium 3/4 side-angle shot placing the full product sharply in ~65-75% foreground while Character 1 leans/stands cleanly beside it actively operating the product from 0s and speaking naturally while looking at and working on it (NO tight selfie face close-up! STRICTLY NO box opening).\n\
                     - Scenes 2 to {mid_end} (Hands-on Product-First Working Demo): Stay tight on the product in action (~70% frame clarity: flames, motion, operation) with Character 1 continuing hands-on use beside/behind the unit as voiceover flows smoothly over real work.\n\
                     - Scene {clips} (Final Verdict & Personal Satisfaction): Medium 3/4 shot keeping full product prominent in foreground while Character 1 smiles naturally with satisfied relief and delivers a concise casual CTA."
                )
            } else {
                format!(
                    "- Scene 1 (Solo High-Impact Hook · Product-First 0-10s): Medium 3/4 side-angle shot placing the full product sharply in ~65-75% foreground while Character 1 leans/stands cleanly beside it unboxing/testing from 0s and speaking naturally while working on it (NO tight selfie face close-up!).\n\
                     - Scenes 2 to {mid_end} (Hands-on Product-First Working Demo): Stay tight on the product in action (~70% frame clarity: operation, textures, real results) with Character 1 continuing hands-on use beside/behind the unit as voiceover flows smoothly over real work.\n\
                     - Scene {clips} (Final Verdict & Personal Satisfaction): Medium 3/4 shot keeping full product prominent in foreground while Character 1 smiles naturally with satisfied relief and delivers a concise casual CTA."
                )
            }
        };

        let character_continuity_instruction = if is_pov {
            if crowd_extras > 0 {
                format!("- FIRST-PERSON EYE-LEVEL POV WITH BACKGROUND EXTRAS: Maintain identical product appearance at 1:1 scale seen from eye-level looking down at user hands, consistent offscreen narrator voice, and ~{crowd_extras} natural silent background extras in depth-of-field (no KOL face on camera).\n")
            } else {
                "- FIRST-PERSON EYE-LEVEL POV: Maintain identical product physical appearance, lighting, materials, consistent offscreen narrator voice + natural user hands from first-person eye-level angle across ALL scenes (no KOL face on camera).\n".to_string()
            }
        } else if is_no_kol {
            if crowd_extras > 0 {
                format!("- 0-KOL HERO PRODUCT WITH FLEXIBLE CAMERA & BACKGROUND EXTRAS: Maintain identical product appearance at 1:1 scale on flexible wide/tabletop camera framing, offscreen presenter narrating beside camera + hands reaching into frame, and ~{crowd_extras} silent background extras in depth-of-field (no KOL face on camera).\n")
            } else {
                "- 0-KOL HERO PRODUCT WITH FLEXIBLE CAMERA: Maintain identical product physical appearance at 1:1 scale on flexible wide/tabletop camera framing, consistent offscreen presenter voice beside camera + natural hands reaching into frame across ALL scenes (no KOL face on camera).\n".to_string()
            }
        } else if char_count == 2 {
            "- DYNAMIC SCENE-BY-SCENE DUO STAGING & IDENTITY CONTINUITY: Characters appear strictly according to their assigned scene sequence (Scene 1: Character 1 ALONE on screen; Scene 2: Duo interaction; Scene 3: Duo verdict). When any character appears, strictly preserve their individual face, distinct facial features, and hairstyle based on their respective reference image. DO NOT cram both characters into Scene 1; maintain natural camera staging and distinct vocal profiles.\n".to_string()
        } else if char_count >= 3 {
            format!("- DYNAMIC SCENE-BY-SCENE GROUP ENSEMBLE STAGING ({char_count} CHARACTERS): Characters appear strictly according to their assigned scene sequence (Scene 1: Character 1 ALONE on screen; Scene 2: Hands-on POV & Duo interaction; Scene 3: All {char_count} characters together for final verdict). Whenever any character appears, strictly preserve their distinct facial identity, features, and hairstyle based on their reference image. DO NOT crowd all {char_count} characters into Scene 1 or Scene 2; respect cinematic pacing before the group finale.\n")
        } else {
            "- Strictly maintain identical character face, hairstyle, contextual wardrobe, room lighting, and product physical appearance across ALL scenes.\n".to_string()
        };

        let crowd_staging_in_scenes = if crowd_extras > 0 {
            format!(
                "\n- SCENE-BY-SCENE BACKGROUND CROWD PRESENCE ({crowd_extras} PEOPLE):\n  \
                 * In Scene 1 (Hook): Establishing medium shot with approximately {crowd_extras} background extras visible in the environment (walking past, shopping, working, observing), creating a lively realistic setting while the foreground presenter hooks the audience.\n  \
                 * In Scenes 2 to {}: Medium and wide angles reveal the hands-on demonstration with the {crowd_extras} incidental background extras naturally continuing ambient activities in the depth-of-field.\n  \
                 * In Scene {clips} (Final Verdict): The foreground presenter delivers the verdict while the background extras add bustling authentic atmosphere and organic social proof.\n  \
                 * STRICT: The {crowd_extras} extras remain silent in the background; ONLY the foreground presenter(s) hold and speak about the product.",
                clips.saturating_sub(1).max(2)
            )
        } else {
            String::new()
        };

        format!(
            "STEP 1 (COHERENT STORYBOARD & SCRIPT):\n\
             Write a seamless {clips}-scene video narrative with strict temporal, character, product, niche, and audio continuity ({lang_instruction}):\n\
             {scene_breakdown}\
             {crowd_staging_in_scenes}\n\n\
             STEP 2 (STRICT CONTINUITY, CAMERA MOTION & NICHE REALISM):\n\
             {character_continuity_instruction}\
             {niche_rules}\
             {age_cast_directive}\
             {camera_focus_rules}\
             {crowd_directive}\
             {ad_compliance}\
             {product_rules}\n\
             {audio_sfx_rules}\n\
             - Use matched camera motion (e.g. smooth pan, continuous action, push-in) to ensure scene transitions feel like ONE continuous cinematic video.\n\n\
             STEP 3 (FAST SEAMLESS STITCHING — NO EXTRA FRAME AUDITS):\n\
             - Use ffmpeg in your workspace with fast stream concat/encode to assemble all clips in order into final_stitched_{duration}s.mp4 without audio pops or visual freeze, and present the final video in chat immediately (skip post-stitch frame-extraction audits to save time).\n\n\
             Specs: {specs}\n\
             Product & Style: {raw}"
        )
    }
}
fn duration(p: &Value) -> u64 {
    text(p, "duration", "30s")
        .chars()
        .filter(char::is_ascii_digit)
        .collect::<String>()
        .parse::<u64>()
        .unwrap_or(30)
        .clamp(5, 60)
}

async fn run_task(app: Shared, id: &str, recover: bool) -> Result<Value> {
    let task = app.store.lock().await.task(id)?;
    let mut p = app.store.lock().await.task_payload(&task)?;
    let account_id = text(&task, "account_id", "").to_string();
    let kind = text(&task, "type", "chat").to_string();
    let account = app.store.lock().await.account(&account_id)?;
    let settings = app.store.lock().await.settings.clone();
    let proxy_str = text(&account, "proxy", "");
    let proxy_opt = if proxy_str.is_empty() || proxy_str == "direct" {
        None
    } else {
        Some(proxy_str)
    };
    let mut last_error = String::new();
    let provider_setup_started = std::time::Instant::now();
    let mut opened = None;
    for attempt in 0..=2 {
        match app
            .browsers
            .ensure_with_proxy(
                &account_id,
                text(&settings, "chromeBin", ""),
                settings["showChromeWindow"] != false,
                proxy_opt,
            )
            .await
        {
            Ok(r) => {
                opened = Some(r);
                break;
            }
            Err(e) => {
                last_error = e.to_string();
                if recover {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(500 * (1 << attempt))).await;
            }
        }
    }
    let record = opened.with_context(|| format!("Không mở được Chrome: {last_error}"))?;
    app.browsers.pin(&account_id).await;
    app.store.lock().await.update_account(
        &account_id,
        json!({"cdp_port":record.port,"last_used":now()}),
    )?;
    let (target_id, mut c) = if recover {
        let old_target = text(&task, "target_id", "");
        match app.browsers.page(&record, Some(old_target), "").await {
            Ok(s) => s,
            Err(_) => {
                let u = text(&task, "thread_url", "");
                if !is_muse_url(u) || !u.contains("/thread/") || u.ends_with("/thread/new") {
                    bail!("Không xác minh được thread đã gửi trước khi app thoát");
                }
                app.browsers.page(&record, None, u).await?
            }
        }
    } else {
        let (target, c) = app
            .browsers
            .page(&record, None, "https://muse.ai/thread/new")
            .await?;
        apply_cookies(&c, &account).await?;
        c.send("Page.navigate", json!({"url":"https://muse.ai/thread/new"}))
            .await?;
        (target, c)
    };
    app.task_update(id, json!({"target_id":target_id})).await?;
    if recover {
        let expected = text(&task, "thread_url", "");
        if !valid_thread_url(expected) {
            bail!("Không xác minh được URL thread đã gửi");
        }
        let current = c.eval("location.href").await?;
        if current.as_str().unwrap_or("").split('?').next() != expected.split('?').next() {
            c.send("Page.navigate", json!({"url":expected})).await?;
        }
        app.task_update(
            id,
            json!({"expires_at":now() + monitoring_timeout(&settings, &p, &kind)}),
        )
        .await?;
        // A running generation can legitimately disable the composer. Recovery
        // only requires its thread to load; never wait for an idle composer.
        for _ in 0..30 {
            if c.eval("location.hostname.endsWith('muse.ai') && document.readyState !== 'loading'")
                .await
                .unwrap_or(Value::Bool(false))
                == true
            {
                break;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    } else {
        ready(&c).await?;
    }
    if !recover {
        let refs = p["referenceImages"].as_array().cloned().unwrap_or_default();
        let ref_count = refs.len();
        if ref_count > 0 {
            let char_count = refs.iter().filter(|r| r["role"] == "character").count();
            let prod_count = refs.iter().filter(|r| r["role"] == "product").count();
            let mut parts = Vec::new();
            if char_count > 0 {
                parts.push(format!("{} KOL", char_count));
            }
            if prod_count > 0 {
                parts.push(format!("{} sản phẩm", prod_count));
            }
            app.task_update(
                id,
                json!({
                    "progress": 18,
                    "progress_indeterminate": false,
                    "progress_text": format!("Đang đính kèm {} ảnh ({}) vào Muse.ai", ref_count, parts.join(", "))
                }),
            )
            .await?;
        }
        let attach_started = std::time::Instant::now();
        attach(&c, &p["referenceImages"]).await?;
        let sent_prompt = generation_prompt(&p, &kind);
        let mut metrics = task["metrics"].clone();
        if !metrics.is_object() {
            metrics = json!({});
        }
        metrics["attach_ms"] = json!(attach_started.elapsed().as_millis() as u64);
        metrics["sent_prompt_chars"] = json!(sent_prompt.chars().count());
        metrics["sent_prompt_words"] = json!(sent_prompt.split_whitespace().count());
        metrics["browser_prepare_ms"] = json!(provider_setup_started.elapsed().as_millis() as u64);
        app.task_update(id, json!({"metrics":metrics})).await?;
        let baseline = c.eval(ATTACHMENTS).await?;
        let state = c.eval(STATUS).await?;
        let deadline = now() + monitoring_timeout(&settings, &p, &kind);
        app.task_update(id,json!({"baseline":baseline,"base_count":state["cnt"],"expires_at":deadline,"stage":"ready"})).await?;
        send_once(&app, id, &c, &sent_prompt, false).await?;
    }
    // Capture primary product reference thumbnail before stripping base64 buffers
    let primary_thumb_b64 = p["referenceImages"]
        .as_array()
        .and_then(|arr| {
            arr.iter()
                .find(|img| img["role"] == "product" || img["role"] == "reference")
                .or_else(|| arr.first())
        })
        .and_then(|img| img.get("b64").and_then(|v| v.as_str()))
        .map(str::to_string);

    // The request remains on disk for recovery. Release base64 image buffers
    // while waiting for remote generation, including duplicate UI metadata.
    if let Some(refs) = p["referenceImages"].as_array_mut() {
        for image in refs {
            if let Some(o) = image.as_object_mut() {
                o.remove("b64");
                o.remove("dataUrl");
            }
        }
    }
    let initial = app.store.lock().await.task(id)?;
    let baseline: HashSet<String> = initial["baseline"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|a| ["src", "vSrc", "iSrc"].map(|k| text(a, k, "").to_string()))
        .filter(|s| !s.is_empty())
        .collect();
    let base_count = initial["base_count"].as_u64().unwrap_or(0);
    let mut deadline = initial["expires_at"].as_i64().unwrap_or(now() + 600);
    let mut rejected_artifacts: HashSet<String> = initial["failed_artifact_sources"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_string)
        .collect();
    let mut idle = 0;
    let mut last_text = String::new();
    let mut stable = 0;
    let mut reconnects = 0;
    let mut ticks = 0;
    let mut max_wait_pct: u64 = 30;
    let wait_started = std::time::Instant::now();
    let mut candidate_key = String::new();
    let mut candidate_stable = 0;
    let mut candidate_seen_at = std::time::Instant::now();
    let mut duration_probes = std::collections::HashMap::<String, (std::time::Instant, f64)>::new();
    let default_title = text(&p, "productTitle", text(&p, "title", ""));
    let mut product_title = if !default_title.is_empty() {
        default_title.to_string()
    } else {
        let pr = text(&p, "prompt", "");
        if let Some(idx) = pr.find('.') {
            pr[..idx].trim().to_string()
        } else {
            String::new()
        }
    };
    product_title = crate::consistency::output_title(&p, &product_title);
    let mut thread_url = text(&initial, "thread_url", "").to_string();
    loop {
        tokio::time::sleep(Duration::from_millis(750)).await;
        ticks += 1;
        let st = match c.eval(STATUS).await {
            Ok(st) => {
                reconnects = 0;
                st
            }
            Err(e) => {
                reconnects += 1;
                if reconnects > 2 {
                    bail!("Mất kết nối Chrome: {e}");
                }
                // Reconnect the same target/thread, never create a fresh request.
                tokio::time::sleep(Duration::from_secs(reconnects)).await;
                c = app.browsers.page(&record, Some(&target_id), "").await?.1;
                continue;
            }
        };
        if let Ok(href) = c.eval("location.href").await {
            if let Some(u) = href.as_str() {
                if u.starts_with("chrome-error://") {
                    let _ = app.browsers.close(&account_id).await;
                    bail!("Chrome gặp lỗi mạng (ERR_PROXY_CONNECTION_FAILED). Đã tự động đóng phiên để thử lại.");
                }
                if u != thread_url
                    && is_muse_url(u)
                    && u.contains("/thread/")
                    && !u.ends_with("/thread/new")
                {
                    app.task_update(id, json!({"thread_url":u})).await?;
                    thread_url = u.to_string();
                }
            }
        }
        let tail = text(&st, "tail", "").to_lowercase();
        if [
            "err_proxy_connection_failed",
            "không có internet",
            "no internet",
            "err_connection_refused",
            "err_connection_timed_out",
            "err_name_not_resolved",
            "err_internet_disconnected",
        ]
        .iter()
        .any(|s| tail.contains(s))
        {
            let _ = app.browsers.close(&account_id).await;
            bail!("Mất kết nối mạng qua Proxy (ERR_PROXY_CONNECTION_FAILED). Đã tự động ngắt kết nối lỗi để thử lại.");
        }
        if ["sign in to muse", "authentication required"]
            .iter()
            .any(|s| tail.contains(s))
        {
            bail!("Phiên Muse.ai đã hết hạn");
        }
        let txt = text(&st, "txt", "");
        let st_tail = text(&st, "tail", "");
        let running = st["stop"] == true;
        if running {
            idle = 0;
        } else {
            idle += 1;
        }
        if txt == last_text {
            stable += 1;
        } else {
            stable = 0;
            last_text = txt.into();
        }
        if let Some(t) = st["productTitle"].as_str() {
            if !t.is_empty() && t != "NONE" {
                product_title = crate::consistency::output_title(&p, t);
            }
        }
        let _ = app
            .updates
            .send(json!({"type":"chat","taskId":id,"text":txt}));
        if kind == "chat" {
            if st["cnt"].as_u64().unwrap_or(0) > base_count
                && !txt.is_empty()
                && !running
                && idle >= 3
                && stable >= 3
            {
                let _ = sync_cookies(&app, &account_id, &c).await;
                return Ok(
                    json!({"text":txt,"taskId":id,"accountId":account_id,"accountName":account["name"]}),
                );
            }
        } else {
            let all = c.eval(ATTACHMENTS).await?;
            let mut candidates: Vec<Value> = all
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|a| {
                    let video = a["hasVideo"] == true || !text(a, "vSrc", "").is_empty();
                    let src = if video {
                        text(a, "vSrc", text(a, "src", ""))
                    } else {
                        text(a, "src", "")
                    };
                    if (kind == "video") == video
                        && !src.is_empty()
                        && !baseline.contains(src)
                        && !rejected_artifacts.contains(src)
                    {
                        let mut a = a.clone();
                        a["selected_src"] = json!(src);
                        Some(a)
                    } else {
                        None
                    }
                })
                .collect();
            let long = kind == "video" && duration(&p) > 10;
            if kind == "video" {
                for a in &mut candidates {
                    if a["dur"].as_f64().unwrap_or(0.) <= 0. {
                        let src = text(a, "selected_src", "").to_string();
                        let cached = duration_probes.get(&src);
                        let d = if let Some((_, d)) = cached
                            .filter(|(at, d)| *d > 0. || at.elapsed() < Duration::from_secs(30))
                        {
                            *d
                        } else {
                            let js =
                                include_str!("../resources/scripts/buildProbeVideoDurationJs.js")
                                    .replace("__SOURCE_JSON__", &json!(src).to_string());
                            let d = c
                                .eval(&js)
                                .await
                                .ok()
                                .and_then(|v| v.as_f64())
                                .unwrap_or(0.);
                            duration_probes.insert(src, (std::time::Instant::now(), d));
                            d
                        };
                        a["dur"] = json!(d);
                    }
                }
            }
            let mut probed_unverified_mp4 = false;
            let mut best = if kind == "video" {
                candidates
                    .iter()
                    .rev()
                    .find(|a| complete_video(a, duration(&p)))
                    .or_else(|| {
                        (!running && idle >= 2 && stable >= 2)
                            .then(|| candidates.iter().rev().find(|a| valid_finished_video(a)))
                            .flatten()
                    })
            } else {
                candidates.last()
            };
            if kind == "video"
                && best.is_none()
                && !running
                && idle >= 3
                && stable >= 3
                && detect_muse_usage_limit(st_tail).is_none()
            {
                if let Some(cand) = candidates
                    .iter()
                    .rev()
                    .find(|a| a["dur"].as_f64().unwrap_or(0.) <= 0. && is_likely_video_candidate(a))
                {
                    probed_unverified_mp4 = true;
                    best = Some(cand);
                }
            }
            if best.is_none() && !running && idle >= 2 {
                if let Some(limit_msg) = detect_muse_usage_limit(st_tail) {
                    if candidates.is_empty() {
                        let _ = app
                            .task_update(id, json!({"submission":"rejected_limit"}))
                            .await;
                    }
                    {
                        let mut store = app.store.lock().await;
                        let existing_quota = store
                            .account(&account_id)
                            .map(|a| a["quota"].clone())
                            .unwrap_or_else(|_| json!({}));
                        let merged_quota =
                            merge_quota_with_limit_notice(&existing_quota, st_tail, &limit_msg);
                        let _ = store.update_account(
                            &account_id,
                            json!({"last_error": &limit_msg, "quota": merged_quota}),
                        );
                    }
                    let _ = app
                        .task_update(
                            id,
                            json!({"last_observation":{"agent_text":txt.chars().take(4000).collect::<String>(),"status_step":limit_msg,"running":false,"observed_at":now()}}),
                        )
                        .await;
                    bail!("{limit_msg}");
                }
            }
            if kind == "video" && best.is_none() && !running && idle >= 4 && stable >= 3 {
                if let Some(error) = upstream_video_error(txt) {
                    app.task_update(id, json!({"last_observation":{"agent_text":txt.chars().take(4000).collect::<String>(),"status_step":error,"running":false,"observed_at":now()}})).await?;
                    bail!("{error}");
                }
            }
            if best.is_none()
                && idle >= 4
                && c.eval(
                    "Boolean(document.querySelector('[data-testid=\"chat-video-not-found\"]'))",
                )
                .await?
                    == true
            {
                bail!("Muse.ai: Không tìm thấy video trên đám mây (chat-video-not-found)");
            }
            if ticks % 10 == 0 || now() >= deadline {
                app.task_update(id, json!({"last_artifacts":candidates.iter().map(|a| json!({"source":a["selected_src"],"duration":a["dur"]})).collect::<Vec<_>>()})).await?;
            }
            let key = best
                .map(|a| a["selected_src"].to_string())
                .unwrap_or_default();
            if !key.is_empty() && key == candidate_key {
                candidate_stable += 1;
            } else {
                candidate_key = key;
                candidate_seen_at = std::time::Instant::now();
                candidate_stable = 1;
            }
            // A verified, stable final video may be ready while a decorative
            // status spinner is still mounted. Do not wait on that spinner.
            if (kind == "video" && best.is_some() && candidate_stable >= 2)
                || (kind != "video" && idle >= 3)
            {
                if let Some(a) = best {
                    let artifact_confirm_ms = candidate_seen_at.elapsed().as_millis() as u64;
                    app.task_update(id,json!({"stage":"downloading","progress":95,"progress_indeterminate":false,"progress_text":"Đang tải và xác minh file video","artifact":a})).await?;
                    let fallback = p["referenceImages"]
                        .as_array()
                        .and_then(|r| r.iter().find(|r| r["role"] == "product"))
                        .and_then(|r| r["name"].as_str())
                        .unwrap_or("");
                    if product_title.is_empty() && !fallback.is_empty() {
                        product_title = std::path::Path::new(fallback)
                            .file_stem()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .into();
                    }
                    let provider_finished = now();
                    let download_started = std::time::Instant::now();
                    let mut sources = vec![text(a, "selected_src", "").to_string()];
                    if kind != "video" {
                        for alternate in a["sourceOptions"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .filter_map(Value::as_str)
                        {
                            if !sources.iter().any(|u| u == alternate) {
                                sources.push(alternate.to_string());
                            }
                        }
                    }
                    let mut downloaded = None;
                    let mut last_error = None;
                    for source in sources {
                        match download(
                            &app,
                            id,
                            &c,
                            &source,
                            DownloadSpec {
                                kind: &kind,
                                title: &product_title,
                                thumb_b64: primary_thumb_b64.as_deref(),
                                requested_seconds: duration(&p),
                            },
                        )
                        .await
                        {
                            Ok(v) => {
                                downloaded = Some(v);
                                break;
                            }
                            Err(e) => last_error = Some(e),
                        }
                    }
                    let mut saved = if let Some(saved) = downloaded {
                        saved
                    } else {
                        let current = app.store.lock().await.task(id)?;
                        let source = text(a, "selected_src", "");
                        if can_export_cast_artifact(&current, &kind, source) {
                            rejected_artifacts.insert(source.to_string());
                            deadline = now() + monitoring_timeout(&settings, &p, &kind);
                            app.task_update(id,json!({"artifact_export_requested":true,"failed_artifact_sources":rejected_artifacts,"expires_at":deadline,"progress_text":"Muse đang xuất lại tệp ảnh đã có, không tạo ảnh mới"})).await?;
                            let export=format!("Ảnh đã tạo ở URL {source} không tải được vì hostname VM không truy cập được. KHÔNG TẠO LẠI ẢNH, KHÔNG gọi mô hình sinh ảnh/video, KHÔNG đổi nội dung hay nhân vật. Chỉ lấy đúng tệp ảnh đã có trong workspace, sao chép/xuất lại vào thư mục output và trình bày bằng file ảnh đính kèm tải được trong chat (như file video/file xuất), không chỉ trả đường dẫn VM hoặc markdown ảnh từ hostname cũ. Nếu không còn tệp, báo rõ, không tự tạo thay thế.");
                            send_once(&app, id, &c, &export, true).await?;
                            idle = 0;
                            stable = 0;
                            continue;
                        }
                        return Err(
                            last_error.unwrap_or_else(|| anyhow::anyhow!("Thiếu nguồn media"))
                        );
                    };
                    if kind == "video" && probed_unverified_mp4 && long && !recover {
                        let actual_secs = saved["duration"].as_f64().unwrap_or(0.0);
                        let followups = app
                            .store
                            .lock()
                            .await
                            .task(id)
                            .ok()
                            .and_then(|t| t["followup_count"].as_u64())
                            .unwrap_or(0);
                        if actual_secs < duration(&p) as f64 * 0.90 && followups < 1 {
                            if let Some(fname) = saved["filename"].as_str() {
                                if let Ok(bad_path) = app.store.lock().await.media_path(fname) {
                                    let _ = tokio::fs::remove_file(bad_path).await;
                                }
                            }
                            if let Some(tname) = saved["thumbnail"].as_str() {
                                if let Ok(tp) = app.store.lock().await.media_path(tname) {
                                    let _ = tokio::fs::remove_file(tp).await;
                                }
                            }
                            let bad_src = text(a, "selected_src", "").to_string();
                            rejected_artifacts.insert(bad_src);
                            let _ = app
                                .task_update(
                                    id,
                                    json!({"failed_artifact_sources":rejected_artifacts}),
                                )
                                .await;
                            idle = 7;
                            stable = 0;
                            continue;
                        }
                    }
                    let download_ms = download_started.elapsed().as_millis() as u64;
                    let post_started = std::time::Instant::now();
                    if kind == "video" {
                        let voice_mastered =
                            postprocess_video_voice(&app, id, &mut saved, &p, &product_title).await;
                        if p.get("adReady").and_then(|v| v.as_bool()).unwrap_or(true)
                            && p["controlledChild"] != true
                        {
                            master_meta_ad_ready_video(&app, id, &mut saved, voice_mastered).await;
                        }
                    }
                    let current = app.store.lock().await.task(id)?;
                    let mut metrics = current["metrics"].clone();
                    if !metrics.is_object() {
                        metrics = json!({});
                    }
                    metrics["download_ms"] = json!(download_ms);
                    metrics["artifact_confirm_ms"] = json!(artifact_confirm_ms);
                    metrics["postprocess_ms"] = json!(post_started.elapsed().as_millis() as u64);
                    if let (Some(start), Some(created)) = (
                        current["monitoring_started_at"].as_i64(),
                        current["created_at"].as_i64(),
                    ) {
                        metrics["queue_ms"] = json!((start - created).max(0) * 1000);
                    }
                    if let Some(start) = current["render_started_at"].as_i64() {
                        metrics["provider_wait_ms"] =
                            json!((provider_finished - start).max(0) * 1000);
                    }
                    app.task_update(id, json!({"metrics":metrics})).await?;
                    let _ = sync_cookies(&app, &account_id, &c).await;
                    app.store.lock().await.update_account(
                        &account_id,
                        json!({"use_count":account["use_count"].as_u64().unwrap_or(0)+1,"last_error":""}),
                    )?;
                    return Ok(if kind == "video" {
                        json!({"taskId":id,"accountId":account_id,"accountName":account["name"],"productTitle":product_title,"video":saved})
                    } else {
                        json!({"taskId":id,"accountId":account_id,"accountName":account["name"],"productTitle":product_title,"images":[saved]})
                    });
                }
            }
            if !recover
                && idle >= 4
                && detect_muse_usage_limit(st_tail).is_none()
                && upstream_video_error(txt).is_none()
            {
                let current = app.store.lock().await.task(id)?;
                let followups = current["followup_count"].as_u64().unwrap_or(0);
                if long
                    && p["controlledChild"] != true
                    && best.is_none()
                    && p["creativePlan"].is_null()
                    && idle >= 7
                    && followups < 1
                    && (st["cnt"].as_u64().unwrap_or(0) > base_count || !candidates.is_empty())
                {
                    let n = duration(&p);
                    let followup = if candidates.is_empty() {
                        format!("Please now render the storyboard as sequential video clips, then use ffmpeg in your workspace to stitch them into ONE MP4 around {n} seconds and present the final video attachment. Keep longer results intact, do not trim or speed up.")
                    } else {
                        format!("The clips are not yet a complete {n}-second video. If any individual scene encountered a temporary render glitch, replace it with a clean close-up demonstration angle or stitch all completed clips in order into final_stitched_{n}s.mp4 using ffmpeg, then present that final MP4 attachment. Keep all footage when longer than the approximate target; do not trim or speed up. Do not get stuck or halt.")
                    };
                    app.task_update(id, json!({"followup_count":followups+1}))
                        .await?;
                    send_once(&app, id, &c, &followup, true).await?;
                    idle = 0;
                    stable = 0;
                }
            }
        }
        if ticks % 2 == 0 || now() >= deadline {
            let elapsed = wait_started.elapsed().as_secs();
            let status = text(&st, "statusStep", "");
            let status = if status.is_empty() {
                if running {
                    "Muse đang xử lý"
                } else if kind == "chat" {
                    "Đang chờ nội dung trả lời"
                } else {
                    "Chưa có video hoàn chỉnh"
                }
            } else {
                status
            };
            let curve_pct = 30
                + ((64.0 * (elapsed as f64 / (elapsed as f64 + 75.0))).round() as u64).min(64);
            let txt_tail: String = text(&st, "txt", "")
                .chars()
                .rev()
                .take(240)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect();
            let parsed_pct = extract_percent_from_text(status)
                .or_else(|| extract_percent_from_text(&txt_tail))
                .unwrap_or(0)
                .clamp(0, 94);
            max_wait_pct = max_wait_pct.max(curve_pct.max(parsed_pct)).clamp(30, 94);
            app.task_update(id, json!({
                "stage":"waiting", "progress":max_wait_pct, "progress_indeterminate":false,
                "progress_text":format!("{} ({}m {:02}s) · {}", if p["creativeWorkflow"]=="muse_direct"{"Muse đang viết và dựng video"}else{"Đang chờ Muse"}, elapsed / 60, elapsed % 60, status),
                "elapsed_seconds":elapsed,
                "last_observation":{"agent_text":text(&st,"txt", "").chars().take(4000).collect::<String>(),"status_step":status,"running":running,"observed_at":now()}
            })).await?;
        }
        if now() >= deadline {
            if kind == "video" {
                bail!("Quá thời gian chờ Muse.ai; chưa nhận được video đủ thời lượng. Dùng Kiểm tra lại để theo dõi thread cũ");
            }
            bail!("Quá thời gian chờ Muse.ai; không nhận được kết quả đầy đủ");
        }
        if ticks % 15 == 0 {
            let _ = c
                .send(
                    "Emulation.setFocusEmulationEnabled",
                    json!({"enabled":true}),
                )
                .await;
            let _ = c
                .send("Page.setWebLifecycleState", json!({"state":"active"}))
                .await;
        }
    }
}

pub(crate) async fn video_seconds(path: &std::path::Path) -> Result<f64> {
    let probe = ["/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe"]
        .into_iter()
        .find(|p| std::path::Path::new(p).exists())
        .unwrap_or("ffprobe");
    let mut command = tokio::process::Command::new(probe);
    command
        .kill_on_drop(true)
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=codec_type,duration:format=duration",
            "-of",
            "json",
        ])
        .arg(path);
    let output = tokio::time::timeout(Duration::from_secs(20), command.output())
        .await
        .context("Quá thời gian xác minh file video")?
        .context("Cần ffprobe để xác minh file video; chưa thể báo hoàn tất")?;
    if !output.status.success() {
        bail!("File tải về không phải video hợp lệ");
    }
    let info: Value = serde_json::from_slice(&output.stdout)?;
    let stream = info["streams"]
        .as_array()
        .and_then(|a| a.first())
        .context("File không có luồng video")?;
    let seconds = text(stream, "duration", "")
        .parse::<f64>()
        .ok()
        .or_else(|| text(&info["format"], "duration", "").parse::<f64>().ok())
        .unwrap_or(0.);
    Ok(seconds)
}

async fn validate_video_file(path: &std::path::Path, _requested_seconds: u64) -> Result<f64> {
    let seconds = video_seconds(path).await?;
    if !seconds.is_finite() || seconds < 3.0 {
        bail!("Video quá ngắn hoặc rỗng ({seconds:.1}s)");
    }
    Ok(seconds)
}

struct DownloadSpec<'a> {
    kind: &'a str,
    title: &'a str,
    thumb_b64: Option<&'a str>,
    requested_seconds: u64,
}

fn can_export_cast_artifact(task: &Value, kind: &str, source: &str) -> bool {
    kind == "image"
        && task["controlled_child"] == true
        && task["controlled_key"] == "cast"
        && task["artifact_export_requested"] != true
        && url::Url::parse(source).is_ok_and(|u| {
            u.scheme() == "https" && u.host_str().is_some_and(|h| h.ends_with(".metaaivm.com"))
        })
}

// Use the task's managed Chrome network stack (including its proxy/extension).
// This reads a public artifact; it neither disables CORS/web security nor sends
// the Muse session cookie to the artifact host.
async fn browser_media(c: &Cdp, src: &str) -> Result<(Vec<u8>, String)> {
    let frame = c.send("Page.getFrameTree", json!({})).await?;
    let resource=c.send_timeout("Network.loadNetworkResource",json!({"frameId":frame["frameTree"]["frame"]["id"],"url":src,"options":{"disableCache":false,"includeCredentials":false}}),Duration::from_secs(60)).await?;
    let resource = &resource["resource"];
    if resource["success"] != true {
        bail!(
            "Chrome artifact network: {} / HTTP {}",
            resource["netErrorName"],
            resource["httpStatusCode"]
        );
    }
    let stream = resource["stream"]
        .as_str()
        .context("Chrome artifact has no stream")?;
    let result = tokio::time::timeout(Duration::from_secs(90), async {
        let mut bytes = Vec::new();
        loop {
            let chunk = c
                .send("IO.read", json!({"handle":stream,"size":512*1024}))
                .await?;
            let raw = text(&chunk, "data", "");
            if chunk["base64Encoded"] != true && !(raw.is_empty() && chunk["eof"] == true) {
                bail!("Chrome returned a non-binary artifact stream");
            }
            bytes.extend(STANDARD.decode(raw)?);
            if bytes.len() > 512 * 1024 * 1024 {
                bail!("Media exceeds 512 MB");
            }
            if chunk["eof"] == true {
                break;
            }
        }
        let mime = resource["headers"]
            .as_object()
            .and_then(|h| {
                h.iter()
                    .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
            })
            .and_then(|(_, v)| v.as_str())
            .unwrap_or("application/octet-stream")
            .to_string();
        Ok::<_, anyhow::Error>((bytes, mime))
    })
    .await;
    let _ = c.send("IO.close", json!({"handle":stream})).await;
    result.context("Chrome artifact read timeout")?
}

async fn download(
    app: &Shared,
    task_id: &str,
    c: &Cdp,
    src: &str,
    spec: DownloadSpec<'_>,
) -> Result<Value> {
    let DownloadSpec {
        kind,
        title,
        thumb_b64,
        requested_seconds,
    } = spec;
    let prepare = include_str!("../resources/scripts/prepare_download.js")
        .replace("__SOURCE_JSON__", &json!(src).to_string());
    let native = if src.starts_with("https://") {
        match browser_media(c, src).await {
            Ok(v) => Some(v),
            Err(e) => {
                app.log(
                    format!("Không tải được artifact qua mạng Chrome: {e}"),
                    "warn",
                )
                .await;
                None
            }
        }
    } else {
        None
    };
    let (direct_bytes, size, mime) = if let Some((bytes, mime)) = native {
        let size = bytes.len() as u64;
        (Some(bytes), size, mime)
    } else {
        match c.eval(&prepare).await {
            Ok(info) => {
                let s = info["size"].as_u64().context("Không đọc được media")?;
                if s == 0 || s > 512 * 1024 * 1024 {
                    bail!("Kích thước media không hợp lệ");
                }
                let m = text(
                    &info,
                    "mime",
                    if kind == "video" {
                        "video/mp4"
                    } else {
                        "image/png"
                    },
                )
                .to_string();
                (None, s, m)
            }
            Err(e) => {
                if src.starts_with("http://") || src.starts_with("https://") {
                    app.log(
                    format!("Chrome gặp lỗi tải ({e}), tự động chuyển sang tải trực tiếp bằng Rust engine..."),
                    "info",
                )
                .await;
                    let proxy_cfg = {
                        let store = app.store.lock().await;
                        let task = store.task(task_id).ok();
                        let acc_id = task
                            .as_ref()
                            .map(|t| text(t, "account_id", ""))
                            .unwrap_or("");
                        store.account(acc_id).ok().and_then(|a| {
                            a.get("proxy").and_then(|p| p.as_str()).map(str::to_string)
                        })
                    };
                    let mut builder = reqwest::Client::builder().timeout(Duration::from_secs(90));
                    if let Some(ref p_str) = proxy_cfg {
                        if p_str != "direct" && !p_str.trim().is_empty() {
                            if let Some(parsed) = crate::proxy::ParsedProxy::parse(p_str) {
                                let proxy_url = if let (Some(u), Some(p)) =
                                    (&parsed.username, &parsed.password)
                                {
                                    format!(
                                        "{}://{}:{}@{}:{}",
                                        parsed.protocol, u, p, parsed.host, parsed.port
                                    )
                                } else {
                                    format!("{}://{}:{}", parsed.protocol, parsed.host, parsed.port)
                                };
                                if let Ok(proxy) = reqwest::Proxy::all(&proxy_url) {
                                    builder = builder.proxy(proxy);
                                }
                            }
                        }
                    }
                    let client = builder.build()?;
                    let resp = client.get(src).send().await?;
                    if !resp.status().is_success() {
                        bail!("Tải media trực tiếp thất bại: HTTP {}", resp.status());
                    }
                    let m = resp
                        .headers()
                        .get("content-type")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or(if kind == "video" {
                            "video/mp4"
                        } else {
                            "image/png"
                        })
                        .to_string();
                    let bytes = resp.bytes().await?;
                    let s = bytes.len() as u64;
                    (Some(bytes.to_vec()), s, m)
                } else {
                    return Err(e);
                }
            }
        }
    };
    if size == 0 || size > 512 * 1024 * 1024 {
        bail!("Kích thước media không hợp lệ");
    }
    if kind == "video" && (mime.starts_with("image/") || mime.starts_with("text/")) {
        bail!("Muse trả về ảnh hoặc văn bản thay vì file video");
    }
    let ext = match mime.split(';').next().unwrap_or("") {
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        "video/quicktime" => "mov",
        "image/jpeg" => "jpg",
        "image/webp" => "webp",
        "image/png" => "png",
        _ => {
            if kind == "video" {
                "mp4"
            } else {
                "png"
            }
        }
    };
    let clean: String = title
        .chars()
        .map(|c| {
            if c.is_control() || c == ' ' || "<>:\"/\\|?*#%&{}$!'@+=`[](),;".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let mut collapsed = String::new();
    let mut last_underscore = false;
    for c in clean.chars() {
        if c == '_' {
            if !last_underscore {
                collapsed.push('_');
                last_underscore = true;
            }
        } else {
            collapsed.push(c);
            last_underscore = false;
        }
    }
    let clean = collapsed.trim_matches(['_', '.', ' ']);
    let clean_trunc: String = clean.chars().take(60).collect();
    let basename = if clean_trunc.is_empty() {
        kind
    } else {
        &clean_trunc
    };
    let uuid_suffix = &uuid::Uuid::new_v4().simple().to_string()[..8];
    let filename = format!("{basename}_{uuid_suffix}.{ext}");
    let private_dir = {
        let store = app.store.lock().await;
        crate::controlled::artifact_directory(&store, &store.task(task_id)?)?
    };
    let path = if let Some(dir) = &private_dir {
        dir.join(&filename)
    } else {
        app.store.lock().await.media_path(&filename)?
    };

    // If a thumbnail base64 was provided (for non-video), write it alongside as {basename}_{suffix}_thumb.jpg
    let thumb_name = format!("{basename}_{uuid_suffix}_thumb.jpg");
    let mut saved_thumbnail = None;
    if kind != "video" {
        if let Some(b64) = thumb_b64 {
            if let Ok(bytes) = STANDARD.decode(b64) {
                if let Ok(thumb_path) = if let Some(dir) = &private_dir {
                    Ok(dir.join(&thumb_name))
                } else {
                    app.store.lock().await.media_path(&thumb_name)
                } {
                    if tokio::fs::write(&thumb_path, bytes).await.is_ok() {
                        saved_thumbnail = Some(thumb_name.clone());
                    }
                }
            }
        }
    }

    let partial = path.with_file_name(format!(".{task_id}.partial"));
    let _ = tokio::fs::remove_file(&partial).await;
    let mut file = tokio::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(&partial)
        .await?;
    let result = async {
        if let Some(ref b) = direct_bytes {
            file.write_all(b).await?;
        } else {
            for offset in (0..size).step_by(512 * 1024) {
                let end = (offset + 512 * 1024).min(size);
                let js = include_str!("../resources/scripts/download_chunk.js")
                    .replace("__OFFSET__", &offset.to_string())
                    .replace("__END__", &end.to_string());
                let chunk = c.eval(&js).await?;
                let bytes = STANDARD.decode(chunk.as_str().context("Media chunk missing")?)?;
                if bytes.len() as u64 != end - offset {
                    bail!("Media chunk truncated");
                }
                file.write_all(&bytes).await?;
            }
        }
        file.sync_all().await?;
        drop(file);
        let verified_duration = if kind == "video" {
            Some(validate_video_file(&partial, requested_seconds).await?)
        } else {
            None
        };
        tokio::fs::rename(&partial, &path).await?;
        if kind == "video" {
            if let Ok(thumb_path) = if let Some(dir) = &private_dir {
                Ok(dir.join(&thumb_name))
            } else {
                app.store.lock().await.media_path(&thumb_name)
            } {
                let ffmpeg_bin = resolve_media_binary("ffmpeg");
                let _ = tokio::process::Command::new(ffmpeg_bin)
                    .args(["-y", "-ss", "1.2", "-i"])
                    .arg(&path)
                    .args(["-vframes", "1", "-q:v", "2"])
                    .arg(&thumb_path)
                    .output()
                    .await;
                if thumb_path.exists() {
                    saved_thumbnail = Some(thumb_name.clone());
                }
            }
        }
        Ok::<Option<f64>, anyhow::Error>(verified_duration)
    }
    .await;
    let _ = c.eval("delete window.__museDownload").await;
    if result.is_err() {
        let _ = tokio::fs::remove_file(&partial).await;
    }
    let verified_duration = result?;

    let mut out = json!({
        "filename": filename,
        "url": format!("/v1/media/{}", percent_encoding::utf8_percent_encode(&filename, percent_encoding::NON_ALPHANUMERIC)),
        "mime": mime,
        "size": size,
    });
    if let Some(secs) = verified_duration {
        out["duration"] = json!(secs);
    }
    if private_dir.is_some() {
        out["url"] = Value::Null;
        out["private"] = json!(true);
    }
    if let Some(ref t_name) = saved_thumbnail {
        out["thumbnail"] = json!(t_name);
        out["thumbnail_url"] = json!(format!(
            "/v1/media/{}",
            percent_encoding::utf8_percent_encode(t_name, percent_encoding::NON_ALPHANUMERIC)
        ));
    }
    Ok(out)
}

async fn postprocess_video_voice(
    app: &Shared,
    task_id: &str,
    saved: &mut Value,
    p: &Value,
    product_title: &str,
) -> bool {
    if p["creativeWorkflow"] == "muse_direct" || p["controlledChild"] == true {
        return false;
    }
    let voiceover = p.get("voiceover").and_then(|v| v.as_bool()).unwrap_or(true);
    let voice_engine = p
        .get("voiceEngine")
        .and_then(|v| v.as_str())
        .unwrap_or("edge");
    if !voiceover || voice_engine == "none" {
        return false;
    }

    let raw_filename = match saved.get("filename").and_then(|f| f.as_str()) {
        Some(f) if !f.is_empty() => f.to_string(),
        _ => return false,
    };

    let video_path = match app.store.lock().await.media_path(&raw_filename) {
        Ok(p) => p,
        Err(_) => return false,
    };

    if !video_path.exists() {
        return false;
    }

    let _ = app
        .task_update(
            task_id,
            json!({
                "stage": "voiceover",
                "progress": 98,
                "progress_text": "🎙️ Đang tạo giọng đọc AI & hòa âm nhạc nền..."
            }),
        )
        .await;

    // Determine script text:
    let script_text = if let Some(st) = p.get("scriptText").and_then(|s| s.as_str()) {
        if !st.trim().is_empty() {
            st.to_string()
        } else {
            String::new()
        }
    } else {
        String::new()
    };

    let script_text = if script_text.is_empty() {
        let refs = p
            .get("referenceImages")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let char_count = refs.iter().filter(|r| r["role"] == "character").count();

        let desc = p
            .get("description")
            .or_else(|| p.get("productDescription"))
            .and_then(|d| d.as_str())
            .unwrap_or("");

        let mut clean_desc: String = desc
            .lines()
            .map(|l| l.trim())
            .filter(|l| {
                !l.is_empty() && !l.starts_with('#') && !l.contains("http") && !l.starts_with("===")
            })
            .take(3)
            .collect::<Vec<_>>()
            .join(". ");

        if clean_desc.len() > 180 {
            clean_desc = clean_desc.chars().take(180).collect();
        }

        let p_title = if product_title.is_empty() {
            p.get("title")
                .and_then(|t| t.as_str())
                .unwrap_or("sản phẩm")
        } else {
            product_title
        };

        if char_count == 2 {
            if !clean_desc.is_empty() {
                format!(
                    "KOL 1: Chào mọi người, hôm nay cùng mình đập hộp và test thử {p_title} này nhé! \
                     KOL 2: Chuẩn luôn, cầm đầm tay cực kỳ. {clean_desc}. Hai đứa mình test thấy rất ưng, mọi người tham khảo nha!"
                )
            } else {
                format!(
                    "KOL 1: Chào mọi người, hôm nay chúng mình mang đến siêu phẩm {p_title} đây! \
                     KOL 2: Thiết kế siêu đẹp, hoàn thiện tỉ mỉ và dùng cực tiện lợi. Hai đứa mình test đều mê mẩn luôn, các bạn tham khảo ngay nha!"
                )
            }
        } else if char_count >= 3 {
            if !clean_desc.is_empty() {
                format!(
                    "KOL 1: Xem chúng mình vừa săn được gì này, {p_title} hot rần rần dạo gần đây! \
                     KOL 2: Công nhận luôn, {clean_desc}. Dùng mượt mà và tiện lợi bất ngờ! \
                     KOL 3: Chuẩn 100 điểm, cả nhóm mình test xong ai cũng ưng ý. Rất đáng để sở hữu nha các bạn!"
                )
            } else {
                format!(
                    "KOL 1: Hôm nay cả nhóm quyết định chốt đơn thử {p_title} xem có đỉnh như lời đồn không nha! \
                     KOL 2: Bất ngờ thực sự luôn, hoàn thiện tỉ mỉ, cầm chắc tay và công năng quá ấn tượng! \
                     KOL 3: Cả ba chúng mình đều đồng ý đây là món đồ cực kỳ đáng tiền, mọi người tranh thủ rinh ngay nhé!"
                )
            }
        } else {
            if !clean_desc.is_empty() {
                format!("Hôm nay cùng mình trải nghiệm {p_title} nhé. {clean_desc}. Trải nghiệm thực tế rất ưng ý, mọi người cùng tham khảo nha!")
            } else {
                format!("Hôm nay cùng mình trải nghiệm {p_title} nhé. Sản phẩm trên tay cầm cực kỳ chắc chắn, hoàn thiện tỉ mỉ và đáp ứng rất tốt nhu cầu sử dụng hàng ngày. Rất đáng để sở hữu, các bạn cùng tham khảo nha!")
            }
        }
    } else {
        script_text
    };

    let voice_preset = p
        .get("voicePreset")
        .and_then(|v| v.as_str())
        .unwrap_or("nu_reviewer");
    let duck_volume = p.get("duckVolume").and_then(|v| v.as_f64()).unwrap_or(0.25);
    let voice_sample = p.get("voiceSample").and_then(|v| v.as_str()).unwrap_or("");

    // Prepare temp ref_audio file if voice_sample is provided (e.g. data:audio/... or base64)
    let mut temp_ref_audio: Option<std::path::PathBuf> = None;
    let mut ref_audio_arg = String::new();

    if !voice_sample.is_empty() {
        if voice_sample.starts_with("data:audio") || voice_sample.starts_with("data:application") {
            if let Some(comma_pos) = voice_sample.find(',') {
                let b64_part = &voice_sample[comma_pos + 1..];
                if let Ok(bytes) = STANDARD.decode(b64_part) {
                    let tmp = std::env::temp_dir().join(format!("muse_ref_voice_{}.wav", task_id));
                    if tokio::fs::write(&tmp, bytes).await.is_ok() {
                        ref_audio_arg = tmp.to_string_lossy().to_string();
                        temp_ref_audio = Some(tmp);
                    }
                }
            }
        } else if std::path::Path::new(voice_sample).exists() {
            ref_audio_arg = voice_sample.to_string();
        }
    }

    // Locate Python binary
    let candidates = [
        "/Library/Frameworks/Python.framework/Versions/3.14/bin/python3",
        "/usr/local/bin/python3",
        "/opt/homebrew/bin/python3",
        "python3",
        "python",
    ];
    let mut py_bin = "python3".to_string();
    for cand in candidates {
        if std::path::Path::new(cand).exists() {
            py_bin = cand.to_string();
            break;
        }
    }

    // Prepare voice_engine.py script
    let script_content = include_str!("../resources/scripts/voice_engine.py");
    let script_file = std::env::temp_dir().join("muse_voice_engine.py");
    let _ = std::fs::write(&script_file, script_content);

    let mastered_temp = video_path.with_file_name(format!(".mastered_{task_id}.mp4"));
    let _ = tokio::fs::remove_file(&mastered_temp).await;

    let mut cmd = tokio::process::Command::new(&py_bin);
    cmd.arg(&script_file)
        .arg("process")
        .arg("--video")
        .arg(&video_path)
        .arg("--text")
        .arg(&script_text)
        .arg("--engine")
        .arg(voice_engine)
        .arg("--voice")
        .arg(voice_preset)
        .arg("--duck-volume")
        .arg(duck_volume.to_string())
        .arg("--output")
        .arg(&mastered_temp);

    if !ref_audio_arg.is_empty() {
        cmd.arg("--ref-audio").arg(&ref_audio_arg);
    }

    let output = cmd.output().await;

    // Cleanup temp reference audio
    if let Some(ref tmp) = temp_ref_audio {
        let _ = tokio::fs::remove_file(tmp).await;
    }

    let mut mastered = false;
    match output {
        Ok(out) => {
            if out.status.success() && mastered_temp.exists() {
                if let Ok(meta) = tokio::fs::metadata(&mastered_temp).await {
                    if meta.len() > 1000 {
                        let _ = tokio::fs::rename(&mastered_temp, &video_path).await;
                        mastered = true;
                        if let Some(obj) = saved.as_object_mut() {
                            obj.insert("size".to_string(), json!(meta.len()));
                        }
                        // Re-extract fresh thumbnail from final mastered video
                        let stem = raw_filename
                            .rsplit_once('.')
                            .map(|(s, _)| s)
                            .unwrap_or(&raw_filename);
                        let final_thumb = format!("{stem}_thumb.jpg");
                        if let Ok(thumb_path) = app.store.lock().await.media_path(&final_thumb) {
                            let ffmpeg_bin = resolve_media_binary("ffmpeg");
                            let _ = tokio::process::Command::new(ffmpeg_bin)
                                .args(["-y", "-ss", "1.2", "-i"])
                                .arg(&video_path)
                                .args(["-vframes", "1", "-q:v", "2"])
                                .arg(&thumb_path)
                                .output()
                                .await;
                        }
                        app.log(
                            format!(
                                "Đã hòa âm giọng đọc AI ({voice_engine}/{voice_preset}) và nhạc nền cho video {raw_filename}"
                            ),
                            "info",
                        )
                        .await;
                    }
                }
            } else {
                let err_msg = String::from_utf8_lossy(&out.stderr);
                app.log(format!("Hòa âm thất bại, giữ video gốc: {err_msg}"), "warn")
                    .await;
            }
        }
        Err(e) => {
            app.log(format!("Không thể khởi chạy Voice Engine: {e}"), "warn")
                .await;
        }
    }

    let _ = tokio::fs::remove_file(&mastered_temp).await;
    mastered
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct MetaAdMasterReport {
    pub video_reencoded: bool,
    pub audio_added: bool,
    pub loudness_normalized: bool,
}

fn resolve_media_binary(name: &str) -> String {
    let brew = format!("/opt/homebrew/bin/{name}");
    if std::path::Path::new(&brew).exists() {
        return brew;
    }
    let usr_local = format!("/usr/local/bin/{name}");
    if std::path::Path::new(&usr_local).exists() {
        return usr_local;
    }
    name.to_string()
}

fn parse_ffprobe_rate(raw: &str) -> f64 {
    if let Some((a, b)) = raw.split_once('/') {
        let num = a.trim().parse::<f64>().unwrap_or(0.0);
        let den = b.trim().parse::<f64>().unwrap_or(1.0);
        if den > 0.0 {
            num / den
        } else {
            0.0
        }
    } else {
        raw.trim().parse::<f64>().unwrap_or(0.0)
    }
}

async fn run_ad_ready_ffmpeg_pass(
    ffmpeg_bin: &str,
    input: &std::path::Path,
    output: &std::path::Path,
    video_ok: bool,
    has_audio: bool,
    copy_audio: bool,
    apply_loudnorm: bool,
) -> Result<()> {
    let mut cmd = tokio::process::Command::new(ffmpeg_bin);
    cmd.kill_on_drop(true)
        .args(["-v", "error", "-y", "-i"])
        .arg(input);
    if !has_audio {
        cmd.args([
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo",
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-shortest",
        ]);
    } else {
        cmd.args(["-map", "0:v:0", "-map", "0:a:0"]);
    }
    if video_ok {
        cmd.args(["-c:v", "copy"]);
    } else {
        cmd.args([
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1",
            "-c:v",
            "libx264",
            "-profile:v",
            "high",
            "-level",
            "4.1",
            "-pix_fmt",
            "yuv420p",
            "-r",
            "30",
            "-preset",
            "veryfast",
            "-crf",
            "19",
        ]);
    }
    if copy_audio {
        cmd.args(["-c:a", "copy"]);
    } else {
        if has_audio {
            cmd.args([
                "-af",
                if apply_loudnorm {
                    "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000"
                } else {
                    "aresample=48000"
                },
            ]);
        }
        cmd.args(["-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k"]);
    }
    cmd.args(["-movflags", "+faststart", "-map_metadata", "-1"])
        .arg(output);
    let out = tokio::time::timeout(Duration::from_secs(180), cmd.output())
        .await
        .context("Quá thời gian chuẩn hóa MP4 Meta Ads")??;
    if !out.status.success() {
        bail!(
            "ffmpeg Meta Ads pass thất bại: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        );
    }
    Ok(())
}

pub(crate) async fn ensure_meta_ad_ready_mp4(
    path: &std::path::Path,
    skip_loudnorm: bool,
) -> Result<MetaAdMasterReport> {
    let ffprobe_bin = resolve_media_binary("ffprobe");
    let ffmpeg_bin = resolve_media_binary("ffmpeg");
    let probe = tokio::time::timeout(
        Duration::from_secs(20),
        tokio::process::Command::new(&ffprobe_bin)
            .kill_on_drop(true)
            .args([
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,codec_name,pix_fmt,width,height,r_frame_rate,avg_frame_rate,sample_aspect_ratio,sample_rate,channels",
                "-of",
                "json",
            ])
            .arg(path)
            .output(),
    )
    .await
    .context("Quá thời gian đọc thông số video Meta Ads")?
    .context("Không khởi chạy được ffprobe")?;
    if !probe.status.success() {
        bail!("ffprobe không đọc được file video");
    }
    let info: Value = serde_json::from_slice(&probe.stdout)?;
    let streams = info["streams"].as_array().cloned().unwrap_or_default();
    let v = streams
        .iter()
        .find(|s| s["codec_type"] == "video")
        .context("Thiếu luồng video")?;
    let a = streams.iter().find(|s| s["codec_type"] == "audio");

    let v_codec = text(v, "codec_name", "");
    let pix_fmt = text(v, "pix_fmt", "");
    let sar = text(v, "sample_aspect_ratio", "");
    let avg_fps = parse_ffprobe_rate(text(v, "avg_frame_rate", ""));
    let r_fps = parse_ffprobe_rate(text(v, "r_frame_rate", ""));
    let fps = if avg_fps > 0.0 { avg_fps } else { r_fps };
    let w = v["width"].as_u64().unwrap_or(0);
    let h = v["height"].as_u64().unwrap_or(0);
    let even_dims = w > 0 && h > 0 && w % 2 == 0 && h % 2 == 0;
    let video_ok = even_dims
        && v_codec == "h264"
        && pix_fmt == "yuv420p"
        && (sar.is_empty() || sar == "N/A" || sar == "1:1" || sar == "0:1")
        && (1.0..=60.5).contains(&fps);

    let has_audio = a.is_some();
    let a_codec = a.map(|s| text(s, "codec_name", "")).unwrap_or("");
    let a_rate = a
        .and_then(|s| text(s, "sample_rate", "").parse::<u32>().ok())
        .unwrap_or(0);
    let a_ch = a.and_then(|s| s["channels"].as_u64()).unwrap_or(0);
    let copy_audio =
        has_audio && skip_loudnorm && a_codec == "aac" && a_rate == 48000 && a_ch == 2;
    let want_loudnorm = has_audio && !skip_loudnorm;

    let tmp_out = path.with_file_name(format!(".adready_{}.mp4", uuid::Uuid::new_v4().simple()));
    let _ = tokio::fs::remove_file(&tmp_out).await;

    let mut applied_loudnorm = want_loudnorm;
    let pass = run_ad_ready_ffmpeg_pass(
        &ffmpeg_bin,
        path,
        &tmp_out,
        video_ok,
        has_audio,
        copy_audio,
        want_loudnorm,
    )
    .await;
    if pass.is_err() && want_loudnorm {
        let _ = tokio::fs::remove_file(&tmp_out).await;
        applied_loudnorm = false;
        run_ad_ready_ffmpeg_pass(
            &ffmpeg_bin,
            path,
            &tmp_out,
            video_ok,
            has_audio,
            false,
            false,
        )
        .await?;
    } else {
        pass?;
    }

    if let Err(err) = validate_video_file(&tmp_out, 0).await {
        let _ = tokio::fs::remove_file(&tmp_out).await;
        return Err(err);
    }
    let meta = tokio::fs::metadata(&tmp_out).await?;
    if meta.len() <= 1000 {
        let _ = tokio::fs::remove_file(&tmp_out).await;
        bail!("File MP4 sau chuẩn hóa rỗng");
    }
    tokio::fs::rename(&tmp_out, path).await?;
    Ok(MetaAdMasterReport {
        video_reencoded: !video_ok,
        audio_added: !has_audio,
        loudness_normalized: applied_loudnorm,
    })
}

async fn master_meta_ad_ready_video(
    app: &Shared,
    task_id: &str,
    saved: &mut Value,
    voice_mastered: bool,
) {
    if saved["private"] == true {
        return;
    }
    let raw_filename = match saved.get("filename").and_then(|f| f.as_str()) {
        Some(f) if !f.is_empty() => f.to_string(),
        _ => return,
    };
    let video_path = match app.store.lock().await.media_path(&raw_filename) {
        Ok(p) => p,
        Err(_) => return,
    };
    if !video_path.exists() {
        return;
    }
    let _ = app
        .task_update(
            task_id,
            json!({
                "stage": "ad_ready",
                "progress": 99,
                "progress_text": "🛡️ Đang chuẩn hóa MP4 chuẩn Meta Ads (H.264 + AAC 48kHz)..."
            }),
        )
        .await;
    match ensure_meta_ad_ready_mp4(&video_path, voice_mastered).await {
        Ok(report) => {
            if let Ok(meta) = tokio::fs::metadata(&video_path).await {
                if let Some(obj) = saved.as_object_mut() {
                    obj.insert("size".to_string(), json!(meta.len()));
                    obj.insert("ad_ready".to_string(), json!(true));
                }
            }
            if report.video_reencoded || saved.get("thumbnail").is_none() {
                let stem = raw_filename
                    .rsplit_once('.')
                    .map(|(s, _)| s)
                    .unwrap_or(&raw_filename);
                let final_thumb = format!("{stem}_thumb.jpg");
                if let Ok(thumb_path) = app.store.lock().await.media_path(&final_thumb) {
                    let ffmpeg_bin = resolve_media_binary("ffmpeg");
                    let _ = tokio::process::Command::new(ffmpeg_bin)
                        .args(["-y", "-ss", "1.2", "-i"])
                        .arg(&video_path)
                        .args(["-vframes", "1", "-q:v", "2"])
                        .arg(&thumb_path)
                        .output()
                        .await;
                }
            }
            let mode = if report.video_reencoded {
                "re-encode H.264 yuv420p"
            } else {
                "stream-copy H.264"
            };
            let audio_note = if report.audio_added {
                "thêm audio im lặng 48kHz"
            } else if report.loudness_normalized {
                "AAC 48kHz -14 LUFS"
            } else {
                "AAC 48kHz"
            };
            app.log(
                format!("🛡️ Đã chuẩn hóa Meta Ads ({mode} + {audio_note} + faststart) cho {raw_filename}"),
                "info",
            )
            .await;
        }
        Err(err) => {
            app.log(
                format!("Không thể chuẩn hóa Meta Ads cho {raw_filename}, giữ video gốc: {err}"),
                "warn",
            )
            .await;
        }
    }
}

fn chrome_ip_result(value: &Value) -> Result<Value> {
    if value["error"] == true {
        bail!(
            "Dịch vụ kiểm tra IP: {}",
            text(value, "reason", "không phản hồi")
        );
    }
    let ip = text(value, "ip", "");
    ip.parse::<std::net::IpAddr>()
        .context("IP Chrome không hợp lệ")?;
    let country = text(value, "country_code", text(value, "country", "")).to_ascii_uppercase();
    if country.len() != 2 || !country.bytes().all(|b| b.is_ascii_uppercase()) {
        bail!("Không xác định được quốc gia của IP Chrome");
    }
    Ok(
        json!({"ok":true,"ip":ip,"country_code":country,"country_name":value["country_name"],"checked_at":now(),"source":"Chrome"}),
    )
}

// Manual windows use the account's persistent profile and are not idle-cleaned.
// Caller holds chrome_control only during setup, never while waiting for login.
async fn show_browser_mode(app: &Shared) -> Result<()> {
    app.browsers.visibility(true).await?;
    let mut store = app.store.lock().await;
    let mut next = store.settings.clone();
    next["showChromeWindow"] = json!(true);
    store.save("settings.json", &next)?;
    store.settings = next;
    Ok(())
}

pub async fn manual_browser(app: Shared, aid: &str, action: &str) -> Result<Value> {
    let lock = app.account_lock(aid).await;
    let _guard = lock
        .try_lock_owned()
        .context("Tài khoản đang tạo video hoặc đăng nhập")?;
    let (account, settings) = {
        let store = app.store.lock().await;
        if store.account_busy(aid) {
            bail!("Tài khoản đang có tác vụ");
        }
        (store.account(aid)?, store.settings.clone())
    };
    if action == "close" {
        app.browsers.close(aid).await?;
        return Ok(json!({"ok":true,"closed":true}));
    }
    if action == "urban" && account["network_mode"] != "urban" {
        bail!("Hãy chọn chế độ Urban VPN cho tài khoản trước");
    }
    let was_running = app.browsers.status().await["browsers"]
        .as_array()
        .is_some_and(|rows| rows.iter().any(|r| r["account_id"] == aid));
    if action != "ip" {
        show_browser_mode(&app).await?;
    }
    let visible = action != "ip" || settings["showChromeWindow"] != false;
    let record = app
        .browsers
        .ensure(aid, text(&settings, "chromeBin", ""), visible)
        .await?;
    app.browsers.hold(aid).await?;
    if !was_running {
        let targets = cdp::targets(record.port).await?;
        let existing = targets
            .iter()
            .find(|t| t["type"] == "page" && is_muse_url(text(t, "url", "")));
        let (_, page) = app
            .browsers
            .page(
                &record,
                existing.and_then(|t| t["id"].as_str()),
                "https://muse.ai/",
            )
            .await?;
        apply_cookies(&page, &account).await?;
        page.send("Page.reload", json!({})).await?;
    }
    if action == "ip" {
        let mut errors = Vec::new();
        for url in ["https://api.country.is/", "https://ipapi.co/json/"] {
            let (target, page) = match app.browsers.tool_page(&record, url).await {
                Ok(page) => page,
                Err(error) => {
                    errors.push(error.to_string());
                    continue;
                }
            };
            let checked = tokio::time::timeout(Duration::from_secs(8), async {
                for _ in 0..28 {
                    let body = page.eval("document.querySelector('pre')?.textContent || (document.body ? document.body.innerText : '')").await?;
                    if let Some(body) = body.as_str() {
                        if let Ok(value) = serde_json::from_str::<Value>(body) { return chrome_ip_result(&value); }
                        if body.to_ascii_lowercase().contains("cloudflare") { bail!("Dịch vụ kiểm tra IP yêu cầu xác minh"); }
                    }
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }
                bail!("Dịch vụ kiểm tra IP chưa phản hồi")
            }).await.context("Kiểm tra IP Chrome quá thời gian chờ").and_then(|result| result);
            let _ = app.browsers.close_page(&record, &target).await;
            match checked {
                Ok(value) => return Ok(value),
                Err(error) => errors.push(error.to_string()),
            }
        }
        bail!("Không kiểm tra được IP Chrome: {}", errors.join("; "))
    }
    if action == "urban" {
        app.browsers.tool_page(&record, "https://chromewebstore.google.com/detail/urban-vpn-proxy/eppiocemhmnlbhjplcgkofciiegomcon").await?;
    }
    app.browsers.visibility(true).await?;
    Ok(json!({"ok":true,"visible":true,"account_id":aid}))
}

pub async fn login(app: Shared, p: Value) -> Result<Value> {
    let req_acc = text(&p, "accountId", "");
    let req_id = text(&p, "id", "");
    let requested = if !req_acc.is_empty() { req_acc } else { req_id };
    let account_id = if requested.is_empty() || p["forceNewProfile"] == true {
        id("acc_")
    } else {
        requested.to_string()
    };
    let lock = app.account_lock(&account_id).await;
    let _guard = lock
        .try_lock_owned()
        .context("Tài khoản đang có tác vụ hoặc đang đăng nhập")?;
    let login_cancel = app.browsers.begin_login(&account_id).await;
    let result = async {
        let (proxy_to_use, proxy_info) = {
            let st = app.store.lock().await;
            if let Some(p_override) = p.get("proxy").and_then(|v| v.as_str()) {
                let prx = p_override.trim();
                if !prx.is_empty() && prx != "direct" {
                    (Some(prx.to_string()), None)
                } else {
                    (None, None)
                }
            } else if !requested.is_empty() {
                if let Ok(acc) = st.account(requested) {
                    let prx = text(&acc, "proxy", "").to_string();
                    let pid = text(&acc, "proxy_id", "").to_string();
                    let plabel = text(&acc, "proxy_label", "").to_string();
                    if !prx.is_empty() && prx != "direct" {
                        (Some(prx), Some((pid, plabel)))
                    } else {
                        (None, None)
                    }
                } else {
                    (None, None)
                }
            } else if !st.proxies.is_empty() {
                let idx = st.accounts.len() % st.proxies.len();
                let p_obj = &st.proxies[idx];
                let raw = text(p_obj, "raw", "").to_string();
                let pid = text(p_obj, "id", "").to_string();
                let label = text(p_obj, "label", "").to_string();
                (
                    if raw.is_empty() || raw == "direct" {
                        None
                    } else {
                        Some(raw)
                    },
                    Some((pid, label)),
                )
            } else {
                (None, None)
            }
        };
        let chrome_guard = app.chrome_control.lock().await;
        show_browser_mode(&app).await?;
        let settings = app.store.lock().await.settings.clone();
        let record = app
            .browsers
            .ensure_with_proxy(
                &account_id,
                text(&settings, "chromeBin", ""),
                true,
                proxy_to_use.as_deref(),
            )
            .await?;
        app.browsers.pin(&account_id).await;
        if login_cancel.is_cancelled() || app.shutdown.is_cancelled() {
            bail!("Đã dừng đăng nhập");
        }
        let pages = cdp::targets(record.port).await?;
        let existing = pages
            .iter()
            .find(|t| t["type"] == "page" && is_muse_url(text(t, "url", "")))
            .map(|t| text(t, "id", "").to_string());
        let (target, c) = app
            .browsers
            .page(&record, existing.as_deref(), "https://muse.ai/")
            .await?;
        if !requested.is_empty() && p["forceNewProfile"] != true {
            let a = app.store.lock().await.account(requested)?;
            apply_cookies(&c, &a).await?;
            c.send("Page.reload", json!({})).await?;
        }
        app.browsers.visibility(true).await?;
        drop(chrome_guard);
        let timeout = p["timeoutSec"].as_u64().unwrap_or(240).clamp(10, 900);
        let end = tokio::time::Instant::now() + Duration::from_secs(timeout);
        while tokio::time::Instant::now() < end {
            if app.shutdown.is_cancelled() || login_cancel.is_cancelled() {
                bail!("Đã dừng đăng nhập");
            }
            // Google sign-in may replace the tab. Discover Muse pages only in
            // this exact owned browser, never in the user's normal browser.
            for page in cdp::targets(record.port)
                .await?
                .iter()
                .filter(|t| t["type"] == "page" && is_muse_url(text(t, "url", "")))
            {
                let page_id = text(page, "id", "");
                let page_c = if page_id == target {
                    None
                } else {
                    Some(app.browsers.page(&record, Some(page_id), "").await?.1)
                };
                let active = page_c.as_ref().unwrap_or(&c);
                let r = active
                    .send(
                        "Network.getCookies",
                        json!({"urls":["https://muse.ai","https://www.muse.ai"]}),
                    )
                    .await?;
                if r["cookies"].as_array().is_some_and(|cs| {
                    cs.iter().any(|x| {
                        x["name"] == "hatch_sess"
                            && x["value"].as_str().is_some_and(|v| !v.is_empty())
                    })
                }) {
                    if let Ok(s) = active.eval(SESSION).await {
                        if s["status"] == "assigned" {
                            if login_cancel.is_cancelled() || app.shutdown.is_cancelled() {
                                bail!("Đã dừng đăng nhập");
                            }
                            let email = text(&s, "email", text(&s["user"], "email", ""));
                            let (a, is_new) = app.store.lock().await.add_account(
                                text(&p, "name", ""),
                                r["cookies"].clone(),
                                email,
                                Some(&account_id),
                            )?;
                            let a_id = text(&a, "id", "");
                            let mut update_data = json!({
                                "cdp_port": record.port,
                                "verified_live": true,
                                "vm_state": s["vm_state"],
                                "last_keepalive": now()
                            });
                            if let Some(ref p_str) = proxy_to_use {
                                update_data["proxy"] = json!(p_str);
                                if let Some((ref pid, ref plabel)) = proxy_info {
                                    update_data["proxy_id"] = json!(pid);
                                    update_data["proxy_label"] = json!(plabel);
                                }
                            }
                            app.store.lock().await.update_account(a_id, update_data)?;
                            let public = app
                                .store
                                .lock()
                                .await
                                .list_accounts()
                                .into_iter()
                                .find(|a| a["id"] == a_id)
                                .unwrap();
                            return Ok(json!({
                                "ok": true,
                                "is_new": is_new,
                                "account": public,
                                "cookie_count": a["cookies"].as_array().map(Vec::len).unwrap_or(0),
                                "cdp_port": record.port,
                                "profile_id": account_id
                            }));
                        }
                    }
                }
            }
            tokio::select! {
                _ = login_cancel.cancelled() => bail!("Đã dừng đăng nhập"),
                _ = app.shutdown.cancelled() => bail!("Đã dừng đăng nhập"),
                _ = tokio::time::sleep(Duration::from_secs(2)) => {}
            }
        }
        bail!("Quá thời gian chờ đăng nhập Muse.ai")
    }
    .await;
    app.browsers.unpin(&account_id).await;
    app.browsers.end_login(&account_id).await;
    if result.is_err() && requested.is_empty() {
        let _ = app.browsers.delete_profile(&account_id).await;
    }
    if login_cancel.is_cancelled() && !requested.is_empty() {
        let _ = app.browsers.close(&account_id).await;
    }
    if let Ok(ref v) = result {
        if v["account"]["id"] != account_id {
            let _ = app.browsers.delete_profile(&account_id).await;
        }
    }
    result
}

async fn wait_for_muse_shell_for_quota(c: &Cdp) -> Result<()> {
    let end = tokio::time::Instant::now() + Duration::from_secs(25);
    let mut last = "loading".to_string();
    while tokio::time::Instant::now() < end {
        if let Ok(state) = c
            .eval(
                r#"(() => {
                    if (document.readyState === 'loading') return 'loading';
                    const bodyTxt = document.body ? (document.body.innerText || '') : '';
                    if (
                        !document.querySelector('textarea') &&
                        (document.querySelector('[data-testid="native-auth-access-pane"]') ||
                            bodyTxt.includes('Authentication required') ||
                            /log in to muse|sign in to muse|create an account|continue with google|use another account/i.test(bodyTxt))
                    ) {
                        return 'logged-out';
                    }
                    if (document.querySelector('button[aria-label*="Settings" i], button[aria-label*="Cài đặt" i], [data-testid*="settings" i], [aria-haspopup="menu"], textarea, [data-hatch-shell-hydration-state="hydrated"]')) {
                        return 'shell-ready';
                    }
                    return 'no-shell';
                })()"#,
            )
            .await
        {
            last = state.as_str().unwrap_or("loading").into();
            if last == "logged-out" {
                let s = c.eval(SESSION).await?;
                if s["status"] != "assigned" {
                    bail!("Cookie hết hạn hoặc Muse.ai chưa đăng nhập. Hãy đăng nhập lại.");
                }
            }
            if last == "shell-ready" {
                return Ok(());
            }
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    }
    bail!("Muse.ai chưa sẵn sàng để đọc hạn mức ({last}). Kiểm tra proxy/mạng rồi thử lại.")
}

pub async fn renew(
    app: Shared,
    account_id: &str,
    quota: bool,
    allow_launch: bool,
) -> Result<Value> {
    let lock = app.account_lock(account_id).await;
    let _guard = lock
        .try_lock_owned()
        .context("Tài khoản đang bận; thử lại khi tác vụ hoàn tất")?;
    if !allow_launch
        && !app
            .browsers
            .records()
            .await
            .iter()
            .any(|r| r.account_id == account_id)
    {
        return Ok(json!({"ok":true,"skipped":true}));
    }
    let account = app.store.lock().await.account(account_id)?;
    let acc_name = text(&account, "name", account_id).to_string();
    if quota {
        app.log(format!("Đang kiểm tra hạn mức cho {acc_name}..."), "info")
            .await;
    }
    let settings = app.store.lock().await.settings.clone();
    let proxy_str = text(&account, "proxy", "");
    let proxy_opt = if proxy_str.is_empty() || proxy_str == "direct" {
        None
    } else {
        Some(proxy_str)
    };
    let r = match app
        .browsers
        .ensure_with_proxy(
            account_id,
            text(&settings, "chromeBin", ""),
            settings["showChromeWindow"] != false,
            proxy_opt,
        )
        .await
    {
        Ok(rec) => rec,
        Err(e) => {
            let msg = e.to_string();
            let _ = app
                .store
                .lock()
                .await
                .update_account(account_id, json!({"last_error": &msg}));
            if quota {
                app.log(format!("Lỗi mở Chrome check hạn mức {acc_name}: {msg}"), "warn")
                    .await;
            }
            return Err(e);
        }
    };
    app.browsers.pin(account_id).await;
    let mut target = String::new();
    let result = async {
        let (t, c) = app
            .browsers
            .page(&r, None, "https://muse.ai/thread/new")
            .await?;
        target = t;
        let cookies_changed = apply_cookies_changed(&c, &account).await?;
        if cookies_changed {
            c.send("Page.reload", json!({})).await?;
        }
        if quota {
            wait_for_muse_shell_for_quota(&c).await?;
        } else {
            ready(&c).await?;
        }
        let session = c.eval(SESSION).await?;
        if session["status"] != "assigned" {
            bail!("Muse.ai chưa đăng nhập hoặc phiên hết hạn");
        }
        let updated = sync_cookies(&app, account_id, &c).await?;
        let quota_value = if quota {
            let q = c.eval(include_str!("../resources/scripts/quota.js")).await?;
            if q["ok"] == false || !text(&q, "error", "").is_empty() {
                let err = text(&q, "error", "Không đọc được hạn mức từ Muse.ai");
                bail!("{err}");
            }
            app.store
                .lock()
                .await
                .update_account(account_id, json!({"quota": q, "last_error": ""}))?;
            q
        } else {
            updated["quota"].clone()
        };
        Ok(json!({"ok":true,"status":"live","vm_state":session["vm_state"],"account":app.store.lock().await.list_accounts().into_iter().find(|a|a["id"]==account_id),"quota":quota_value,"cookie_count":updated["cookies"].as_array().map(Vec::len).unwrap_or(0)}))
    }
    .await;
    if let Err(ref e) = result {
        let msg = e.to_string();
        if quota {
            app.log(format!("Lỗi kiểm tra hạn mức {acc_name}: {msg}"), "warn")
                .await;
        }
        let auth = msg.contains("hết hạn") || msg.contains("chưa đăng nhập");
        let _ = app.store.lock().await.update_account(
            account_id,
            json!({"last_error":msg,"status":if auth{"die"}else{text(&account,"status","live")}}),
        );
    }
    if !target.is_empty() {
        let _ = app.browsers.close_page(&r, &target).await;
    }
    app.browsers.unpin(account_id).await;
    result
}

pub async fn start_background(app: Shared) {
    if let Err(e) = app.browsers.adopt_existing().await {
        app.log(format!("Kiểm tra Chrome cũ: {e}"), "warn").await;
    }
    let recovery = app
        .store
        .lock()
        .await
        .tasks
        .iter()
        .filter(|t| t["status"] == "recovering")
        .cloned()
        .collect::<Vec<_>>();
    for t in recovery {
        if t["controlled_child"] == true {
            continue;
        }
        if t["controlled_workflow"] == true {
            crate::controlled::launch(app.clone(), t).await;
            continue;
        }
        if t["creative_workflow"] == true {
            crate::creative_ai::launch(app.clone(), t).await;
        } else {
            launch_worker(app.clone(), t, true).await;
        }
    }
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(10));
        let mut last_keepalive = now();
        loop {
            tokio::select! {_=app.shutdown.cancelled()=>break,_=interval.tick()=>{
                let settings=app.store.lock().await.settings.clone();
                let pending_accounts = app.store.lock().await.tasks.iter().filter(|t| store::is_pending(t)).map(|t| text(t,"account_id","").to_string()).collect::<Vec<_>>();
                if let Err(e)=app.browsers.close_idle_except(settings["idleChromeSeconds"].as_u64().unwrap_or(60).max(30), &pending_accounts).await{app.log(format!("Dọn Chrome nhàn rỗi: {e}"),"warn").await;}
                let minutes=settings["keepaliveIntervalMinutes"].as_i64().unwrap_or(360).max(15);
                if settings["autoKeepalive"]==true&&now()-last_keepalive>=minutes*60{last_keepalive=now();for r in app.browsers.records().await{if let Err(e)=renew(app.clone(),&r.account_id,false,false).await{app.log(format!("Kiểm tra phiên: {e}"),"warn").await;}}}
                // Keep task history and thread URLs until explicitly cleared.
            }}
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exporting_an_existing_cast_file_is_bounded_and_never_a_video_retry() {
        let mut t = json!({"controlled_child":true,"controlled_key":"cast"});
        let url = "https://expired.metaaivm.com/media/raw/cast.webp";
        assert!(can_export_cast_artifact(&t, "image", url));
        assert!(!can_export_cast_artifact(&t, "video", url));
        assert!(!can_export_cast_artifact(
            &t,
            "image",
            "https://cdn.example/file.webp"
        ));
        t["artifact_export_requested"] = json!(true);
        assert!(!can_export_cast_artifact(&t, "image", url));
    }
    #[tokio::test]
    async fn chrome_artifact_stream_uses_owned_network_and_closes_without_cookies() {
        use futures_util::{SinkExt, StreamExt};
        use tokio_tungstenite::tungstenite::Message;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
            for method in [
                "Page.getFrameTree",
                "Network.loadNetworkResource",
                "IO.read",
                "IO.close",
            ] {
                let raw = ws.next().await.unwrap().unwrap();
                let v: Value = serde_json::from_str(raw.to_text().unwrap()).unwrap();
                assert_eq!(v["method"], method);
                let result = match method {
                    "Page.getFrameTree" => json!({"frameTree":{"frame":{"id":"owned"}}}),
                    "Network.loadNetworkResource" => {
                        assert_eq!(v["params"]["options"]["includeCredentials"], false);
                        json!({"resource":{"success":true,"stream":"stream","headers":{"Content-Type":"image/webp"}}})
                    }
                    "IO.read" => {
                        json!({"base64Encoded":true,"data":STANDARD.encode(b"artifact bytes"),"eof":true})
                    }
                    _ => json!({}),
                };
                ws.send(Message::Text(
                    json!({"id":v["id"],"result":result}).to_string().into(),
                ))
                .await
                .unwrap();
            }
        });
        let c = Cdp::connect(&format!("ws://127.0.0.1:{port}/page"))
            .await
            .unwrap();
        let (bytes, mime) = browser_media(&c, "https://cdn.example/image.webp")
            .await
            .unwrap();
        assert_eq!(bytes, b"artifact bytes");
        assert_eq!(mime, "image/webp");
        server.await.unwrap();
    }
    #[test]
    fn chrome_ip_requires_a_real_address_and_observed_country() {
        assert_eq!(
            chrome_ip_result(&json!({"ip":"203.0.113.7","country_code":"US"})).unwrap()
                ["country_code"],
            "US"
        );
        assert_eq!(
            chrome_ip_result(&json!({"ip":"2001:db8::1","country":"vn"})).unwrap()["country_code"],
            "VN"
        );
        for value in [
            json!({"error":true,"reason":"Rate limited"}),
            json!({"ip":"invalid","country_code":"US"}),
            json!({"ip":"203.0.113.7"}),
            json!({"ip":"203.0.113.7","country_code":"12"}),
        ] {
            assert!(chrome_ip_result(&value).is_err());
        }
    }
    #[tokio::test]
    #[ignore = "requires local Chrome and live IP geolocation connectivity"]
    async fn chrome_ip_live_uses_the_owned_urban_profile() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        {
            let mut store = app.store.lock().await;
            store.accounts = vec![
                json!({"id":"acc_live_fixture","network_mode":"urban","proxy":"http://127.0.0.1:9","cookies":[]}),
            ];
            store.save_accounts().unwrap();
            store.settings["showChromeWindow"] = json!(false);
        }
        let result = manual_browser(app.clone(), "acc_live_fixture", "ip").await;
        let record = app.browsers.records().await;
        let isolated = record
            .iter()
            .any(|r| r.urban && r.proxy.is_none() && r.manual_hold);
        let cleanup = app.stop().await;
        assert!(
            isolated,
            "Urban must bypass the deliberately unusable saved proxy"
        );
        cleanup.unwrap();
        let result = result.unwrap();
        assert_eq!(result["source"], "Chrome");
        assert_eq!(result["country_code"].as_str().unwrap().len(), 2);
    }
    #[test]
    fn reports_observed_muse_provider_failures() {
        assert!(upstream_video_error("Cảnh 1: báo 502 upstream unavailable. Cảnh 2: báo 503 service overloaded. Có 0 file mp4.").is_some());
        assert!(upstream_video_error("Đang tạo video, vui lòng chờ").is_none());
        assert!(upstream_video_error("Video hoàn tất").is_none());
    }
    #[test]
    fn detects_vietnamese_english_and_chinese_usage_limits_and_video_candidates() {
        let vi_msg = detect_muse_usage_limit(
            "Muse:\n\nBạn đã đạt đến giới hạn sử dụng. Hãy nâng cấp ngay hoặc mời bạn bè để nhận thêm token trong Muse. Mức sử dụng hàng tuần của bạn sẽ được đặt lại lúc 17:36 vào Th 6, 27 thg 11.",
        )
        .unwrap();
        assert!(vi_msg.contains("hết hạn mức"));
        assert!(vi_msg.contains("đặt lại lúc 17:36"));

        assert!(detect_muse_usage_limit("You have reached your weekly usage limit. Reset at 18:00.").is_some());
        assert!(detect_muse_usage_limit("Out of credits, please upgrade").is_some());
        assert!(detect_muse_usage_limit("达到使用上限").is_some());
        assert!(detect_muse_usage_limit("Đang dựng 3 cảnh video").is_none());

        let merged = merge_quota_with_limit_notice(
            &json!({"plan":"Pro","five_hour":{"used_percent":40.0,"used_text":"40%"}}),
            "Mức sử dụng hàng tuần của bạn sẽ được đặt lại lúc 17:36 vào Th 6, 27 thg 11.",
            &vi_msg,
        );
        assert_eq!(merged["plan"], "Pro");
        assert_eq!(merged["five_hour"]["used_percent"], 40.0);
        assert_eq!(merged["weekly"]["used_percent"], 100.0);
        assert_eq!(merged["weekly"]["limit_reached"], true);
        assert!(merged["weekly"]["reset_text"]
            .as_str()
            .unwrap_or("")
            .contains("17:36"));

        assert!(is_likely_video_candidate(&json!({
            "selected_src": "https://d426131e.metaaivm.com/media/raw/workspace/x/final_stitched_30s.mp4",
            "hasVideo": false
        })));
        assert!(is_likely_video_candidate(&json!({
            "selected_src": "blob:https://muse.ai/45cb24ce-e71d-48f9-a9f0-1f3bbdf1e474",
            "hasVideo": true
        })));
        assert!(!is_likely_video_candidate(&json!({
            "selected_src": "https://cdn.muse.ai/poster.jpg",
            "hasVideo": true
        })));
    }
    #[test]
    fn completion_requires_duration_not_size_or_poster() {
        for (target, actual, accepted) in [
            (30, 27.0, true),
            (30, 26.9, false),
            (30, 45.0, true),
            (40, 36.0, true),
            (40, 35.9, false),
            (40, 55.0, true),
        ] {
            assert_eq!(complete_video(&json!({"dur":actual}), target), accepted);
        }
        assert!(!complete_video(&json!({"dur":10,"byteLen":20_000_000}), 30));
        assert!(!complete_video(&json!({"dur":0,"src":"poster.jpg"}), 30));
        assert!(!complete_video(&json!({"dur":26.9}), 30));
        assert!(complete_video(&json!({"dur":27}), 30));
        assert!(complete_video(&json!({"dur":30}), 30));
        assert!(valid_finished_video(&json!({"dur":14.5})));
        assert!(valid_finished_video(&json!({"dur":3.0})));
        assert!(!valid_finished_video(&json!({"dur":0.0})));
    }

    #[test]
    fn recovery_urls_and_timeouts_are_bounded() {
        assert!(valid_thread_url(
            "https://muse.ai/thread/60111840-05d2-4b8b-8e5d-b8d7bb2c15fb"
        ));
        for url in [
            "https://muse.ai/thread/new",
            "https://evil.example/thread/60111840-05d2-4b8b-8e5d-b8d7bb2c15fb",
            "https://muse.ai@evil.example/thread/test",
            "file:///thread/test",
        ] {
            assert!(!valid_thread_url(url));
        }
        assert_eq!(
            monitoring_timeout(
                &json!({"videoTimeout":600}),
                &json!({"duration":"30s"}),
                "video"
            ),
            1050
        );
    }

    #[tokio::test]
    async fn recovery_is_idempotent_for_an_active_worker() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        let task = json!({"id":"task_active","status":"running","submission":"sent","thread_url":"https://muse.ai/thread/60111840-05d2-4b8b-8e5d-b8d7bb2c15fb"});
        app.store.lock().await.tasks.push(task.clone());
        app.cancellations
            .lock()
            .await
            .insert("task_active".into(), CancellationToken::new());
        assert_eq!(
            recover_task(app.clone(), "task_active", "").await.unwrap()["status"],
            "running"
        );
        launch_worker(app.clone(), task, true).await;
        assert_eq!(app.cancellations.lock().await.len(), 1);
        assert_eq!(app.permits.read().await.available_permits(), 2);
        app.store
            .lock()
            .await
            .update_task("task_active", json!({"status":"interrupted"}))
            .unwrap();
        assert!(recover_task(app.clone(), "task_active", "").await.is_err());
        assert_eq!(
            app.store.lock().await.task("task_active").unwrap()["status"],
            "interrupted"
        );
    }

    #[tokio::test]
    async fn downloaded_video_is_verified_before_publishing() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("video.partial");
        tokio::fs::write(&path, b"not a video").await.unwrap();
        assert!(validate_video_file(&path, 30).await.is_err());
        let output = tokio::process::Command::new("/opt/homebrew/bin/ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=black:s=16x16:r=1",
                "-t",
                "30",
                "-c:v",
                "libx264",
                "-f",
                "mp4",
            ])
            .arg(&path)
            .output()
            .await
            .unwrap();
        assert!(output.status.success());
        assert!(validate_video_file(&path, 30).await.is_ok());
        assert!(validate_video_file(&path, 60).await.is_ok());
        let tiny_path = tmp.path().join("tiny.mp4");
        let tiny_out = tokio::process::Command::new("/opt/homebrew/bin/ffmpeg")
            .args(["-v","error","-y","-f","lavfi","-i","color=c=black:s=16x16:r=1","-t","1","-c:v","libx264","-f","mp4"])
            .arg(&tiny_path)
            .output()
            .await
            .unwrap();
        assert!(tiny_out.status.success());
        assert!(validate_video_file(&tiny_path, 30).await.is_err());
    }

    #[tokio::test]
    async fn ensure_meta_ad_ready_mp4_normalizes_video_and_audio() {
        let tmp = tempfile::tempdir().unwrap();
        let ffmpeg = resolve_media_binary("ffmpeg");
        let ffprobe = resolve_media_binary("ffprobe");

        // 1. Video missing audio stream + odd pixel fmt / frame rate -> adds 48kHz stereo AAC + H.264 yuv420p
        let silent_path = tmp.path().join("silent_raw.mp4");
        let gen1 = tokio::process::Command::new(&ffmpeg)
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=black:s=128x224:r=24",
                "-t",
                "3.5",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv444p",
                "-f",
                "mp4",
            ])
            .arg(&silent_path)
            .output()
            .await
            .unwrap();
        assert!(gen1.status.success());

        let rep1 = ensure_meta_ad_ready_mp4(&silent_path, false).await.unwrap();
        assert!(rep1.video_reencoded);
        assert!(rep1.audio_added);

        let probe1 = tokio::process::Command::new(&ffprobe)
            .args(["-v", "error", "-show_entries", "stream=codec_type,codec_name,pix_fmt,sample_rate,channels", "-of", "json"])
            .arg(&silent_path)
            .output()
            .await
            .unwrap();
        let info1: Value = serde_json::from_slice(&probe1.stdout).unwrap();
        let streams1 = info1["streams"].as_array().unwrap();
        let v1 = streams1.iter().find(|s| s["codec_type"] == "video").unwrap();
        let a1 = streams1.iter().find(|s| s["codec_type"] == "audio").unwrap();
        assert_eq!(v1["codec_name"], "h264");
        assert_eq!(v1["pix_fmt"], "yuv420p");
        assert_eq!(a1["codec_name"], "aac");
        assert_eq!(a1["sample_rate"], "48000");
        assert_eq!(a1["channels"], 2);

        // 2. H.264 yuv420p + mono 22.05kHz audio -> preserves video via fast copy & upgrades audio to 48kHz stereo -14 LUFS
        let av_path = tmp.path().join("mono_audio.mp4");
        let gen2 = tokio::process::Command::new(&ffmpeg)
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=blue:s=128x224:r=30:d=3.5",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=440:sample_rate=22050:duration=3.5",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-ac",
                "1",
            ])
            .arg(&av_path)
            .output()
            .await
            .unwrap();
        assert!(gen2.status.success());

        let rep2 = ensure_meta_ad_ready_mp4(&av_path, false).await.unwrap();
        assert!(!rep2.video_reencoded);
        assert!(!rep2.audio_added);
        assert!(rep2.loudness_normalized);

        let probe2 = tokio::process::Command::new(&ffprobe)
            .args(["-v", "error", "-show_entries", "stream=codec_type,codec_name,pix_fmt,sample_rate,channels", "-of", "json"])
            .arg(&av_path)
            .output()
            .await
            .unwrap();
        let info2: Value = serde_json::from_slice(&probe2.stdout).unwrap();
        let streams2 = info2["streams"].as_array().unwrap();
        let a2 = streams2.iter().find(|s| s["codec_type"] == "audio").unwrap();
        assert_eq!(a2["codec_name"], "aac");
        assert_eq!(a2["sample_rate"], "48000");
        assert_eq!(a2["channels"], 2);
    }
    #[test]
    fn aliases_are_modes_and_prompt_preserves_specs() {
        assert_eq!(model_kind("gpt-4o"), "chat");
        assert_eq!(model_kind("sora"), "video");
        let p = normalize_payload(
            json!({"prompt":"test","duration":"30s","characterImage":{"b64":"YWJj"}}),
            "video",
        )
        .unwrap();
        assert_eq!(p["referenceImages"][0]["role"], "character");
        assert!(generation_prompt(&p, "video").contains("ffmpeg"));
        assert!(generation_prompt(&p, "video").contains("Do not trim or speed up"));
        assert!(generation_prompt(&p, "video").contains("STEP 1 (COHERENT STORYBOARD & SCRIPT)"));
        assert!(generation_prompt(&p, "video").contains("3-scene video narrative"));

        let p60 = normalize_payload(json!({"prompt":"test","duration":"60s"}), "video").unwrap();
        let pr60 = generation_prompt(&p60, "video");
        assert!(pr60.contains("STEP 1 (COHERENT STORYBOARD & SCRIPT)"));
        assert!(pr60.contains("6-scene video narrative"));
        assert!(pr60.contains("final_stitched_60s.mp4"));

        let p_res = normalize_payload(
            json!({"prompt":"test","resolution":"1080p","language":"vi"}),
            "video",
        )
        .unwrap();
        let pr_res = generation_prompt(&p_res, "video");
        assert!(pr_res.contains("resolution 1080p"));
        assert!(pr_res.contains("Tiếng Việt"));
        assert!(pr_res.contains("SINGLE-SPEAKER VOICE CONTINUITY"));
        assert!(pr_res.contains("ACTION SOUND EFFECTS (FOLEY / SFX)"));
        assert!(pr_res.contains("PRODUCT FIDELITY & EXACT 1:1 REPLICATION"));

        let p_en = normalize_payload(
            json!({"prompt":"test","resolution":"720p","language":"en"}),
            "video",
        )
        .unwrap();
        let pr_en = generation_prompt(&p_en, "video");
        assert!(pr_en.contains("resolution 720p"));
        assert!(pr_en.contains("English"));
    }

    #[test]
    fn reviewed_ai_prompt_is_sent_without_legacy_instructions() {
        for version in [1, 2, 3, 4] {
            let p = json!({"creativePlan":{"version":version,"prompt":"PROMPT ĐÃ DUYỆT"},"duration":"30s","prompt":"must not append","referenceImages":[{"role":"character"}]});
            assert_eq!(generation_prompt(&p, "video"), "PROMPT ĐÃ DUYỆT");
        }
        assert!(
            generation_prompt(&json!({"prompt":"custom","duration":"30s"}), "video")
                .contains("STEP 1")
        );
    }

    #[test]
    fn test_niche_detection_voiceover_and_pov() {
        // Test detect_product_niche
        assert_eq!(
            detect_product_niche("Đồ Chơi Xe Tập Đi 5in1 Có Âm Nhạc Xe Đẩy Tập Đi Xe Cho Bé"),
            "mom_baby_toys"
        );
        assert_eq!(
            detect_product_niche("✨tủ nhựa đựng quần áo✨40-70cm tủ lắp sẵn 3-5tầng cho bé"),
            "furniture_storage"
        );
        assert_eq!(
            detect_product_niche("Kệ Ngăn Kéo Nhựa Phân Chia Tủ Quần Áo DELI"),
            "furniture_storage"
        );
        assert_eq!(
            detect_product_niche("Bình sữa cổ rộng silicone cho bé sơ sinh"),
            "mom_baby_toys"
        );
        assert_eq!(
            detect_product_niche("Cây cảnh sen đá mini để bàn"),
            "gardening_plants"
        );
        assert_eq!(
            detect_product_niche("Kéo tỉa cành cây làm vườn cao cấp"),
            "gardening_plants"
        );
        assert_eq!(
            detect_product_niche("Bếp nướng điện E-Grill không khói"),
            "home_appliances"
        );
        assert_eq!(
            detect_product_niche("Máy tăm nước cầm tay Smart Gadgets"),
            "home_appliances"
        );
        assert_eq!(
            detect_product_niche("Serum dưỡng ẩm phục hồi da mụn B5"),
            "beauty_cosmetics"
        );
        assert_eq!(
            detect_product_niche("Loa bluetooth Boombox bass căng"),
            "tech_gadgets"
        );
        assert_eq!(detect_product_niche("Dây Đèn Led Hạt Gạo Đom Đóm, Dây Đồng Xanh Lá Cắm Điện Quấn Cây Thông Trang Trí Giáng Sinh"), "tech_gadgets");
        assert_eq!(
            detect_product_niche("Muối Tôm Như Ý Thượng Hạng đồ ăn vặt"),
            "food_beverage"
        );
        assert_eq!(
            detect_product_niche("Váy babydoll cổ yếm trẻ vai nữ"),
            "fashion_apparel"
        );
        assert_eq!(
            detect_product_niche("Khăn giấy rút bông sen vàng"),
            "general_lifestyle"
        );
        assert_eq!(
            detect_product_niche("Baga 50x56cm loại rẻ, đơn giản, giá chở hàng Lộc Phát dễ tháo lắp tất cả xe"),
            "vehicles_tools"
        );
        assert_eq!(
            detect_product_niche("Giá chở hàng gác ba ga xe máy dùng cho các loại xe dễ ràng tháo lắp đổ xăng tiện lợi"),
            "vehicles_tools"
        );
        assert_eq!(
            detect_product_niche("Bút thử điện áp cách điện ANENG B20, tuốc nơ vít đa năng"),
            "vehicles_tools"
        );
        assert_eq!(
            detect_product_niche("Gối Ngủ Công Thái Học Memory Foam, Giảm Đau Nhức Cổ Vai Gáy\nĐiểm nổi bật: Thiết kế nâng đỡ tại nhà"),
            "furniture_storage"
        );
        assert_eq!(
            detect_product_niche("sofa mây 1m, sofa mini, sofa decor\nĐiểm nổi bật: Thư giãn uống cà phê"),
            "furniture_storage"
        );

        // Test generation_prompt with silent review (voiceover: false) and POV focus
        let p_silent = normalize_payload(
            json!({
                "prompt": "Kéo tỉa cành cây nông cụ làm vườn sắc bén",
                "voiceover": false,
                "cameraFocus": "pov",
                "duration": "20s"
            }),
            "video",
        )
        .unwrap();
        let pr_silent = generation_prompt(&p_silent, "video");
        assert!(pr_silent.contains("STRICT NO-VOICEOVER MODE (SILENT REVIEW)"));
        assert!(pr_silent.contains("GARDENING & AGRICULTURE"));
        assert!(pr_silent.contains("PRODUCT-CENTRIC 85%"));
        assert!(pr_silent.contains("Sunny Organic Acoustic Folk"));
        assert!(pr_silent.contains("POV Hook"));

        // Test detect_contextual_bgm with seasonal & thematic keywords
        let bgm_tet = detect_contextual_bgm(
            "Áo dài cách tân hoa nhí du xuân đón Tết",
            "fashion_apparel",
            false,
        );
        assert!(bgm_tet.contains("Vietnamese Lunar New Year / Tet Festive"));
        assert!(bgm_tet.contains("đàn tranh & sáo trúc"));

        let bgm_christmas = detect_contextual_bgm(
            "Cây thông Noel trang trí giáng sinh",
            "general_lifestyle",
            true,
        );
        assert!(bgm_christmas.contains("Christmas"));

        let bgm_gym =
            detect_contextual_bgm("Bình nước thể thao tập gym", "general_lifestyle", false);
        assert!(bgm_gym.contains("High-Energy Workout Electronic"));

        // Test generation_prompt with NO UNBOX preset
        let p_no_unbox = normalize_payload(
            json!({
                "prompt": "Review chân thực dùng ngay trên tay, KHÔNG mở hộp, hook cuốn hút",
                "duration": "20s"
            }),
            "video",
        )
        .unwrap();
        let pr_no_unbox = generation_prompt(&p_no_unbox, "video");
        assert!(pr_no_unbox.contains("Direct In-Use Hook"));
        assert!(pr_no_unbox.contains("DO NOT include any box tearing"));

        // Test generation_prompt with voiceover: true and balanced camera
        let p_voiced = normalize_payload(
            json!({
                "prompt": "Bếp nướng điện E-Grill 1800W xoay tự động",
                "voiceover": true,
                "cameraFocus": "balanced",
                "niche": "home_appliances",
                "duration": "30s"
            }),
            "video",
        )
        .unwrap();
        let pr_voiced = generation_prompt(&p_voiced, "video");
        assert!(pr_voiced.contains("VOICE & DIALOGUE (SINGLE-SPEAKER VOICE CONTINUITY)"));
        assert!(pr_voiced.contains("HOME & KITCHEN APPLIANCES"));
        assert!(pr_voiced.contains("CAMERA FOCUS (BALANCED 50/50)"));
        assert!(pr_voiced.contains("Warm Household Upbeat Acoustic Melody"));

        // Test generation_prompt with 100% POV mode (strictly no character)
        let p_100_pov = normalize_payload(
            json!({
                "prompt": "Máy sấy tóc ion âm tốc độ cao",
                "povPercent": 100,
                "duration": "15s"
            }),
            "video",
        )
        .unwrap();
        let pr_100 = generation_prompt(&p_100_pov, "video");
        assert!(pr_100.contains("100% PRODUCT-ONLY POV, NO CHARACTER"));

        // Test gardening niche contextual wardrobe and setting for KOL Review
        let p_garden = normalize_payload(
            json!({
                "prompt": "Cây cối làm vườn tỉa cành trồng cây",
                "referenceImages": [{"role": "character", "b64": "a29s"}],
                "duration": "15s"
            }),
            "video",
        )
        .unwrap();
        let pr_garden = generation_prompt(&p_garden, "video");
        assert!(pr_garden.contains("GARDENING & AGRICULTURE"));
        assert!(pr_garden.contains("GARDENING & WORKWEAR"));
        assert!(pr_garden.contains("protective gardening gloves"));
        assert!(pr_garden.contains("sturdy outdoor boots/shoes"));
        assert!(pr_garden.contains("Solo High-Impact Hook"));
    }
    #[tokio::test]
    async fn resolve_payload_references_handles_data_uri_and_multiple_products() {
        let client = reqwest::Client::new();
        let mut p = json!({
            "prompt": "video test",
            "characterImage": "data:image/png;base64,aGVsbG8=",
            "productImages": [
                "data:image/jpeg;base64,d29ybGQ=",
                {"b64": "cHJvZF8y", "name": "p2.jpg", "mime": "image/jpeg"}
            ]
        });
        resolve_payload_references(&client, &mut p).await;
        let refs = p["referenceImages"].as_array().unwrap();
        assert_eq!(refs.len(), 3);
        assert_eq!(refs[0]["role"], "character");
        assert_eq!(refs[0]["b64"], "aGVsbG8=");
        assert_eq!(refs[1]["role"], "product");
        assert_eq!(refs[1]["b64"], "d29ybGQ=");
        assert_eq!(refs[2]["role"], "product");
        assert_eq!(refs[2]["b64"], "cHJvZF8y");

        let p_norm = normalize_payload(p, "video").unwrap();
        let prompt = generation_prompt(&p_norm, "video");
        assert!(prompt.contains("preserve the exact face, facial features, and hairstyle of the attached character reference image"));
        assert!(
            prompt.contains("dynamically dress the character in the realistic contextual wardrobe")
        );
        assert!(prompt.contains("preserve the exact 1:1 appearance, model, wire/nozzle details"));
    }
    #[tokio::test]
    async fn resolve_payload_references_handles_multi_kol() {
        let client = reqwest::Client::new();
        // Test 2 KOLs (Duo Review)
        let mut p2 = json!({
            "prompt": "Xe tập đi cho bé review",
            "characterImages": [
                "data:image/png;base64,a29sMQ==",
                "data:image/png;base64,a29sMg=="
            ],
            "productImage": "data:image/jpeg;base64,cHJvZA=="
        });
        resolve_payload_references(&client, &mut p2).await;
        let refs2 = p2["referenceImages"].as_array().unwrap();
        assert_eq!(refs2.len(), 3);
        assert_eq!(refs2[0]["role"], "character");
        assert_eq!(refs2[1]["role"], "character");
        assert_eq!(refs2[2]["role"], "product");

        let p2_norm = normalize_payload(p2, "video").unwrap();
        let prompt2 = generation_prompt(&p2_norm, "video");
        assert!(prompt2.contains("DUO KOL REVIEW"));
        assert!(prompt2.contains("DYNAMIC SCENE-BY-SCENE DUO STAGING & IDENTITY CONTINUITY"));
        assert!(prompt2.contains("Solo Dramatic Skeptic Hook"));
        assert!(prompt2.contains(
            "Only Character 1 is on screen during the hook; Character 2 has NOT appeared yet"
        ));
        assert!(prompt2.contains("1-SPEAKER-PER-CLIP DUO CONVERSATION"));
        assert!(prompt2.contains("MOM & BABY, TOYS & KIDS"));

        // Test 3 KOLs (Group Ensemble)
        let mut p3 = json!({
            "prompt": "Gia đình trải nghiệm đồ chơi",
            "characterImages": [
                "data:image/png;base64,a29sMQ==",
                "data:image/png;base64,a29sMg==",
                "data:image/png;base64,a29sMw=="
            ],
            "productImage": "data:image/jpeg;base64,cHJvZA=="
        });
        resolve_payload_references(&client, &mut p3).await;
        let refs3 = p3["referenceImages"].as_array().unwrap();
        assert_eq!(refs3.len(), 4);
        assert_eq!(refs3[0]["role"], "character");
        assert_eq!(refs3[1]["role"], "character");
        assert_eq!(refs3[2]["role"], "character");
        assert_eq!(refs3[3]["role"], "product");

        let p3_norm = normalize_payload(p3, "video").unwrap();
        let prompt3 = generation_prompt(&p3_norm, "video");
        assert!(prompt3.contains("MULTI-KOL ENSEMBLE (3 CHARACTERS)"));
        assert!(prompt3.contains("DYNAMIC SCENE-BY-SCENE GROUP ENSEMBLE STAGING (3 CHARACTERS)"));
        assert!(prompt3.contains("Solo Dramatic Hook"));
        assert!(prompt3.contains("Only Character 1 is on screen during the hook to maintain focal intensity and suspense; Characters 2 and 3 do NOT appear yet"));
        assert!(prompt3.contains("Character 2 Solo Demo"));
        assert!(prompt3.contains("Optional Unison CTA"));
        assert!(prompt3.contains("Character 3 joins in a dynamic wide group shot: either Character 3 speaks the final CTA ALONE"));
        assert!(prompt3.contains("1-SPEAKER-PER-CLIP GROUP ENSEMBLE + OPTIONAL UNISON CTA"));
    }
    #[tokio::test]
    async fn test_crowd_extras_and_multi_speaker_dialogue() {
        let p = json!({
            "prompt": "Review bàn ủi hơi nước",
            "crowdExtras": 10,
            "characterImages": [
                "data:image/png;base64,a29sMQ==",
                "data:image/png;base64,a29sMg=="
            ],
            "productImage": "data:image/jpeg;base64,cHJvZA=="
        });
        let client = reqwest::Client::new();
        let mut p_mut = p;
        resolve_payload_references(&client, &mut p_mut).await;
        let p_norm = normalize_payload(p_mut, "video").unwrap();
        let prompt = generation_prompt(&p_norm, "video");
        assert!(prompt.contains("BACKGROUND EXTRAS & AMBIENT CROWD (10 PEOPLE)"));
        assert!(prompt.contains("SCENE-BY-SCENE BACKGROUND CROWD PRESENCE (10 PEOPLE)"));
        assert!(prompt.contains("PRODUCT FIDELITY & EXACT 1:1 REPLICATION"));
        assert!(prompt.contains(
            "Water NEVER sprays magically from a disconnected, floating hose in mid-air!"
        ));
        assert!(prompt.contains("Plug-in devices must have visible power connection"));
        assert!(prompt.contains("2 primary KOL characters"));
        assert!(prompt.contains("All 10 extras remain strictly in the background as silent"));
        assert!(prompt.contains("1-SPEAKER-PER-CLIP DUO CONVERSATION"));
        assert!(prompt.contains("STRICTLY isolated per clip"));
    }
    #[tokio::test]
    async fn queue_serializes_accounts_and_cancellation_releases_permits() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        let a = acquire_slot(&app, "a").await.unwrap();
        let waiting = {
            let app = app.clone();
            tokio::spawn(async move { acquire_slot(&app, "a").await })
        };
        let b = tokio::time::timeout(Duration::from_millis(100), acquire_slot(&app, "b"))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(app.permits.read().await.available_permits(), 0);
        let third = {
            let app = app.clone();
            tokio::spawn(async move { acquire_slot(&app, "c").await })
        };
        tokio::task::yield_now().await;
        assert!(!waiting.is_finished());
        assert!(!third.is_finished());
        third.abort();
        let _ = third.await;
        drop(b);
        drop(a);
        let slot = tokio::time::timeout(Duration::from_secs(1), waiting)
            .await
            .unwrap()
            .unwrap()
            .unwrap();
        drop(slot);
        assert_eq!(app.permits.read().await.available_permits(), 2);

        // Cancelling a queued task without an active worker token still marks it cancelled.
        let t = {
            let mut st = app.store.lock().await;
            st.accounts.push(json!({"id":"a","status":"live","cookies":[{"name":"hatch_sess","value":"fixture"}]}));
            st.create_task("video", json!({"accountId":"a","prompt":"test","creativeWorkflow":"muse_direct"}))
                .unwrap()
        };
        let tid = t["id"].as_str().unwrap().to_string();
        cancel(&app, &tid).await.unwrap();
        let after = app.store.lock().await.task(&tid).unwrap();
        assert_eq!(after["status"], "cancelled");
    }
    #[tokio::test]
    async fn lost_send_reply_is_journaled_uncertain_without_resend() {
        use futures_util::{SinkExt, StreamExt};
        use tokio_tungstenite::tungstenite::Message;
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        app.store
            .lock()
            .await
            .add_account("test", json!({"hatch_sess":"fake"}), "", None)
            .unwrap();
        let task = app
            .store
            .lock()
            .await
            .create_task("chat", json!({"prompt":"one request"}))
            .unwrap();
        let tid = text(&task, "id", "");
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let clicks = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counter = clicks.clone();
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
            while let Some(Ok(Message::Text(s))) = ws.next().await {
                let v: Value = serde_json::from_str(&s).unwrap();
                let script = text(&v["params"], "expression", "");
                if script.contains("button.click()") {
                    counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    let _ = ws.close(None).await;
                    break;
                }
                ws.send(Message::Text(
                    json!({"id":v["id"],"result":{"result":{"value":true}}})
                        .to_string()
                        .into(),
                ))
                .await
                .unwrap();
            }
        });
        let c = Cdp::connect(&format!("ws://127.0.0.1:{port}/fake"))
            .await
            .unwrap();
        assert!(send_once(&app, tid, &c, "one request", false)
            .await
            .is_err());
        server.await.unwrap();
        assert_eq!(clicks.load(std::sync::atomic::Ordering::SeqCst), 1);
        assert_eq!(
            app.store.lock().await.task(tid).unwrap()["submission"],
            "uncertain"
        );
        let reopened = Store::open(tmp.path().into()).unwrap();
        assert_eq!(reopened.tasks[0]["status"], "recovering");
    }

    #[test]
    fn test_custom_setting_and_prompt_optimization() {
        let payload_custom = json!({
            "prompt": "KÍNH BẢO HỘ ĐI XE MÁY. Chạy xe test kính ngoài đường, va đập tròng kính sẽ không vỡ gây hại mắt.",
            "customSetting": "Phòng khách chung cư cao cấp đón ánh nắng ban mai",
            "duration": "30s"
        });
        let prompt_custom = generation_prompt(&payload_custom, "video");
        assert!(prompt_custom.contains("SETTING & ENVIRONMENT (CUSTOM USER DIRECTIVE): Setting MUST strictly be Phòng khách chung cư cao cấp đón ánh nắng ban mai"));
        assert!(!prompt_custom.contains("va đập tròng kính sẽ không vỡ gây hại mắt"));
        assert!(prompt_custom.contains("tròng kính chịu lực đàn hồi cao cấp chống nứt vỡ"));
        assert!(!prompt_custom.contains("chạy xe test kính ngoài đường"));
        assert!(
            prompt_custom.contains("trải nghiệm lái xe thực tế với góc nhìn quang học trong trẻo")
        );

        // If customSetting is empty, fallback to automatic niche setting
        let payload_auto = json!({
            "prompt": "Bình Xịt Tưới Cây Deli Tools phun sương thuốc trừ sâu",
            "duration": "30s"
        });
        let prompt_auto = generation_prompt(&payload_auto, "video");
        assert!(prompt_auto.contains("SETTING & ENVIRONMENT (GARDENING & AGRICULTURE)"));
        assert!(!prompt_auto.contains("CUSTOM USER DIRECTIVE"));
    }
}
