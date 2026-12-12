use anyhow::{anyhow, bail, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, OpenOptions},
    io::Write,
    os::unix::fs::{OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
};

pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}
fn unix_seconds() -> f64 {
    chrono::Utc::now().timestamp_millis() as f64 / 1000.
}
const SESSION_COOKIES: [&str; 4] = [
    "hatch_sess",
    "hatch_vml",
    "hatch_gw",
    "hatch_native_auth_device",
];

pub(crate) fn session_cookie_expiry(cookies: &[Value]) -> f64 {
    cookies
        .iter()
        .filter(|c| SESSION_COOKIES.contains(&text(c, "name", "")))
        .filter_map(|c| c["expires"].as_f64())
        .filter(|x| x.is_finite() && *x > 0.)
        .reduce(f64::min)
        .unwrap_or(0.)
}

fn session_cookie_value<'a>(cookies: &'a [Value], name: &str) -> &'a str {
    cookies
        .iter()
        .find(|c| c["name"] == name && !text(c, "value", "").is_empty())
        .map(|c| text(c, "value", ""))
        .unwrap_or("")
}

fn session_is_current(has_session: bool, expiry: f64, time: f64) -> bool {
    has_session && (expiry == 0. || expiry > time)
}

fn effective_account_status(account: &Value, has_session: bool, expiry: f64, time: f64) -> &str {
    let status = text(account, "status", "");
    if status == "disabled" {
        return status;
    }
    if !session_is_current(has_session, expiry, time) {
        return "die";
    }
    let saved_expiry = account["cookie_expires"].as_f64().unwrap_or(0.);
    // Older imports could store DIE solely because a temporary cookie had expired.
    if status == "die"
        && saved_expiry > 0.
        && saved_expiry <= time
        && text(account, "last_error", "").is_empty()
    {
        return "live";
    }
    status
}

