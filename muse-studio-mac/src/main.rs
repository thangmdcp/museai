#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use muse_mac::{api, engine, store, App, Shared};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tauri::{ipc::Channel, Manager};

#[tauri::command]
async fn api_request(
    state: tauri::State<'_, Shared>,
    method: String,
    path: String,
    body: Option<Value>,
) -> Result<Value, String> {
    if !path.starts_with("/admin/") && !path.starts_with("/v1/") {
        return Err("Unsupported route".into());
    }
    let app = state.inner().clone();
    let v = api::dispatch(app.clone(), &method, &path, body.unwrap_or(json!({})))
        .await
        .map_err(|e| e.to_string())?;
    Ok(api::sign_media(&app, v).await)
}
#[tauri::command]
async fn subscribe_updates(
    state: tauri::State<'_, Shared>,
    on_event: Channel<Value>,
) -> Result<(), String> {
    let mut updates = state.updates.subscribe();
    let stop = state.shutdown.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {_=stop.cancelled()=>break,v=updates.recv()=>match v{Ok(v)=>{if on_event.send(v).is_err(){break}},Err(tokio::sync::broadcast::error::RecvError::Lagged(_))=>continue,Err(_)=>break}}
        }
    });
    Ok(())
}
#[tauri::command]
async fn chat_stream(
    state: tauri::State<'_, Shared>,
    body: Value,
    on_event: Channel<Value>,
) -> Result<Value, String> {
    let app = state.inner().clone();
    let task = api::submit_chat(app.clone(), body)
        .await
        .map_err(|e| e.to_string())?;
    let tid = store::text(&task, "id", "");
    let mut updates = app.updates.subscribe();
    let wait = engine::wait_task(&app, tid);
    tokio::pin!(wait);
    loop {
        tokio::select! {
            result=&mut wait=>{let result=result.map_err(|e|e.to_string())?;return Ok(json!({"text":api::chat_text(&app,&result).await}));},
            v=updates.recv()=>{if let Ok(v)=v{if v["type"]=="chat"&&v["taskId"]==tid{let _=on_event.send(json!({"text":v["text"]}));}}}
        }
    }
}
#[tauri::command]
async fn choose_download_folder(state: tauri::State<'_, Shared>) -> Result<Value, String> {
    let folder = rfd::AsyncFileDialog::new()
        .set_title("Chọn thư mục lưu ảnh / video")
        .pick_folder()
        .await;
    if let Some(folder) = folder {
        let path = folder.path().canonicalize().map_err(|e| e.to_string())?;
        *state.export_directory.lock().await = Some(path.clone());
        Ok(json!({"canceled":false,"folderPath":path}))
    } else {
        Ok(json!({"canceled":true}))
    }
}
#[tauri::command]
async fn export_media_files(
    state: tauri::State<'_, Shared>,
    filenames: Vec<String>,
    target_dir: String,
) -> Result<Value, String> {
    use std::os::unix::fs::OpenOptionsExt;
    if filenames.len() > 500 {
        return Err("Tối đa 500 file mỗi lần xuất".into());
    }
    let dest = PathBuf::from(target_dir)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if state.export_directory.lock().await.as_ref() != Some(&dest) {
        return Err("Chọn thư mục bằng hộp thoại trước khi xuất file".into());
    }
    let mut copied = 0;
    for name in filenames {
        if name.starts_with('.') {
            return Err("Bản nháp chưa được duyệt để xuất".into());
        }
        let source = state
            .store
            .lock()
            .await
            .media_path(&name)
            .map_err(|e| e.to_string())?;
        let destination = dest.join(&name);
        let mut output = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(destination)
            .map_err(|e| format!("{name}: {e}"))?;
        let mut input = std::fs::File::open(source).map_err(|e| e.to_string())?;
        std::io::copy(&mut input, &mut output).map_err(|e| e.to_string())?;
        output.sync_all().map_err(|e| e.to_string())?;
        copied += 1;
    }
    let _ = tokio::process::Command::new("/usr/bin/open")
        .arg(&dest)
        .spawn();
    Ok(json!({"ok":true,"copied":copied}))
}
#[tauri::command]
async fn open_media_folder(state: tauri::State<'_, Shared>) -> Result<Value, String> {
    let path = state.store.lock().await.root.join("media");
    tokio::process::Command::new("/usr/bin/open")
        .arg(&path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(json!({"ok":true,"path":path}))
}
#[tauri::command]
async fn reveal_in_finder(
    state: tauri::State<'_, Shared>,
    filename: String,
) -> Result<bool, String> {
    let clean = filename
        .trim_start_matches("/admin/media/")
        .trim_start_matches("/v1/media/")
        .trim_start_matches("media/");
    let name = percent_encoding::percent_decode_str(clean)
        .decode_utf8_lossy()
        .into_owned();
    if name.starts_with('.') {
        return Err("Bản nháp chưa được duyệt để xuất".into());
    }
    let path = state
        .store
        .lock()
        .await
        .media_path(&name)
        .map_err(|e| e.to_string())?;
    if path.exists() {
        tokio::process::Command::new("/usr/bin/open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(true)
    } else {
        Err(format!("File không tồn tại: {name}"))
    }
}
#[tauri::command]
async fn save_single_media_file(
    state: tauri::State<'_, Shared>,
    filename: String,
) -> Result<Value, String> {
    let clean = filename
        .trim_start_matches("/admin/media/")
        .trim_start_matches("/v1/media/")
        .trim_start_matches("media/");
    let name = percent_encoding::percent_decode_str(clean)
        .decode_utf8_lossy()
        .into_owned();
    if name.starts_with('.') {
        return Err("Bản nháp chưa được duyệt để xuất".into());
    }
    let source = state
        .store
        .lock()
        .await
        .media_path(&name)
        .map_err(|e| e.to_string())?;
    if !source.exists() {
        return Err(format!("File không tồn tại: {name}"));
    }
    let ext = std::path::Path::new(&name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("mp4");

    let dialog = rfd::AsyncFileDialog::new()
        .set_title("Lưu video về máy Mac")
        .set_file_name(&name)
        .add_filter("Media File", &[ext]);

    if let Some(dest_file) = dialog.save_file().await {
        let dest_path = dest_file.path().to_path_buf();
        tokio::fs::copy(&source, &dest_path)
            .await
            .map_err(|e| format!("Lỗi lưu file: {e}"))?;
        Ok(json!({
            "saved": true,
            "path": dest_path.to_string_lossy().to_string()
        }))
    } else {
        Ok(json!({ "saved": false, "canceled": true }))
    }
}
#[tauri::command]
async fn save_cookie_extension() -> Result<bool, String> {
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_title("Lưu tiện ích nhập cookie Muse.ai")
        .set_file_name("muse-cookie-extension.zip")
        .add_filter("ZIP", &["zip"])
        .save_file()
        .await
    else {
        return Ok(false);
    };
    let archive = api::extension_zip().map_err(|e| e.to_string())?;
    tokio::fs::write(file.path(), archive)
        .await
        .map_err(|e| e.to_string())?;
    Ok(true)
}
#[tauri::command]
async fn open_external(url: String) -> Result<(), String> {
    let u = url::Url::parse(&url).map_err(|e| e.to_string())?;
    if !["https", "http"].contains(&u.scheme())
        || !u.username().is_empty()
        || u.password().is_some()
    {
        return Err("Chỉ mở liên kết HTTP(S) hợp lệ".into());
    }
    tokio::process::Command::new("/usr/bin/open")
        .arg(u.as_str())
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
async fn set_zoom(window: tauri::WebviewWindow, factor: f64) -> Result<(), String> {
    if !factor.is_finite() {
        return Err("Invalid zoom".into());
    }
    window
        .set_zoom(factor.clamp(0.6, 1.5))
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_signed_media_url(
    state: tauri::State<'_, Shared>,
    filename: String,
) -> Result<String, String> {
    let app = state.inner().clone();
    let clean = filename
        .trim_start_matches("/admin/media/")
        .trim_start_matches("/v1/media/")
        .trim_start_matches("media/");
    let path = format!("/v1/media/{clean}");
    Ok(api::signed_url(&app, &path).await)
}

fn data_dir(args: &[String]) -> PathBuf {
    if let Some(i) = args.iter().position(|a| a == "--data-dir") {
        if let Some(p) = args.get(i + 1) {
            return PathBuf::from(p);
        }
    }
    PathBuf::from(std::env::var_os("HOME").unwrap_or_default())
        .join("Library/Application Support/Muse Studio Mac")
}

fn main() {
    let args = std::env::args().collect::<Vec<_>>();
    if args
        .iter()
        .any(|a| a == "--headless" || a == "--browser-smoke")
    {
        let runtime = tokio::runtime::Runtime::new().expect("Rust runtime");
        let result=runtime.block_on(async{
            if args.iter().any(|a|a=="--browser-smoke"){
                return browser_smoke(data_dir(&args),args.iter().any(|a|a=="--visible")).await;
            }
            let app=App::new(data_dir(&args)).await?;
            let port=args.iter().position(|a|a=="--port").and_then(|i|args.get(i+1)).and_then(|p|p.parse().ok()).unwrap_or(18638);
            let(_,server)=api::start(app.clone(),port).await?;engine::start_background(app.clone()).await;
            println!("{}",json!({"base_url":*app.base_url.read().await,"admin_token":app.admin_token,"api_key":app.store.lock().await.settings["apiKey"]}));
            tokio::signal::ctrl_c().await?;app.stop().await?;server.await?;Ok::<(),anyhow::Error>(())
        });
        if let Err(e) = result {
            eprintln!("Muse Studio Mac: {e:#}");
            std::process::exit(1)
        }
        return;
    }
    let data = data_dir(&args);
    let quitting = Arc::new(AtomicBool::new(false));
    let asking = Arc::new(AtomicBool::new(false));
    let app = tauri::Builder::default()
        .setup(move |app| {
            let core = tauri::async_runtime::block_on(App::new(data))?;
            tauri::async_runtime::block_on(async {
                let port = core.store.lock().await.settings["port"]
                    .as_u64()
                    .unwrap_or(18638) as u16;
                api::start(core.clone(), port).await?;
                engine::start_background(core.clone()).await;
                Ok::<_, anyhow::Error>(())
            })?;
            app.manage(core);
            if let Ok(menu) = tauri::menu::Menu::default(app.handle()) {
                let _ = app.set_menu(menu);
            }
            if let Some(window) = app.get_webview_window("main") {
                window.show()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api_request,
            subscribe_updates,
            chat_stream,
            choose_download_folder,
            export_media_files,
            open_media_folder,
            save_cookie_extension,
            open_external,
            set_zoom,
            get_signed_media_url,
            reveal_in_finder,
            save_single_media_file
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("Không khởi tạo được Muse Studio Mac");
    app.run(move|handle,event|match event{
        tauri::RunEvent::Reopen { .. } => {
            if let Some(window) = handle.get_webview_window("main") {
                let _ = window.show();
                if window.is_minimized().unwrap_or(false) {
                    let _ = window.unminimize();
                }
                let _ = window.set_focus();
            }
        },
        tauri::RunEvent::ExitRequested{api,..}=>{
            if quitting.load(Ordering::SeqCst){return}
            api.prevent_exit();if asking.swap(true,Ordering::SeqCst){return}
            let handle=handle.clone();let app=handle.state::<Shared>().inner().clone();let quitting=quitting.clone();let asking=asking.clone();
            tauri::async_runtime::spawn(async move{
                if app.busy().await{
                    let choice=rfd::AsyncMessageDialog::new().set_title("Muse Studio Mac").set_description("Có tác vụ đang chạy. Thoát sẽ dừng theo dõi và đóng Chrome của tool. Yêu cầu đã gửi có thể vẫn chạy trên Muse.ai.").set_buttons(rfd::MessageButtons::OkCancelCustom("Dừng và thoát".into(),"Tiếp tục chạy".into())).show().await;
                    if choice!=rfd::MessageDialogResult::Custom("Dừng và thoát".into()){asking.store(false,Ordering::SeqCst);return}
                }
                match app.stop().await{
                    Ok(())=>{quitting.store(true,Ordering::SeqCst);handle.exit(0);},
                    Err(e)=>{let _=rfd::AsyncMessageDialog::new().set_title("Chưa đóng được Chrome").set_description(e.to_string()).show().await;asking.store(false,Ordering::SeqCst);}
                }
            });
        },_=>{}
    });
}

async fn browser_smoke(root: PathBuf, visible: bool) -> anyhow::Result<()> {
    use muse_mac::{browser::BrowserManager, cdp::Cdp};
    store::private_dir(&root)?;
    for d in ["chrome-profiles", "browser-records"] {
        store::private_dir(&root.join(d))?;
    }
    let manager = BrowserManager::new(root.clone());
    let r = manager
        .ensure_at("smoke_profile", "", true, "about:blank", !visible, None)
        .await?;
    let browser = Cdp::connect(&r.endpoint).await?;
    let result = browser.send("Browser.getVersion", json!({})).await?;
    let pages = muse_mac::cdp::targets(r.port).await?;
    let page = pages.iter().find(|p| p["type"] == "page").unwrap();
    let c = Cdp::connect(store::text(page, "webSocketDebuggerUrl", "")).await?;
    anyhow::ensure!(c.eval("1+1").await? == 2, "CDP evaluation failed");
    if visible {
        let second = manager
            .ensure_at("second_profile", "", true, "about:blank", false, None)
            .await?;
        anyhow::ensure!(
            second.pid != r.pid && second.port != r.port && second.profile != r.profile,
            "Browser profiles were not isolated"
        );
        let window = browser
            .send("Browser.getWindowForTarget", json!({"targetId":page["id"]}))
            .await?;
        let window_id = &window["windowId"];
        manager.visibility(false).await?;
        let bounds = browser
            .send("Browser.getWindowBounds", json!({"windowId":window_id}))
            .await?;
        anyhow::ensure!(
            bounds["bounds"]["windowState"] == "minimized",
            "Window was not minimized"
        );
        // A generation creates a fresh tab after ensure(). It must not undo
        // hidden mode, even when an old caller still passes visible=true.
        let hidden = manager
            .ensure_at("hidden_profile", "", true, "about:blank", false, None)
            .await?;
        let reused = manager
            .ensure_at("hidden_profile", "", true, "about:blank", false, None)
            .await?;
        anyhow::ensure!(hidden.pid == reused.pid, "Hidden mode restarted Chrome");
        let (_, background_page) = manager.page(&hidden, None, "about:blank").await?;
        anyhow::ensure!(
            background_page.eval("1+2").await? == 3,
            "Hidden page stopped working"
        );
        anyhow::ensure!(
            manager.status().await["browsers"]
                .as_array()
                .unwrap()
                .iter()
                .all(|r| r["visible"] == false),
            "A background tab revealed Chrome"
        );
        #[cfg(target_os = "macos")]
        anyhow::ensure!(
            !objc2_app_kit::NSRunningApplication::runningApplicationWithProcessIdentifier(
                hidden.pid as i32
            )
            .unwrap()
            .isActive(),
            "Hidden Chrome stole focus"
        );
        // Re-adopt a visible process as if the app had restarted with the saved
        // hidden preference. This also exercises disk reuse with stale input.
        manager.visibility(true).await?;
        let adopted_hidden = BrowserManager::new(root.clone());
        adopted_hidden.set_visibility_preference(false);
        adopted_hidden.adopt_existing().await?;
        let adopted_record = adopted_hidden
            .ensure_at("hidden_profile", "", true, "about:blank", false, None)
            .await?;
        anyhow::ensure!(
            adopted_record.pid == hidden.pid,
            "Adoption restarted the hidden profile"
        );
        adopted_hidden
            .page(&adopted_record, None, "about:blank")
            .await?;
        anyhow::ensure!(
            adopted_hidden.status().await["browsers"]
                .as_array()
                .unwrap()
                .iter()
                .all(|r| r["visible"] == false),
            "Adoption ignored saved hidden mode"
        );
        // Serialize a toggle with a simultaneous tab creation in either order.
        let (toggled, created) = tokio::join!(
            manager.visibility(false),
            manager.page(&hidden, None, "about:blank")
        );
        toggled?;
        created?;
        anyhow::ensure!(
            manager.status().await["browsers"]
                .as_array()
                .unwrap()
                .iter()
                .all(|r| r["visible"] == false),
            "Tab/toggle race revealed Chrome"
        );
        manager.close("hidden_profile").await?;
        manager.visibility(true).await?;
        let bounds = browser
            .send("Browser.getWindowBounds", json!({"windowId":window_id}))
            .await?;
        anyhow::ensure!(
            bounds["bounds"]["windowState"] == "normal",
            "Window did not restore"
        );
        anyhow::ensure!(
            manager.close_idle(0).await? == 0,
            "Manually shown windows must survive idle cleanup"
        );
        manager.close("second_profile").await?;
        manager
            .ensure_at("automatic_profile", "", true, "about:blank", false, None)
            .await?;
        anyhow::ensure!(
            manager
                .close_idle_except(0, &["smoke_profile".into(), "automatic_profile".into()])
                .await?
                == 0,
            "Queued workflow profiles must survive idle cleanup"
        );
        manager.pin("smoke_profile").await;
        anyhow::ensure!(
            manager.close_idle(0).await? == 1 && manager.records().await.len() == 1,
            "Idle cleanup did not preserve the pinned profile"
        );
        manager.unpin("smoke_profile").await;
        manager.close("smoke_profile").await?;
        store::atomic_json(
            &root.join("accounts.json"),
            &json!([{"id":"smoke_profile","network_mode":"urban","proxy":"http://127.0.0.1:9"}]),
        )?;
        let urban = manager
            .ensure_at(
                "smoke_profile",
                "",
                false,
                "about:blank",
                false,
                Some("http://127.0.0.1:9"),
            )
            .await?;
        anyhow::ensure!(
            urban.urban && urban.proxy.is_none() && urban.profile != r.profile,
            "Urban must use an isolated profile without CLI proxy"
        );
        let again = manager
            .ensure_at("smoke_profile", "", false, "about:blank", false, None)
            .await?;
        anyhow::ensure!(again.pid == urban.pid, "Urban profile was not reused");
        manager.visibility(true).await?;
        println!("Verified hidden cold launch, background tabs, memory/disk reuse, saved preference adoption, tab/toggle race, focus, native hide/show, manual holds, idle cleanup and Urban isolation.");
    }
    manager.close("smoke_profile").await?;
    let adopted = BrowserManager::new(root.clone());
    let second = adopted
        .ensure_at("smoke_profile", "", true, "about:blank", true, None)
        .await?;
    anyhow::ensure!(second.pid != r.pid, "Chrome was not relaunched");
    let adopter = BrowserManager::new(root);
    let same = adopter
        .ensure_at("smoke_profile", "", true, "about:blank", true, None)
        .await?;
    anyhow::ensure!(same.pid == second.pid, "Ownership adoption failed");
    adopter.close_all().await?;
    println!(
        "{}",
        json!({"ok":true,"browser":result["product"],"checks":["isolated profile","CDP evaluation","owned shutdown","relaunch","process identity adoption"]})
    );
    Ok(())
}