pub fn id(prefix: &str) -> String {
    format!("{prefix}{}", uuid::Uuid::new_v4().simple())
}
pub fn text<'a>(value: &'a Value, key: &str, default: &'a str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or(default)
}
pub fn merge(target: &mut Value, patch: Value) {
    if let (Some(t), Some(p)) = (target.as_object_mut(), patch.as_object()) {
        for (k, v) in p {
            t.insert(k.clone(), v.clone());
        }
    }
}
pub fn is_pending(t: &Value) -> bool {
    matches!(text(t, "status", ""), "queued" | "running" | "recovering")
}
pub fn private_dir(path: &Path) -> Result<()> {
    fs::create_dir_all(path)?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    Ok(())
}
pub fn atomic_json(path: &Path, data: &Value) -> Result<()> {
    let parent = path.parent().context("Missing data directory")?;
    private_dir(parent)?;
    let tmp = parent.join(format!(".{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| -> Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp)?;
        serde_json::to_writer_pretty(&mut file, data)?;
        file.write_all(b"\n")?;
        file.sync_all()?;
        fs::rename(&tmp, path)?;
        fs::File::open(parent)?.sync_all()?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}
fn load(path: &Path, default: Value) -> Result<Value> {
    if !path.exists() {
        return Ok(default);
    }
    let data: Value = serde_json::from_slice(&fs::read(path)?).with_context(|| {
        format!(
            "Dữ liệu hỏng: {}. File được giữ nguyên; hãy khôi phục bản sao.",
            path.display()
        )
    })?;
    if data["format"] == "muse-os-encrypted-v1" {
        bail!("Không nhập được dữ liệu mã hóa của Windows. Hãy dùng thư mục Mac riêng và đăng nhập lại.");
    }
    Ok(data)
}

pub struct Store {
    pub root: PathBuf,
    pub settings: Value,
    pub accounts: Vec<Value>,
    pub tasks: Vec<Value>,
    pub rows: Value,
    pub proxies: Vec<Value>,
    pub kols: Value,
    pub active_kol_id: String,
}

fn compact_kol_ref(
    raw: &str,
    kol_map: &HashMap<String, String>,
    root: &Path,
) -> Result<Option<String>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with("/admin/kol-image/") {
        return Ok(None);
    }
    if let Some(id) = kol_map.get(trimmed) {
        return Ok(Some(format!("/admin/kol-image/{id}")));
    }
    if !trimmed.starts_with("data:image/") {
        return Ok(None);
    }
    let Some((header, b64)) = trimmed.split_once(',') else {
        return Ok(None);
    };
    let Ok(bytes) = STANDARD.decode(b64.trim()) else {
        return Ok(None);
    };
    let mime = header
        .trim_start_matches("data:")
        .split(';')
        .next()
        .unwrap_or("image/jpeg")
        .trim();
    let ext = match mime {
        "image/png" => "png",
        "image/webp" => "webp",
        _ => "jpg",
    };
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let hex: String = hasher
        .finalize()
        .iter()
        .take(8)
        .map(|b| format!("{b:02x}"))
        .collect();
    let key = format!("cache_{hex}");
    let dir = root.join("kol-cache");
    private_dir(&dir)?;
    let path = dir.join(format!("{key}.{ext}"));
    if !path.exists() {
        fs::write(&path, &bytes)?;
    }
    Ok(Some(format!("/admin/kol-image/{key}")))
}

pub fn compact_batch_rows(rows: &mut Value, kols: &Value, root: &Path) -> Result<bool> {
    let mut kol_map = HashMap::new();
    for k in kols.as_array().into_iter().flatten() {
        let kid = text(k, "id", "");
        let img = text(k, "image", "").trim();
        if !kid.is_empty() && img.starts_with("data:image/") {
            kol_map.insert(img.to_string(), kid.to_string());
        }
    }
    let mut changed = false;
    let Some(arr) = rows.as_array_mut() else {
        return Ok(false);
    };
    for row in arr {
        let Some(obj) = row.as_object_mut() else {
            continue;
        };
        for field in ["modelImage", "kolImage"] {
            if let Some(s) = obj.get(field).and_then(Value::as_str).map(str::to_string) {
                if let Some(compact) = compact_kol_ref(&s, &kol_map, root)? {
                    obj.insert(field.into(), json!(compact));
                    changed = true;
                }
            }
        }
        for list_field in ["kolImages", "characterImages"] {
            if let Some(items) = obj.get_mut(list_field).and_then(Value::as_array_mut) {
                for item in items {
                    if let Some(s) = item.as_str().map(str::to_string) {
                        if let Some(compact) = compact_kol_ref(&s, &kol_map, root)? {
                            *item = json!(compact);
                            changed = true;
                        }
                    }
                }
            }
        }
    }
    Ok(changed)
}

impl Store {
    pub fn open(root: PathBuf) -> Result<Self> {
        private_dir(&root)?;
        for dir in ["media", "chrome-profiles", "browser-records", "requests", "kol-cache"] {
            private_dir(&root.join(dir))?;
        }
        let mut settings = json!({"apiKey":id("sk-muse-"),"port":18638,"maxConcurrency":2,"genTimeout":240,"videoTimeout":600,"keepaliveIntervalMinutes":360,"autoKeepalive":false,"showChromeWindow":true,"defaultAspectRatio":"9:16","defaultDuration":"20s","defaultQuality":"4K","defaultMode":"video","geminiApiKey":"","geminiModel":"gemini-2.5-flash","shopeeAffiliateAppId":"","shopeeAffiliateSecret":"","idleChromeSeconds":60});
        merge(&mut settings, load(&root.join("settings.json"), json!({}))?);
        let accounts = load(&root.join("accounts.json"), json!([]))?
            .as_array()
            .context("accounts.json phải là mảng")?
            .clone();
        let mut tasks = load(&root.join("tasks.json"), json!([]))?
            .as_array()
            .context("tasks.json phải là mảng")?
            .clone();
        let mut rows = load(&root.join("batch-rows.json"), json!([]))?;
        if !rows.is_array() {
            bail!("batch-rows.json phải là mảng");
        }
        let proxies = load(&root.join("proxies.json"), json!([]))?
            .as_array()
            .unwrap_or(&vec![])
            .clone();
        let kol_data = load(
            &root.join("kol-library.json"),
            json!({"kols":[],"active_id":""}),
        )?;
        let kols = kol_data.get("kols").cloned().unwrap_or(json!([]));
        let active_kol_id = text(&kol_data, "active_id", "").to_string();
        let rows_compacted = compact_batch_rows(&mut rows, &kols, &root)?;
        for t in &mut tasks {
            if is_pending(t) {
                if t["controlled_workflow"] == true
                    || t["controlled_child"] == true
                    || t["creative_workflow"] == true
                    || t["submission"] == "sent"
                    || t["submission"] == "uncertain"
                {
                    merge(
                        t,
                        json!({"status":"recovering","progress_text":"Đang kiểm tra lại thread sau khi app khởi động"}),
                    );
                } else {
                    merge(
                        t,
                        json!({"status":"interrupted","error":"App đã thoát trước khi xác nhận gửi. Chọn chạy lại thủ công.","progress_text":"Gián đoạn","finished_at":now()}),
                    );
                }
            }
        }
        let s = Self {
            root,
            settings,
            accounts,
            tasks,
            rows,
            proxies,
            kols,
            active_kol_id,
        };
        s.save("settings.json", &s.settings)?;
        s.save_accounts()?;
        s.save_tasks()?;
        s.save_proxies()?;
        if rows_compacted {
            s.save("batch-rows.json", &s.rows)?;
        }
        let _ = s.prune_stale_artifacts();
        Ok(s)
    }

    pub fn prune_stale_artifacts(&self) -> usize {
        let cur = now();
        self.prune_stale_artifacts_at(cur.saturating_sub(86_400), cur.saturating_sub(21_600))
    }

    pub(crate) fn prune_stale_artifacts_at(
        &self,
        cutoff_requests: i64,
        cutoff_temp: i64,
    ) -> usize {
        use std::collections::{HashMap, HashSet};

        let mut protected: HashSet<String> = HashSet::new();
        let mut active_draft_tasks: HashSet<String> = HashSet::new();
        let mut task_timestamps: HashMap<String, i64> = HashMap::new();

        if let Some(arr) = self.rows.as_array() {
            for r in arr {
                let tid = text(r, "taskId", "");
                if !tid.is_empty() {
                    protected.insert(tid.to_string());
                }
            }
        }
        for t in &self.tasks {
            let tid = text(t, "id", "");
            if tid.is_empty() {
                continue;
            }
            let status = text(t, "status", "");
            if is_pending(t) || status == "needs_review" || status == "recovering" {
                protected.insert(tid.to_string());
                active_draft_tasks.insert(tid.to_string());
            }
            let ts = t["finished_at"]
                .as_i64()
                .filter(|&n| n > 0)
                .or_else(|| t["created_at"].as_i64())
                .unwrap_or(0);
            task_timestamps.insert(tid.to_string(), ts);
        }

        let file_mtime = |path: &std::path::Path| -> i64 {
            fs::symlink_metadata(path)
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0)
        };

        let mut removed = 0usize;

        // 1. Prune orphan/expired request payloads (heavy base64 inputs no longer linked to rows/active tasks)
        let req_dir = self.root.join("requests");
        if let Ok(entries) = fs::read_dir(&req_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                let Ok(meta) = fs::symlink_metadata(&path) else { continue };
                if meta.file_type().is_symlink() || !meta.is_file() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                let Some(stem) = name.strip_suffix(".json") else { continue };
                if protected.contains(stem) {
                    continue;
                }
                let is_orphan = !task_timestamps.contains_key(stem);
                let ts = task_timestamps
                    .get(stem)
                    .copied()
                    .filter(|&n| n > 0)
                    .unwrap_or_else(|| file_mtime(&path));
                if (is_orphan || ts <= cutoff_requests) && fs::remove_file(&path).is_ok() {
                    removed += 1;
                }
            }
        }

        // 2. Prune finished/orphan controlled workflow intermediate clip folders
        let wf_dir = self.root.join("workflows");
        if let Ok(meta) = fs::symlink_metadata(&wf_dir) {
            if !meta.file_type().is_symlink() && meta.is_dir() {
                if let Ok(entries) = fs::read_dir(&wf_dir) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        let Ok(emeta) = fs::symlink_metadata(&path) else { continue };
                        if emeta.file_type().is_symlink() || !emeta.is_dir() {
                            continue;
                        }
                        let tid = entry.file_name().to_string_lossy().to_string();
                        if active_draft_tasks.contains(&tid) {
                            continue;
                        }
                        let is_orphan = !task_timestamps.contains_key(&tid);
                        let ts = task_timestamps
                            .get(&tid)
                            .copied()
                            .filter(|&n| n > 0)
                            .unwrap_or_else(|| file_mtime(&path));
                        if (is_orphan || ts <= cutoff_requests) && fs::remove_dir_all(&path).is_ok() {
                            removed += 1;
                        }
                    }
                }
            }
        }

        // 3. Prune stale hidden temp/partial artifacts in media/
        let media_dir = self.root.join("media");
        if let Ok(entries) = fs::read_dir(&media_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                let Ok(meta) = fs::symlink_metadata(&path) else { continue };
                if meta.file_type().is_symlink() || !meta.is_file() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.starts_with('.') {
                    continue;
                }
                if let Some(tid) = name
                    .strip_prefix(".draft_")
                    .and_then(|s| s.strip_suffix(".mp4"))
                {
                    if active_draft_tasks.contains(tid) {
                        continue;
                    }
                }
                if file_mtime(&path) <= cutoff_temp && fs::remove_file(&path).is_ok() {
                    removed += 1;
                }
            }
        }

        removed
    }
    pub fn resolve_kol_image_uri(&self, uri: &str) -> Option<(String, Vec<u8>)> {
        let idx = uri.find("/admin/kol-image/")?;
        let key = uri[idx + "/admin/kol-image/".len()..]
            .split('?')
            .next()
            .unwrap_or("")
            .trim();
        if key.is_empty()
            || key.contains('/')
            || key.contains('\\')
            || key.contains("..")
        {
            return None;
        }
        if key.starts_with("cache_") {
            for ext in ["jpg", "png", "webp", "jpeg"] {
                let p = self.root.join("kol-cache").join(format!("{key}.{ext}"));
                if p.exists() {
                    if let Ok(bytes) = fs::read(&p) {
                        let mime = match ext {
                            "png" => "image/png",
                            "webp" => "image/webp",
                            _ => "image/jpeg",
                        };
                        return Some((mime.into(), bytes));
                    }
                }
            }
            return None;
        }
        let img = self
            .kols
            .as_array()?
            .iter()
            .find(|k| text(k, "id", "") == key)
            .map(|k| text(k, "image", ""))?;
        let (header, b64) = img.split_once(',')?;
        let mime = header
            .trim_start_matches("data:")
            .split(';')
            .next()
            .unwrap_or("image/jpeg")
            .trim();
        let bytes = STANDARD.decode(b64.trim()).ok()?;
        Some((mime.into(), bytes))
    }
    pub fn resolve_kol_data_uri(&self, uri: &str) -> Option<String> {
        let (mime, bytes) = self.resolve_kol_image_uri(uri)?;
        Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
    }
    pub fn resolve_kol_name(&self, uri: &str) -> Option<String> {
        let idx = uri.find("/admin/kol-image/")?;
        let key = uri[idx + "/admin/kol-image/".len()..]
            .split('?')
            .next()
            .unwrap_or("")
            .trim();
        let name = self
            .kols
            .as_array()?
            .iter()
            .find(|k| text(k, "id", "") == key)
            .map(|k| text(k, "name", "").trim().to_string())?;
        (!name.is_empty()).then_some(name)
    }
    pub fn save(&self, name: &str, v: &Value) -> Result<()> {
        atomic_json(&self.root.join(name), v)
    }
    pub fn save_accounts(&self) -> Result<()> {
        self.save("accounts.json", &json!(self.accounts))
    }
    pub fn save_proxies(&self) -> Result<()> {
        self.save("proxies.json", &json!(self.proxies))
    }
    pub fn list_proxies(&self) -> Vec<Value> {
        self.proxies.clone()
    }
    pub fn set_proxies(&mut self, list: Vec<Value>, auto_assign: bool) -> Result<usize> {
        self.proxies = list;
        self.save_proxies()?;
        if auto_assign && !self.proxies.is_empty() {
            let n = self.proxies.len();
            for (i, acc) in self.accounts.iter_mut().enumerate() {
                let prx = &self.proxies[i % n];
                acc["proxy"] = json!(prx["raw"]);
                acc["proxy_id"] = json!(prx["id"]);
                acc["proxy_label"] = json!(prx["label"]);
            }
            self.save_accounts()?;
        }
        Ok(self.proxies.len())
    }
    pub fn set_account_proxy(&mut self, account_id: &str, proxy_id_or_raw: &str) -> Result<Value> {
        let (proxy_raw, proxy_id, proxy_label) =
            if proxy_id_or_raw == "direct" || proxy_id_or_raw.is_empty() {
                (json!("direct"), json!("direct"), json!("Trực tiếp"))
            } else if let Some(p) = self.proxies.iter().find(|p| p["id"] == proxy_id_or_raw) {
                (json!(p["raw"]), json!(p["id"]), json!(p["label"]))
            } else {
                (
                    json!(proxy_id_or_raw),
                    json!("custom"),
                    json!(proxy_id_or_raw),
                )
            };
        self.update_account(
            account_id,
            json!({
                "proxy": proxy_raw,
                "proxy_id": proxy_id,
                "proxy_label": proxy_label
            }),
        )
    }
    pub fn delete_proxy(&mut self, proxy_id: &str) -> Result<()> {
        self.proxies
            .retain(|p| p["id"] != proxy_id && p["raw"] != proxy_id);
        for a in self.accounts.iter_mut() {
            if a["proxy_id"] == proxy_id || a["proxy"] == proxy_id {
                a["proxy"] = json!("direct");
                a["proxy_id"] = json!("direct");
                a["proxy_label"] = json!("Trực tiếp");
            }
        }
        self.save_proxies()?;
        let _ = self.save_accounts();
        Ok(())
    }
    pub fn clear_proxies(&mut self) -> Result<()> {
        self.proxies.clear();
        for a in self.accounts.iter_mut() {
            a["proxy"] = json!("direct");
            a["proxy_id"] = json!("direct");
            a["proxy_label"] = json!("Trực tiếp");
        }
        self.save_proxies()?;
        let _ = self.save_accounts();
        Ok(())
    }
    pub fn update_proxy_status(&mut self, proxy_id: &str, info: Value) -> Result<()> {
        if let Some(p) = self
            .proxies
            .iter_mut()
            .find(|p| p["id"] == proxy_id || p["raw"] == proxy_id)
        {
            merge(p, info);
            let _ = self.save_proxies();
        }
        Ok(())
    }
    pub fn save_tasks(&self) -> Result<()> {
        self.save("tasks.json", &json!(self.tasks))
    }
    pub fn account(&self, account_id: &str) -> Result<Value> {
        self.accounts
            .iter()
            .find(|a| a["id"] == account_id)
            .cloned()
            .context("Không tìm thấy tài khoản")
    }
    pub fn account_busy(&self, account_id: &str) -> bool {
        self.tasks
            .iter()
            .any(|t| t["account_id"] == account_id && is_pending(t))
    }
    pub fn update_account(&mut self, account_id: &str, patch: Value) -> Result<Value> {
        let a = self
            .accounts
            .iter_mut()
            .find(|a| a["id"] == account_id)
            .context("Không tìm thấy tài khoản")?;
        merge(a, patch);
        let a = a.clone();
        self.save_accounts()?;
        Ok(a)
    }
    pub fn add_account(
        &mut self,
        name: &str,
        raw: Value,
        email: &str,
        reuse_id: Option<&str>,
    ) -> Result<(Value, bool)> {
        let cookies = parse_cookies(raw)?;
        if cookies.is_empty() {
            bail!("Chưa có cookie Muse.ai");
        }
        let sess = session_cookie_value(&cookies, "hatch_sess");
        let fp = format!(
            "{:x}",
            Sha256::digest(if sess.is_empty() {
                serde_json::to_vec(&cookies)?
            } else {
                format!("hatch_sess={sess}").into_bytes()
            })
        );
        let existing = self
            .accounts
            .iter()
            .find(|a| reuse_id.is_some_and(|id| a["id"] == id) || a["fingerprint"] == fp)
            .map(|a| text(a, "id", "").to_string());
        let account_id = existing.clone().unwrap_or_else(|| {
            reuse_id
                .filter(|s| crate::browser::valid_id(s))
                .map(str::to_string)
                .unwrap_or_else(|| id("acc_"))
        });
        if existing.is_some() && self.account_busy(&account_id) {
            bail!("Tài khoản đang có tác vụ. Hãy dừng tác vụ trước khi thay cookie.");
        }
        let exp = session_cookie_expiry(&cookies);
        let live = session_is_current(!sess.is_empty(), exp, unix_seconds());
        let mut a = if existing.is_some() {
            self.account(&account_id)?
        } else {
            let (proxy_raw, proxy_id, proxy_label) = if !self.proxies.is_empty() {
                let p = &self.proxies[self.accounts.len() % self.proxies.len()];
                (json!(p["raw"]), json!(p["id"]), json!(p["label"]))
            } else {
                (json!("direct"), json!("direct"), json!("Trực tiếp"))
            };
            json!({
                "id": account_id,
                "name": format!("Ních Muse #{}", self.accounts.len() + 1),
                "email": "",
                "cdp_port": 0,
                "created_at": now(),
                "last_used": 0,
                "last_keepalive": 0,
                "use_count": 0,
                "fail_count": 0,
                "verified_live": false,
                "vm_state": "",
                "quota": {},
                "proxy": proxy_raw,
                "proxy_id": proxy_id,
                "proxy_label": proxy_label
            })
        };
        if !name.trim().is_empty() {
            a["name"] = json!(name.trim());
        }
        if !email.is_empty() {
            a["email"] = json!(email);
        }
        merge(
            &mut a,
            json!({"cookies":cookies,"fingerprint":fp,"cookie_expires":exp,"status":if live {"live"}else{"die"},"last_error":""}),
        );
        if existing.is_some() {
            self.update_account(&account_id, a.clone())?;
        } else {
            self.accounts.push(a.clone());
            self.save_accounts()?;
        }
        Ok((a, existing.is_none()))
    }
    pub fn list_accounts(&self) -> Vec<Value> {
        let time = unix_seconds();
        self.accounts
            .iter()
            .map(|a| {
                let mut out = a.clone();
                let fields = out.as_object_mut().unwrap();
                fields.remove("cookies");
                fields.remove("fingerprint");
                let cookies = a["cookies"].as_array().map(Vec::as_slice).unwrap_or(&[]);
                let missing: Vec<_> = SESSION_COOKIES
                    .into_iter()
                    .filter(|name| session_cookie_value(cookies, name).is_empty())
                    .collect();
                let has_session = !missing.contains(&"hatch_sess");
                let expiry = session_cookie_expiry(cookies);
                let hours = (expiry - time) / 3600.;
                let rounded_hours = (hours * 10.).round() / 10.;
                let expires_in_hours = (expiry > 0.).then_some(if hours > 0. {
                    rounded_hours.max(0.1)
                } else {
                    rounded_hours
                });
                merge(
                    &mut out,
                    json!({
                        "cookie_count": cookies.len(),
                        "has_session": has_session,
                        "missing_essential": missing,
                        "cookie_expires": expiry,
                        "expires_in_hours": expires_in_hours,
                        "status": effective_account_status(a, has_session, expiry, time),
                        "busy": self.account_busy(text(a, "id", "")),
                    }),
                );
                out
            })
            .collect()
    }
    pub fn pick_account(&self, requested: &str) -> Result<Value> {
        let listed = self.list_accounts();
        if !requested.is_empty() {
            let a = listed
                .iter()
                .find(|a| a["id"] == requested)
                .context("Tài khoản không tồn tại")?;
            if a["status"] != "live" {
                bail!("Tài khoản bị tắt hoặc hết phiên. Hãy đăng nhập/kiểm tra lại.");
            }
            return self.account(requested);
        }
        listed
            .into_iter()
            .filter(|a| a["status"] == "live")
            .min_by_key(|a| {
                (
                    self.tasks
                        .iter()
                        .filter(|t| t["account_id"] == a["id"] && is_pending(t))
                        .count(),
                    a["last_used"].as_i64().unwrap_or(0),
                )
            })
            .and_then(|a| self.account(text(&a, "id", "")).ok())
            .context("Chưa có tài khoản Muse.ai đang LIVE. Hãy thêm hoặc đăng nhập tài khoản.")
    }
    pub fn delete_account(&mut self, account_id: &str) -> Result<()> {
        if self.account_busy(account_id) {
            bail!("Tài khoản đang có tác vụ. Hãy dừng tác vụ trước khi xóa.");
        }
        self.account(account_id)?;
        self.accounts.retain(|a| a["id"] != account_id);
        self.save_accounts()
    }
    pub fn create_task(&mut self, kind: &str, payload: Value) -> Result<Value> {
        let account = self.pick_account(text(&payload, "accountId", ""))?;
        let task_id = id("task_");
        // Reference images can be large. Persist a request only once instead of
        // rewriting base64 images on every progress update.
        let payload_file = format!("{task_id}.json");
        atomic_json(&self.root.join("requests").join(&payload_file), &payload)?;
        let mut t = json!({"id":task_id,"type":kind,"model":text(&payload,"model","muse-spark"),"prompt":text(&payload,"prompt",""),"account_id":account["id"],"row_id":payload["rowId"],"status":"queued","stage":"queued","submission":"not_sent","progress":0,"progress_text":"Đang chờ lượt","created_at":now(),"finished_at":0,"duration_ms":0,"result":null,"error":"","payload_file":payload_file,"thread_url":"","target_id":""});
        if payload["controlledChild"] == true {
            t["controlled_child"] = json!(true);
            t["internal_parent"] = payload["controlledParent"].clone();
            t["controlled_key"] = payload["controlledKey"].clone();
        }
        if payload["creativeWorkflow"] == "muse_direct"
            || payload["creativeWorkflow"] == "muse_controlled"
        {
            t["prepared_brief"] = payload["creativeBrief"].clone();
            t["creativeWorkflow"] = payload["creativeWorkflow"].clone();
            if payload["creativeWorkflow"] == "muse_controlled" {
                t["controlled_workflow"] = json!(true);
                t["children"] = json!({});
                t["quality"] = json!({"status":"pending","source":"automatic"});
            }
        }
        t["metrics"] = json!({"brief_version":payload["creativeBrief"]["version"],"prompt_chars":text(&payload,"prompt","").chars().count(),"reference_count":payload["referenceImages"].as_array().map_or(0,Vec::len),"creative_version":payload["creativePlan"]["version"]});
        self.tasks.push(t.clone());
        self.save_tasks()?;
        Ok(t)
    }
    pub fn update_task(&mut self, task_id: &str, patch: Value) -> Result<Value> {
        let t = self
            .tasks
            .iter_mut()
            .find(|t| t["id"] == task_id)
            .context("Task not found")?;
        merge(t, patch);
        let t = t.clone();
        self.save_tasks()?;
        Ok(t)
    }
    // Older versions removed terminal tasks after 15 seconds. Restore only a
    // request still linked to a saved product row and an explicit Muse thread.
    pub fn restore_video_task(&mut self, task_id: &str, thread_url: &str) -> Result<Value> {
        if !task_id
            .strip_prefix("task_")
            .is_some_and(|id| id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit()))
            || !crate::engine::valid_thread_url(thread_url)
        {
            bail!("Cần ID tác vụ và URL thread Muse hợp lệ để khôi phục lịch sử cũ");
        }
        let row = self
            .rows
            .as_array()
            .into_iter()
            .flatten()
            .find(|r| r["taskId"] == task_id)
            .context("Không có sản phẩm liên kết với tác vụ cũ")?
            .clone();
        let filename = format!("{task_id}.json");
        let payload = load(&self.root.join("requests").join(&filename), Value::Null)?;
        if payload.is_null() || text(&payload, "accountId", "") != text(&row, "accountId", "") {
            bail!("Request cũ không tồn tại hoặc không khớp tài khoản sản phẩm");
        }
        let account = self.account(text(&row, "accountId", ""))?;
        let task = json!({"id":task_id,"type":"video","model":"muse-video","prompt":payload["prompt"],"account_id":account["id"],"row_id":row["id"],"status":"interrupted","stage":"interrupted","submission":"sent","progress":0,"created_at":now(),"finished_at":now(),"result":null,"error":"","payload_file":filename,"thread_url":thread_url,"target_id":"","baseline":[],"base_count":0});
        self.tasks.push(task.clone());
        self.save_tasks()?;
        Ok(task)
    }
    pub fn task(&self, task_id: &str) -> Result<Value> {
        self.tasks
            .iter()
            .find(|t| t["id"] == task_id)
            .cloned()
            .context("Task not found")
    }
    pub fn task_payload(&self, task: &Value) -> Result<Value> {
        if let Some(p) = task.get("payload") {
            return Ok(p.clone());
        }
        let name = text(task, "payload_file", "");
        if name.is_empty() || !name.ends_with(".json") || name.contains(['/', '\\']) {
            bail!("Missing task request");
        }
        load(&self.root.join("requests").join(name), Value::Null)
    }
    pub fn public_task(t: &Value) -> Value {
        let mut t = t.clone();
        t.as_object_mut().unwrap().remove("payload");
        t.as_object_mut().unwrap().remove("payload_file");
        t
    }
    pub fn stats(&self) -> Value {
        let listed = self.list_accounts();
        let live = listed.iter().filter(|a| a["status"] == "live").count();
        let die = listed.iter().filter(|a| a["status"] == "die").count();
        let media = fs::read_dir(self.root.join("media"))
            .map(|d| {
                d.flatten()
                    .filter(|f| {
                        !f.file_name().to_string_lossy().starts_with('.')
                            && f.file_type().is_ok_and(|t| t.is_file())
                    })
                    .count()
            })
            .unwrap_or(0);
        json!({"accounts":{"total":listed.len(),"active":live,"live":live,"invalid":die,"die":die,"disabled":listed.iter().filter(|a|a["status"]=="disabled").count()},"tasks":{"total":self.tasks.iter().filter(|t|t["controlled_child"]!=true).count(),"succeeded":self.tasks.iter().filter(|t|t["controlled_child"]!=true&&t["status"]=="succeeded").count(),"failed":self.tasks.iter().filter(|t|t["controlled_child"]!=true&&matches!(text(t,"status",""),"failed"|"interrupted")).count(),"running":self.tasks.iter().filter(|t|t["controlled_child"]!=true&&is_pending(t)).count()},"media_count":media})
    }
    pub fn media_path(&self, name: &str) -> Result<PathBuf> {
        if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\', '\0']) {
            bail!("Invalid media filename");
        }
        let root = self.root.join("media").canonicalize()?;
        let p = root.join(name);
        if p.exists() {
            let c = p.canonicalize()?;
            if c.parent() != Some(root.as_path()) || !c.is_file() {
                bail!("Media path escapes directory");
            }
            return Ok(c);
        }
        Ok(p)
    }
}

pub fn parse_cookies(raw: Value) -> Result<Vec<Value>> {
    let input = if let Some(s) = raw.as_str() {
        if s.trim().starts_with(['[', '{']) {
            serde_json::from_str(s).context("Cookie JSON không hợp lệ")?
        } else {
            Value::Array(
                s.trim()
                    .trim_start_matches("Cookie:")
                    .split(';')
                    .filter_map(|part| part.trim().split_once('='))
                    .map(|(n, v)| json!({"name":n.trim(),"value":v.trim()}))
                    .collect(),
            )
        }
    } else {
        raw
    };
    let items = if let Some(a) = input.as_array() {
        a.clone()
    } else if input.get("name").is_some() {
        vec![input]
    } else if let Some(o) = input.as_object() {
        o.iter().map(|(k, v)| json!({"name":k,"value":v})).collect()
    } else {
        bail!("Định dạng cookie không được hỗ trợ")
    };
    items
        .into_iter()
        .map(|mut c| {
            let name = text(&c, "name", "").to_string();
            if name.is_empty() || name.contains(['\r', '\n', ';']) {
                bail!("Tên cookie không hợp lệ");
            }
            if !c["value"].is_string() {
                c["value"] = json!(c["value"].to_string());
            }
            let host_only = name.starts_with("hatch_native_auth_")
                || name.starts_with("__Host-")
                || name == "theme";
            let domain = if host_only {
                "muse.ai"
            } else {
                text(&c, "domain", ".muse.ai")
            }
            .to_string();
            if domain.trim_start_matches('.') != "muse.ai"
                && !domain.trim_start_matches('.').ends_with(".muse.ai")
            {
                bail!("Cookie chỉ được thuộc muse.ai");
            }
            c["domain"] = json!(domain);
            if c["path"].is_null() {
                c["path"] = json!("/");
            }
            if c["secure"].is_null() {
                c["secure"] = json!(true);
            }
            if c["httpOnly"].is_null() {
                c["httpOnly"] = json!(["hatch_sess", "hatch_vml", "hatch_native_auth_device"]
                    .contains(&name.as_str()));
            }
            if c["expires"].is_null() && c["expirationDate"].is_number() {
                c["expires"] = c["expirationDate"].clone();
            }
            let obj = c
                .as_object_mut()
                .ok_or_else(|| anyhow!("Cookie không hợp lệ"))?;
            obj.retain(|k, _| {
                [
                    "name", "value", "domain", "path", "secure", "httpOnly", "expires", "sameSite",
                ]
                .contains(&k.as_str())
            });
            if let Some(s) = obj.get("sameSite").and_then(Value::as_str) {
                let normalized = match s.to_lowercase().as_str() {
                    "strict" => "Strict",
                    "lax" => "Lax",
                    _ => "None",
                };
                obj.insert("sameSite".into(), json!(normalized));
            }
            Ok(c)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restores_only_linked_saved_requests_and_keeps_terminal_history() {
        let tmp = tempfile::tempdir().unwrap();
        let mut store = Store::open(tmp.path().into()).unwrap();
        let (account, _) = store
            .add_account("fixture", json!({"hatch_sess":"fixture"}), "", None)
            .unwrap();
        let task_id = "task_11111111111111111111111111111111";
        store.rows = json!([{"id":"row_fixture","taskId":task_id,"accountId":account["id"]}]);
        let request = json!({"prompt":"video fixture","accountId":account["id"],"duration":"30s"});
        store
            .save(&format!("requests/{task_id}.json"), &request)
            .unwrap();
        let thread = "https://muse.ai/thread/60111840-05d2-4b8b-8e5d-b8d7bb2c15fb";
        assert!(store.restore_video_task("../secrets", thread).is_err());
        assert!(store
            .restore_video_task(task_id, "https://evil.example/")
            .is_err());
        let task = store.restore_video_task(task_id, thread).unwrap();
        assert_eq!(task["submission"], "sent");
        assert_eq!(task["row_id"], "row_fixture");
        let reopened = Store::open(tmp.path().into()).unwrap();
        assert_eq!(reopened.tasks.len(), 1);
        assert_eq!(reopened.tasks[0]["thread_url"], thread);
        assert_eq!(reopened.tasks[0]["status"], "interrupted");
    }
    #[test]
    fn compact_batch_rows_deduplicates_kol_data_uris_and_resolves_them() {
        let tmp = tempfile::tempdir().unwrap();
        let kol_b64 = STANDARD.encode(b"fake-kol-jpeg-bytes");
        let kol_uri = format!("data:image/jpeg;base64,{kol_b64}");
        let orphan_b64 = STANDARD.encode(b"orphan-kol-png-bytes");
        let orphan_uri = format!("data:image/png;base64,{orphan_b64}");
        atomic_json(
            &tmp.path().join("kol-library.json"),
            &json!({"kols":[{"id":"kol_1","name":"KOL 1","image":kol_uri}],"active_id":"kol_1"}),
        )
        .unwrap();
        atomic_json(
            &tmp.path().join("batch-rows.json"),
            &json!([{
                "id":"row_1",
                "modelImage":kol_uri,
                "kolImage":kol_uri,
                "kolImages":[kol_uri, orphan_uri]
            }]),
        )
        .unwrap();
        let store = Store::open(tmp.path().into()).unwrap();
        let r = &store.rows.as_array().unwrap()[0];
        assert_eq!(r["modelImage"], "/admin/kol-image/kol_1");
        assert_eq!(r["kolImage"], "/admin/kol-image/kol_1");
        assert_eq!(r["kolImages"][0], "/admin/kol-image/kol_1");
        assert!(r["kolImages"][1]
            .as_str()
            .unwrap()
            .starts_with("/admin/kol-image/cache_"));
        let (mime1, bytes1) = store.resolve_kol_image_uri("/admin/kol-image/kol_1").unwrap();
        assert_eq!(mime1, "image/jpeg");
        assert_eq!(bytes1, b"fake-kol-jpeg-bytes");
        let orphan_key = r["kolImages"][1].as_str().unwrap();
        let (mime2, bytes2) = store.resolve_kol_image_uri(orphan_key).unwrap();
        assert_eq!(mime2, "image/png");
        assert_eq!(bytes2, b"orphan-kol-png-bytes");
    }
    #[test]
    fn ignores_temporary_cookie_when_importing_and_reopening_accounts() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = Store::open(directory.path().into()).unwrap();
        let time = unix_seconds();
        let expiry = time + 120.;
        let (account, _) = store
            .add_account(
                "test",
                json!([
                    {"name":"hatch_sess","value":"fixture","expires":time + 600.},
                    {"name":"hatch_vml","value":"fixture","expirationDate":expiry},
                    {"name":"hatch_native_auth_temp","value":"fixture","expires":time - 5.},
                    {"name":"analytics","value":"fixture","expires":time - 10.}
                ]),
                "",
                None,
            )
            .unwrap();
        let id = text(&account, "id", "");
        assert_eq!(account["status"], "live");
        assert_eq!(account["cookie_expires"], expiry);

        store
            .update_account(id, json!({"cookie_expires":time - 10.,"status":"die"}))
            .unwrap();
        let mut reopened = Store::open(directory.path().into()).unwrap();
        let listed = &reopened.list_accounts()[0];
        assert_eq!(listed["cookie_expires"], expiry);
        assert_eq!(listed["status"], "live");
        assert!(listed["expires_in_hours"].as_f64().unwrap() > 0.);
        assert_eq!(reopened.pick_account("").unwrap()["id"], id);
        assert_eq!(reopened.pick_account(id).unwrap()["id"], id);

        reopened
            .update_account(id, json!({"last_error":"Muse.ai chưa đăng nhập"}))
            .unwrap();
        assert_eq!(reopened.list_accounts()[0]["status"], "die");
        assert!(reopened.pick_account(id).is_err());
    }

    #[test]
    fn expired_session_cookie_blocks_automatic_and_explicit_routing() {
        let directory = tempfile::tempdir().unwrap();
        let mut store = Store::open(directory.path().into()).unwrap();
        let time = unix_seconds();
        let (account, _) = store
            .add_account(
                "test",
                json!([
                    {"name":"hatch_sess","value":"fixture","expires":time + 600.},
                    {"name":"hatch_vml","value":"fixture","expires":time - 1.}
                ]),
                "",
                None,
            )
            .unwrap();
        let id = text(&account, "id", "");
        assert_eq!(account["status"], "die");
        store
            .update_account(id, json!({"cookie_expires":time + 600.,"status":"live"}))
            .unwrap();
        assert_eq!(store.list_accounts()[0]["status"], "die");
        assert!(store.pick_account("").is_err());
        assert!(store.pick_account(id).is_err());
    }

    #[test]
    fn large_reference_payload_is_not_rewritten_with_progress() {
        let directory = tempfile::tempdir().unwrap();
        let mut s = Store::open(directory.path().into()).unwrap();
        s.add_account("test", json!({"hatch_sess":"fixture"}), "", None)
            .unwrap();
        let p = json!({"prompt":"test","referenceImages":[{"b64":"A".repeat(200000)}]});
        let task = s.create_task("image", p.clone()).unwrap();
        s.update_task(text(&task, "id", ""), json!({"progress":10}))
            .unwrap();
        assert!(
            fs::metadata(directory.path().join("tasks.json"))
                .unwrap()
                .len()
                < 4096
        );
        assert_eq!(s.task_payload(&task).unwrap(), p);
        assert!(Store::public_task(&task).get("payload_file").is_none());
    }
    #[test]
    fn persist_restart_and_private_permissions() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("data");
        let mut s = Store::open(root.clone()).unwrap();
        let (a, _) = s
            .add_account(
                "test",
                json!("hatch_sess=secret==; hatch_vml=abc"),
                "",
                None,
            )
            .unwrap();
        assert_eq!(a["cookies"][0]["value"], "secret==");
        let t = s.create_task("video", json!({"prompt":"hello"})).unwrap();
        s.update_task(text(&t,"id",""),json!({"status":"running","submission":"sent","thread_url":"https://muse.ai/thread/123"})).unwrap();
        let r = Store::open(root.clone()).unwrap();
        assert_eq!(r.tasks[0]["status"], "recovering");
        assert_eq!(r.accounts.len(), 1);
        assert_eq!(
            fs::metadata(root.join("accounts.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
        assert_eq!(
            fs::metadata(root).unwrap().permissions().mode() & 0o777,
            0o700
        );
    }
    #[test]
    fn cookie_domains_and_redaction() {
        assert!(parse_cookies(json!([{"name":"x","value":"secret","domain":"evil.com"}])).is_err());
        let tmp = tempfile::tempdir().unwrap();
        let mut s = Store::open(tmp.path().to_owned()).unwrap();
        s.add_account("a", json!({"hatch_sess":"s"}), "", None)
            .unwrap();
        assert!(s.list_accounts()[0].get("cookies").is_none());
        assert!(s.list_accounts()[0].get("fingerprint").is_none());
        let t = s.create_task("chat", json!({"prompt":"p"})).unwrap();
        assert!(s
            .delete_account(text(&s.accounts[0].clone(), "id", ""))
            .is_err());
        s.update_task(text(&t, "id", ""), json!({"status":"cancelled"}))
            .unwrap();
        s.delete_account(text(&s.accounts[0].clone(), "id", ""))
            .unwrap();
    }
    #[test]
    fn corrupt_data_is_not_overwritten() {
        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join("accounts.json"), "broken").unwrap();
        assert!(Store::open(t.path().into()).is_err());
        assert_eq!(
            fs::read_to_string(t.path().join("accounts.json")).unwrap(),
            "broken"
        );
    }
    #[test]
    fn rejects_traversal_and_symlink() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(t.path().join("data")).unwrap();
        assert!(s.media_path("../settings.json").is_err());
        fs::write(t.path().join("secret"), "x").unwrap();
        std::os::unix::fs::symlink(t.path().join("secret"), s.root.join("media/link")).unwrap();
        assert!(s.media_path("link").is_err());
    }
    #[test]
    fn prune_stale_artifacts_removes_orphans_but_keeps_linked_and_pending() {
        let tmp = tempfile::tempdir().unwrap();
        let mut s = Store::open(tmp.path().join("data")).unwrap();
        s.add_account("a", json!({"hatch_sess":"s"}), "", None).unwrap();

        let pending = s.create_task("video", json!({"prompt":"pending"})).unwrap();
        let old_done = s.create_task("video", json!({"prompt":"old_done"})).unwrap();
        let linked = s.create_task("video", json!({"prompt":"linked"})).unwrap();

        let old_ts = 1_000_i64;
        let fresh_ts = now();
        s.update_task(
            text(&old_done, "id", ""),
            json!({"status":"succeeded","finished_at":old_ts}),
        )
        .unwrap();
        s.update_task(
            text(&linked, "id", ""),
            json!({"status":"succeeded","finished_at":old_ts}),
        )
        .unwrap();

        // Protect linked task via batch-rows.json even after completion
        s.rows = json!([{"id":"row_1","taskId":text(&linked, "id", "")}]);

        // Create orphan request (no task and no row), plus workflows and temp files
        fs::write(s.root.join("requests/task_orphan_deadbeef.json"), "{}").unwrap();
        fs::create_dir_all(s.root.join(format!("workflows/{}", text(&old_done, "id", "")))).unwrap();
        fs::create_dir_all(s.root.join(format!("workflows/{}", text(&pending, "id", "")))).unwrap();
        fs::create_dir_all(s.root.join("workflows/task_orphan_wf")).unwrap();
        fs::write(s.root.join("media/.partial_stale"), "tmp").unwrap();
        fs::write(s.root.join("media/final_video.mp4"), "video").unwrap();

        let removed = s.prune_stale_artifacts_at(fresh_ts - 86_400, fresh_ts + 3600);
        assert!(removed >= 5, "expected >=5 pruned artifacts, got {removed}");

        assert!(s.root.join(format!("requests/{}.json", text(&pending, "id", ""))).exists());
        assert!(s.root.join(format!("requests/{}.json", text(&linked, "id", ""))).exists());
        assert!(!s.root.join(format!("requests/{}.json", text(&old_done, "id", ""))).exists());
        assert!(!s.root.join("requests/task_orphan_deadbeef.json").exists());

        assert!(s.root.join(format!("workflows/{}", text(&pending, "id", ""))).exists());
        assert!(!s.root.join(format!("workflows/{}", text(&old_done, "id", ""))).exists());
        assert!(!s.root.join("workflows/task_orphan_wf").exists());

        assert!(!s.root.join("media/.partial_stale").exists());
        assert!(s.root.join("media/final_video.mp4").exists());
    }
}
