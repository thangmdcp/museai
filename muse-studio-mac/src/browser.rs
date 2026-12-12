use crate::{
    cdp::{self, Cdp},
    store::{atomic_json, private_dir, text},
};
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{process::Command, sync::Mutex};

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct BrowserRecord {
    pub account_id: String,
    pub pid: u32,
    pub start_time: String,
    pub executable: String,
    pub profile: PathBuf,
    pub port: u16,
    pub endpoint: String,
    #[serde(default)]
    pub proxy: Option<String>,
    #[serde(default)]
    pub urban: bool,
    #[serde(default)]
    pub manual_hold: bool,
    #[serde(default)]
    pub headless: bool,
}
struct Browser {
    record: BrowserRecord,
    last_used: Instant,
    pins: usize,
    _proxy_server: Option<Arc<crate::proxy::LocalProxyServer>>,
    proxy: Option<String>,
}
pub struct BrowserManager {
    root: PathBuf,
    browsers: Mutex<HashMap<String, Browser>>,
    launch_lock: Mutex<()>,
    visibility_preference: std::sync::atomic::AtomicI8,
    logins: Mutex<HashMap<String, tokio_util::sync::CancellationToken>>,
}

pub fn find_chrome(custom: &str) -> Option<PathBuf> {
    [
        PathBuf::from(custom),
        PathBuf::from("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_default()
            .join("Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    ]
    .into_iter()
    .find(|p| p.is_absolute() && p.is_file())
}
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() < 100
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}
async fn process_info(pid: u32) -> Result<(String, String)> {
    let output = Command::new("/bin/ps")
        .args([
            "-ww",
            "-p",
            &pid.to_string(),
            "-o",
            "lstart=",
            "-o",
            "stat=",
            "-o",
            "command=",
        ])
        .output()
        .await?;
    let line = String::from_utf8(output.stdout)?.trim().to_string();
    if !output.status.success() || line.len() < 25 {
        bail!("Managed Chrome process exited");
    }
    let (state, command) = line[24..]
        .trim()
        .split_once(' ')
        .context("Invalid process metadata")?;
    if state.starts_with('Z') {
        bail!("Managed Chrome process exited");
    }
    Ok((line[..24].trim().to_string(), command.trim().to_string()))
}
fn argv_matches(command: &str, record: &BrowserRecord) -> bool {
    // ps preserves spaces in paths. Delimit the profile argument to avoid
    // accepting e.g. profile acc_a as acc_ab, and require the exact executable.
    let arg = format!("--user-data-dir={}", record.profile.display());
    command.starts_with(&format!("{} ", record.executable))
        && command.find(&arg).is_some_and(|i| {
            let end = i + arg.len();
            (i == 0 || command.as_bytes()[i - 1] == b' ')
                && (end == command.len() || command.as_bytes()[end] == b' ')
        })
        && !command.contains("--type=")
        && command.contains("--remote-debugging-port=0")
}

fn profile_path(root: &std::path::Path, id: &str, urban: bool) -> PathBuf {
    root.join(if urban {
        "chrome-urban-profiles"
    } else {
        "chrome-profiles"
    })
    .join(id)
}

#[cfg(target_os = "macos")]
fn native_hidden(pid: u32) -> Result<bool> {
    let app =
        objc2_app_kit::NSRunningApplication::runningApplicationWithProcessIdentifier(pid as i32)
            .context("Chrome đã thoát")?;
    Ok(app.isHidden())
}

#[cfg(target_os = "macos")]
fn native_visibility(pid: u32, visible: bool) -> Result<()> {
    use objc2_app_kit::{NSApplicationActivationOptions, NSRunningApplication};
    let app = NSRunningApplication::runningApplicationWithProcessIdentifier(pid as i32)
        .context("Chrome đã thoát")?;
    if visible {
        let _ = app.unhide();
        let _ = app.activateWithOptions(NSApplicationActivationOptions::ActivateAllWindows);
    } else {
        let _ = app.hide();
    }
    Ok(())
}
async fn verify(record: &BrowserRecord) -> Result<()> {
    let (start, command) = process_info(record.pid).await?;
    if start != record.start_time || !argv_matches(&command, record) {
        bail!("Chrome ownership mismatch; refusing to control process");
    }
    let endpoint = cdp::browser_endpoint(record.port).await?;
    if endpoint != record.endpoint {
        bail!("Chrome debugger identity changed");
    }
    let c = Cdp::connect(&endpoint).await?;
    let processes = c.send("SystemInfo.getProcessInfo", json!({})).await?;
    if !processes["processInfo"].as_array().is_some_and(|a| {
        a.iter()
            .any(|p| p["type"] == "browser" && p["id"].as_u64() == Some(record.pid as u64))
    }) {
        bail!("Chrome PID does not match CDP browser");
    }
    Ok(())
}

impl BrowserManager {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            browsers: Mutex::new(HashMap::new()),
            launch_lock: Mutex::new(()),
            visibility_preference: std::sync::atomic::AtomicI8::new(-1),
            logins: Mutex::new(HashMap::new()),
        }
    }
    pub async fn begin_login(&self, id: &str) -> tokio_util::sync::CancellationToken {
        let t = tokio_util::sync::CancellationToken::new();
        self.logins.lock().await.insert(id.into(), t.clone());
        t
    }
    pub async fn end_login(&self, id: &str) {
        self.logins.lock().await.remove(id);
    }
    pub async fn cancel_logins(&self) {
        for t in self.logins.lock().await.values() {
            t.cancel();
        }
    }
    pub async fn adopt_existing(&self) -> Result<usize> {
        let _launch = self.launch_lock.lock().await;
        let mut count = 0;
        for entry in fs::read_dir(self.root.join("browser-records"))? {
            let path = entry?.path();
            if path.extension().is_none_or(|e| e != "json") {
                continue;
            }
            let Ok(bytes) = fs::read(&path) else { continue };
            let Ok(r) = serde_json::from_slice::<BrowserRecord>(&bytes) else {
                continue;
            };
            if !valid_id(&r.account_id) {
                continue;
            }
            let expected = profile_path(&self.root, &r.account_id, r.urban)
                .canonicalize()
                .ok();
            if expected.as_ref() == Some(&r.profile) && verify(&r).await.is_ok() {
                if !self.preferred_visible(true) && !r.headless {
                    self.visibility_one(&r, false, 0).await?;
                }
                let prx = r.proxy.clone();
                self.browsers.lock().await.insert(
                    r.account_id.clone(),
                    Browser {
                        record: r,
                        last_used: Instant::now(),
                        pins: 0,
                        _proxy_server: None,
                        proxy: prx,
                    },
                );
                count += 1;
            }
        }
        Ok(count)
    }
    fn record_path(&self, id: &str) -> PathBuf {
        self.root.join("browser-records").join(format!("{id}.json"))
    }
    pub async fn ensure(&self, id: &str, custom: &str, visible: bool) -> Result<BrowserRecord> {
        self.ensure_at(id, custom, visible, "https://muse.ai/", false, None)
            .await
    }
    pub async fn ensure_with_proxy(
        &self,
        id: &str,
        custom: &str,
        visible: bool,
        proxy: Option<&str>,
    ) -> Result<BrowserRecord> {
        self.ensure_at(id, custom, visible, "https://muse.ai/", false, proxy)
            .await
    }
    pub async fn ensure_at(
        &self,
        id: &str,
        custom: &str,
        visible: bool,
        start_url: &str,
        headless: bool,
        proxy_override: Option<&str>,
    ) -> Result<BrowserRecord> {
        if !valid_id(id) {
            bail!("Invalid profile ID");
        }
        let _launch = self.launch_lock.lock().await;
        let visible = if headless {
            false
        } else {
            self.preferred_visible(visible)
        };
        let headless = headless || !visible;

        let urban = fs::read_to_string(self.root.join("accounts.json"))
            .ok()
            .and_then(|data| serde_json::from_str::<Vec<Value>>(&data).ok())
            .is_some_and(|accounts| {
                accounts
                    .iter()
                    .any(|a| a["id"] == id && a["network_mode"] == "urban")
            });

        // Resolve target proxy configuration
        let proxy_cfg: Option<String> = if urban {
            None
        } else if let Some(p) = proxy_override {
            let s = p.trim();
            if s.is_empty() || s == "direct" {
                None
            } else {
                Some(s.to_string())
            }
        } else {
            let from_acc = fs::read_to_string(self.root.join("accounts.json"))
                .ok()
                .and_then(|data| serde_json::from_str::<Vec<Value>>(&data).ok())
                .and_then(|accounts| {
                    accounts
                        .into_iter()
                        .find(|a| a["id"] == id)
                        .and_then(|a| a.get("proxy").and_then(|v| v.as_str()).map(str::to_string))
                });
            if let Some(p) = from_acc {
                let s = p.trim().to_string();
                if s.is_empty() || s == "direct" {
                    None
                } else {
                    Some(s)
                }
            } else {
                // If accounts.json has no entry for this account (e.g. brand new login), auto-pick from proxies.json
                fs::read_to_string(self.root.join("proxies.json"))
                    .ok()
                    .and_then(|data| serde_json::from_str::<Vec<Value>>(&data).ok())
                    .filter(|proxies| !proxies.is_empty())
                    .map(|proxies| proxies[0]["raw"].as_str().unwrap_or("").to_string())
                    .filter(|s| !s.is_empty() && s != "direct")
            }
        };

        let needs_forwarder = proxy_cfg.as_ref().is_some_and(|p| {
            crate::proxy::ParsedProxy::parse(p)
                .map(|parsed| parsed.username.is_some() && parsed.password.is_some())
                .unwrap_or(false)
        });

        // If this browser is already in memory, verify and check proxy match
        let existing = self
            .browsers
            .lock()
            .await
            .get(id)
            .map(|b| (b.record.clone(), b.proxy.clone(), b._proxy_server.is_some(), b.pins));
        if let Some((record, cur_proxy, has_server, pins)) = existing {
            let proxy_matches = match (&cur_proxy, &proxy_cfg) {
                (None, None) => true,
                (Some(a), Some(b)) => a == b,
                _ => false,
            };
            let forwarder_ok = !needs_forwarder || has_server;
            let mode_matches = record.headless == headless || pins > 0;
            if proxy_matches
                && record.urban == urban
                && forwarder_ok
                && mode_matches
                && verify(&record).await.is_ok()
            {
                if !visible && !headless {
                    self.visibility_one(&record, false, 0).await?;
                }
                self.touch(id).await;
                return Ok(record);
            }
            // Mismatched proxy, mode switch when idle, dead forwarder, or dead Chrome -> close old process
            self.close(id).await?;
        }

        if let Ok(data) = fs::read(self.record_path(id)) {
            if let Ok(record) = serde_json::from_slice::<BrowserRecord>(&data) {
                let expected = profile_path(&self.root, id, urban).canonicalize().ok();
                let proxy_matches = match (&record.proxy, &proxy_cfg) {
                    (None, None) => true,
                    (Some(a), Some(b)) => a == b,
                    _ => false,
                };
                // Disk records cannot preserve in-process forwarder ports across app restarts
                let forwarder_dead = needs_forwarder;
                if proxy_matches
                    && record.urban == urban
                    && record.headless == headless
                    && !forwarder_dead
                    && record.account_id == id
                    && Some(record.profile.clone()) == expected
                    && verify(&record).await.is_ok()
                {
                    if !visible && !headless {
                        self.visibility_one(&record, false, 0).await?;
                    }
                    self.browsers.lock().await.insert(
                        id.into(),
                        Browser {
                            record: record.clone(),
                            last_used: Instant::now(),
                            pins: 0,
                            _proxy_server: None,
                            proxy: record.proxy.clone(),
                        },
                    );
                    return Ok(record);
                }
                // If forwarder is dead, mode changed, or proxy mismatched, terminate old Chrome so it can be cleanly relaunched
                if forwarder_dead || !proxy_matches || record.urban != urban || record.headless != headless {
                    if let Ok((start, command)) = process_info(record.pid).await {
                        if start == record.start_time && argv_matches(&command, &record) {
                            unsafe {
                                libc::kill(record.pid as i32, libc::SIGTERM);
                            }
                        }
                    }
                    let _ = fs::remove_file(self.record_path(id));
                } else if let Ok((start, command)) = process_info(record.pid).await {
                    if start == record.start_time && argv_matches(&command, &record) {
                        bail!("Chrome của tài khoản còn chạy nhưng chưa xác minh được CDP. Hãy thử lại, hoặc đóng đúng cửa sổ này.");
                    }
                }
            }
        }
        let executable = find_chrome(custom)
            .context("Không tìm thấy Google Chrome. Hãy cài Chrome vào Applications.")?
            .canonicalize()?;
        let profile = profile_path(&self.root, id, urban);
        private_dir(&profile)?;
        let profile = profile.canonicalize()?;
        let singleton = profile.join("SingletonLock");
        if fs::symlink_metadata(&singleton).is_ok() {
            let lock_pid = fs::read_link(&singleton).ok().and_then(|p| {
                p.to_string_lossy()
                    .rsplit('-')
                    .next()
                    .and_then(|s| s.parse::<u32>().ok())
            });
            if let Some(lock_pid) = lock_pid {
                if process_info(lock_pid).await.is_err() {
                    for name in ["SingletonLock", "SingletonCookie", "SingletonSocket"] {
                        let _ = fs::remove_file(profile.join(name));
                    }
                } else {
                    bail!("Profile Chrome đang bị khóa. Đóng cửa sổ Chrome của tài khoản trước khi thử lại.");
                }
            } else {
                bail!(
                    "Không xác minh được khóa profile Chrome; hãy đóng Chrome của tài khoản trước."
                );
            }
        }
        let active = profile.join("DevToolsActivePort");
        if active.exists() {
            fs::remove_file(&active)?;
        }

        let mut local_forwarder = None;
        let mut proxy_arg = None;
        if let Some(ref p_str) = proxy_cfg {
            if p_str != "direct" && !p_str.trim().is_empty() {
                if let Some(parsed) = crate::proxy::ParsedProxy::parse(p_str) {
                    if parsed.username.is_some() && parsed.password.is_some() {
                        if let Ok(server) = crate::proxy::LocalProxyServer::start(&parsed).await {
                            proxy_arg = Some(format!(
                                "--proxy-server=http://127.0.0.1:{}",
                                server.local_port
                            ));
                            local_forwarder = Some(Arc::new(server));
                        }
                    } else {
                        proxy_arg = Some(format!(
                            "--proxy-server={}://{}:{}",
                            parsed.protocol, parsed.host, parsed.port
                        ));
                    }
                }
            }
        }

        let mut command = Command::new(&executable);
        command.kill_on_drop(true);
        command
            .args([
                "--remote-debugging-port=0",
                "--remote-debugging-address=127.0.0.1",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-timer-throttling",
                "--disable-backgrounding-occluded-windows",
                "--disable-renderer-backgrounding",
            ])
            .arg(format!("--user-data-dir={}", profile.display()))
            .arg("--window-size=640,720");
        if let Some(ref p_arg) = proxy_arg {
            command.arg(p_arg);
        }
        if headless {
            command.args(["--headless=new", "--mute-audio"]);
        } else if !visible {
            command.arg("--no-startup-window");
        }
        if headless || visible {
            command.arg(start_url);
        }
        command
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null());
        let mut child = command.spawn().context("Không mở được Chrome")?;
        let pid = child.id().context("Missing Chrome PID")?;
        let (start_time, _) = process_info(pid).await?;
        let result = async {
            for _ in 0..100 {
                if child.try_wait()?.is_some() {
                    bail!("Chrome thoát trước khi mở CDP");
                }
                if let Ok(data) = fs::read_to_string(&active) {
                    let mut lines = data.lines();
                    if let (Some(port), Some(ws_path)) = (
                        lines.next().and_then(|s| s.parse::<u16>().ok()),
                        lines.next(),
                    ) {
                        let endpoint = format!("ws://127.0.0.1:{port}{ws_path}");
                        let record = BrowserRecord {
                            account_id: id.into(),
                            pid,
                            start_time: start_time.clone(),
                            executable: executable.to_string_lossy().into(),
                            profile: profile.clone(),
                            port,
                            endpoint,
                            proxy: proxy_cfg.clone(),
                            urban,
                            manual_hold: false,
                            headless,
                        };
                        if verify(&record).await.is_ok() {
                            return Ok(record);
                        }
                    }
                }
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
            bail!("Chrome khởi động quá lâu; kiểm tra hộp thoại Chrome rồi thử lại")
        }
        .await;
        let record = match result {
            Ok(r) => r,
            Err(e) => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                return Err(e);
            }
        };
        atomic_json(&self.record_path(id), &serde_json::to_value(&record)?)?;
        self.browsers.lock().await.insert(
            id.into(),
            Browser {
                record: record.clone(),
                last_used: Instant::now(),
                pins: 0,
                _proxy_server: local_forwarder,
                proxy: proxy_cfg.clone(),
            },
        );
        // Reap the exact process we launched without keeping the manager locked.
        tokio::spawn(async move {
            let _ = child.wait().await;
        });
        if !visible && !headless {
            // Hide the process before its first page is created. Moving the
            // launch window offscreen does not prevent macOS activation.
            self.visibility_one(&record, false, 0).await?;
            let browser = Cdp::connect(&record.endpoint).await?;
            browser
                .send(
                    "Target.createTarget",
                    json!({"url":start_url,"background":true}),
                )
                .await?;
            self.visibility_one(&record, false, 0).await?;
        }
        Ok(record)
    }
    pub async fn pin(&self, id: &str) {
        if let Some(b) = self.browsers.lock().await.get_mut(id) {
            b.pins += 1;
            b.last_used = Instant::now();
        }
    }
    pub async fn unpin(&self, id: &str) {
        if let Some(b) = self.browsers.lock().await.get_mut(id) {
            b.pins = b.pins.saturating_sub(1);
            b.last_used = Instant::now();
        }
    }
    pub async fn touch(&self, id: &str) {
        if let Some(b) = self.browsers.lock().await.get_mut(id) {
            b.last_used = Instant::now();
        }
    }
    pub async fn hold(&self, id: &str) -> Result<()> {
        let mut browsers = self.browsers.lock().await;
        let b = browsers.get_mut(id).context("Chrome chưa chạy")?;
        b.record.manual_hold = true;
        atomic_json(&self.record_path(id), &serde_json::to_value(&b.record)?)?;
        Ok(())
    }
    pub async fn records(&self) -> Vec<BrowserRecord> {
        self.browsers
            .lock()
            .await
            .values()
            .map(|b| b.record.clone())
            .collect()
    }
    pub async fn alive(&self) -> bool {
        for r in self.records().await {
            if verify(&r).await.is_ok() {
                return true;
            }
        }
        false
    }
    pub async fn page(
        &self,
        record: &BrowserRecord,
        target: Option<&str>,
        url: &str,
    ) -> Result<(String, Cdp)> {
        let _launch = self.launch_lock.lock().await;
        verify(record).await?;
        let pages = cdp::targets(record.port).await?;
        let existing = target
            .and_then(|id| pages.iter().find(|t| t["id"] == id))
            .filter(|t| is_muse_url(text(t, "url", "")));
        let id = if let Some(t) = existing {
            text(t, "id", "").to_string()
        } else {
            if target.is_some() {
                bail!("Thread/tab cũ đã đóng. Không gửi lại tự động.");
            }
            let browser = Cdp::connect(&record.endpoint).await?;
            let create_url = if record.headless { "about:blank" } else { url };
            text(
                &browser
                    .send(
                        "Target.createTarget",
                        json!({"url":create_url,"background":!self.preferred_visible(true)}),
                    )
                    .await?,
                "targetId",
                "",
            )
            .to_string()
        };
        for _ in 0..30 {
            if let Some(t) = cdp::targets(record.port)
                .await?
                .iter()
                .find(|t| t["id"] == id)
            {
                if t["webSocketDebuggerUrl"].is_string() {
                    let endpoint = format!("ws://127.0.0.1:{}/devtools/page/{id}", record.port);
                    let c = Cdp::connect(&endpoint).await?;
                    let _ = c.send("Page.enable", json!({})).await;
                    let _ = c.send("Runtime.enable", json!({})).await;
                    if record.headless {
                        if let Ok(ua_val) = c.eval("navigator.userAgent").await {
                            if let Some(ua) = ua_val.as_str() {
                                if ua.contains("HeadlessChrome") {
                                    let clean_ua = ua.replace("HeadlessChrome/", "Chrome/");
                                    let _ = c
                                        .send(
                                            "Emulation.setUserAgentOverride",
                                            json!({"userAgent": clean_ua}),
                                        )
                                        .await;
                                }
                            }
                        }
                        if existing.is_none() && url != "about:blank" {
                            let _ = c.send("Page.navigate", json!({"url": url})).await;
                        }
                    }
                    let _ = c
                        .send(
                            "Emulation.setFocusEmulationEnabled",
                            json!({"enabled":true}),
                        )
                        .await;
                    if !self.preferred_visible(true) && !record.headless {
                        self.visibility_one(record, false, 0).await?;
                    }
                    return Ok((id, c));
                }
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        bail!("Không kết nối được tab Chrome")
    }
    pub async fn close_page(&self, record: &BrowserRecord, id: &str) -> Result<()> {
        verify(record).await?;
        let c = Cdp::connect(&record.endpoint).await?;
        c.send("Target.closeTarget", json!({"targetId":id})).await?;
        Ok(())
    }
    pub async fn tool_page(&self, record: &BrowserRecord, url: &str) -> Result<(String, Cdp)> {
        let _launch = self.launch_lock.lock().await;
        if !matches!(url, "https://api.country.is/" | "https://ipapi.co/json/" | "https://chromewebstore.google.com/detail/urban-vpn-proxy/eppiocemhmnlbhjplcgkofciiegomcon") {
            bail!("Trang công cụ không được hỗ trợ");
        }
        verify(record).await?;
        let browser = Cdp::connect(&record.endpoint).await?;
        let result = browser
            .send(
                "Target.createTarget",
                json!({"url":"about:blank","background":true}),
            )
            .await?;
        let id = result["targetId"]
            .as_str()
            .context("Không mở được tab công cụ")?
            .to_string();
        let c = Cdp::connect(&format!(
            "ws://127.0.0.1:{}/devtools/page/{id}",
            record.port
        ))
        .await?;
        if let Err(error) = c.send("Page.navigate", json!({"url":url})).await {
            let _ = self.close_page(record, &id).await;
            return Err(error);
        }
        if url.contains("chromewebstore") && self.preferred_visible(true) {
            c.send("Page.bringToFront", json!({})).await?;
        }
        if !self.preferred_visible(true) {
            self.visibility_one(record, false, 0).await?;
        }
        Ok((id, c))
    }
    // Callers hold launch_lock so a late page creation cannot undo a toggle.
    async fn visibility_one(&self, r: &BrowserRecord, visible: bool, _slot: usize) -> Result<()> {
        verify(r).await?;
        if r.headless {
            if visible {
                bail!("Chrome đang chạy ngầm (--headless); đợi xong lượt hoặc đóng để mở cửa sổ");
            }
            return Ok(());
        }
        #[cfg(target_os = "macos")]
        if visible {
            native_visibility(r.pid, true)?;
        }
        let c = Cdp::connect(&r.endpoint).await?;
        let targets = cdp::targets(r.port).await?;
        let mut windows = std::collections::HashSet::new();
        for target in targets.iter().filter(|t| t["type"] == "page") {
            let window = c
                .send(
                    "Browser.getWindowForTarget",
                    json!({"targetId":target["id"]}),
                )
                .await?;
            if let Some(id) = window["windowId"].as_i64() {
                windows.insert(id);
            }
        }
        if windows.is_empty() && visible {
            let target = c
                .send("Target.createTarget", json!({"url":"about:blank"}))
                .await?;
            let window = c
                .send(
                    "Browser.getWindowForTarget",
                    json!({"targetId":target["targetId"]}),
                )
                .await?;
            windows.insert(
                window["windowId"]
                    .as_i64()
                    .context("Không tìm thấy cửa sổ Chrome")?,
            );
        }
        for id in &windows {
            c.send("Browser.setWindowBounds", json!({"windowId":id,"bounds":{"windowState":if visible {"normal"} else {"minimized"}}})).await?;
            if visible {
                let bounds = c
                    .send("Browser.getWindowBounds", json!({"windowId":id}))
                    .await?;
                if bounds["bounds"]["left"].as_i64().is_some_and(|n| n < 0)
                    || bounds["bounds"]["top"].as_i64().is_some_and(|n| n < 0)
                {
                    c.send(
                        "Browser.setWindowBounds",
                        json!({"windowId":id,"bounds":{"left":60,"top":60}}),
                    )
                    .await?;
                }
            }
        }
        #[cfg(target_os = "macos")]
        if !visible {
            native_visibility(r.pid, false)?;
        }
        for _ in 0..20 {
            #[cfg(target_os = "macos")]
            let mut correct = if visible {
                !native_hidden(r.pid)?
            } else {
                native_hidden(r.pid)? || !windows.is_empty()
            };
            #[cfg(not(target_os = "macos"))]
            let mut correct = true;
            for id in &windows {
                let state = c
                    .send("Browser.getWindowBounds", json!({"windowId":id}))
                    .await?;
                let minimized = state["bounds"]["windowState"] == "minimized";
                correct &= minimized != visible;
            }
            if correct {
                return Ok(());
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        bail!("Chrome chưa chuyển sang trạng thái cửa sổ yêu cầu. Hãy thử lại")
    }
    pub async fn visibility(&self, visible: bool) -> Result<usize> {
        let _launch = self.launch_lock.lock().await;
        let records = self.records().await;
        let mut failures = Vec::new();
        for (i, r) in records.iter().enumerate() {
            if verify(r).await.is_err() {
                continue;
            }
            let pins = self
                .browsers
                .lock()
                .await
                .get(&r.account_id)
                .map(|b| b.pins)
                .unwrap_or(0);
            // When switching visibility mode cleanly on an idle browser (no active video task),
            // close it so the next open uses the requested headless or GUI mode without flashing.
            if pins == 0 && (visible && r.headless || !visible && !r.headless) {
                if let Err(e) = self.close(&r.account_id).await {
                    failures.push(format!("{}: {e}", r.account_id));
                }
                continue;
            }
            if let Err(e) = self.visibility_one(r, visible, i).await {
                failures.push(format!("{}: {e}", r.account_id));
            } else if visible {
                self.hold(&r.account_id).await?;
            }
        }
        if !failures.is_empty() {
            bail!("{}", failures.join("; "));
        }
        self.set_visibility_preference(visible);
        Ok(self.status().await["runningCount"].as_u64().unwrap_or(0) as usize)
    }
    pub fn set_visibility_preference(&self, visible: bool) {
        self.visibility_preference
            .store(i8::from(visible), std::sync::atomic::Ordering::SeqCst);
    }
    fn preferred_visible(&self, fallback: bool) -> bool {
        match self
            .visibility_preference
            .load(std::sync::atomic::Ordering::SeqCst)
        {
            0 => false,
            1 => true,
            _ => fallback,
        }
    }
    pub async fn status(&self) -> Value {
        let mut browsers = Vec::new();
        for r in self.records().await {
            if verify(&r).await.is_err() {
                continue;
            }
            let visible = if r.headless {
                Some(false)
            } else {
                async {
                    #[cfg(target_os = "macos")]
                    if native_hidden(r.pid)? {
                        return Ok::<bool, anyhow::Error>(false);
                    }
                    let c = Cdp::connect(&r.endpoint).await?;
                    for target in cdp::targets(r.port)
                        .await?
                        .iter()
                        .filter(|t| t["type"] == "page")
                    {
                        let window = c
                            .send(
                                "Browser.getWindowForTarget",
                                json!({"targetId":target["id"]}),
                            )
                            .await?;
                        let bounds = &window["bounds"];
                        if bounds["windowState"] != "minimized"
                            && bounds["left"].as_i64().unwrap_or(0) >= 0
                            && bounds["top"].as_i64().unwrap_or(0) >= 0
                        {
                            return Ok(true);
                        }
                    }
                    Ok(false)
                }
                .await
                .ok()
            };
            browsers.push(json!({"account_id":r.account_id,"visible":visible,"headless":r.headless,"manual_hold":r.manual_hold,"urban":r.urban}));
        }
        json!({"runningCount":browsers.len(),"browsers":browsers})
    }
    pub async fn close(&self, id: &str) -> Result<()> {
        let record = self.browsers.lock().await.get(id).map(|b| b.record.clone());
        if let Some(record) = record {
            if process_info(record.pid).await.is_ok() {
                verify(&record).await?;
                if let Ok(c) = Cdp::connect(&record.endpoint).await {
                    let _ = c
                        .send_timeout("Browser.close", json!({}), Duration::from_secs(3))
                        .await;
                }
                for _ in 0..60 {
                    if process_info(record.pid).await.is_err() {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
                if let Ok((start, command)) = process_info(record.pid).await {
                    if start != record.start_time || !argv_matches(&command, &record) {
                        bail!("Process changed during shutdown; refusing to terminate");
                    }
                    unsafe {
                        libc::kill(record.pid as i32, libc::SIGTERM);
                    }
                    for _ in 0..60 {
                        if process_info(record.pid).await.is_err() {
                            break;
                        }
                        tokio::time::sleep(Duration::from_millis(100)).await;
                    }
                    if process_info(record.pid).await.is_ok() {
                        bail!("Chrome chưa thoát; hãy đóng cửa sổ của tài khoản rồi thử lại");
                    }
                }
            }
            self.browsers.lock().await.remove(id);
            let _ = fs::remove_file(self.record_path(id));
        }
        Ok(())
    }
    pub async fn close_all(&self) -> Result<()> {
        for record in self.records().await {
            self.close(&record.account_id).await?;
        }
        Ok(())
    }
    pub async fn close_idle(&self, seconds: u64) -> Result<usize> {
        self.close_idle_except(seconds, &[]).await
    }
    pub async fn close_idle_except(
        &self,
        seconds: u64,
        pending_accounts: &[String],
    ) -> Result<usize> {
        let ids: Vec<_> = self
            .browsers
            .lock()
            .await
            .iter()
            .filter(|(id, b)| {
                !pending_accounts.contains(id)
                    && !b.record.manual_hold
                    && b.pins == 0
                    && b.last_used.elapsed() >= Duration::from_secs(seconds)
            })
            .map(|(id, _)| id.clone())
            .collect();
        let mut n = 0;
        for id in ids {
            let _l = self.launch_lock.lock().await;
            let idle = self.browsers.lock().await.get(&id).is_some_and(|b| {
                !b.record.manual_hold
                    && b.pins == 0
                    && b.last_used.elapsed() >= Duration::from_secs(seconds)
            });
            if idle {
                self.close(&id).await?;
                n += 1;
            }
        }
        Ok(n)
    }
    pub async fn delete_profile(&self, id: &str) -> Result<()> {
        if !valid_id(id) {
            bail!("Invalid profile ID");
        }
        self.close(id).await?;
        for urban in [false, true] {
            let p = profile_path(&self.root, id, urban);
            if p.exists() {
                for name in ["SingletonLock", "SingletonCookie", "SingletonSocket"] {
                    let _ = fs::remove_file(p.join(name));
                }
                if let (Some(parent), Ok(target)) = (p.parent(), p.canonicalize()) {
                    if parent.canonicalize().ok().as_deref() == target.parent() {
                        fs::remove_dir_all(target)?;
                    }
                }
            }
        }
        let _ = fs::remove_file(self.record_path(id));
        Ok(())
    }
}
pub fn is_muse_url(s: &str) -> bool {
    url::Url::parse(s).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host_str()
                .is_some_and(|h| h == "muse.ai" || h.ends_with(".muse.ai"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn pending_workflow_survives_idle_without_holding_a_worker_slot() {
        let tmp = tempfile::tempdir().unwrap();
        let manager = BrowserManager::new(tmp.path().into());
        let record: BrowserRecord = serde_json::from_value(json!({"account_id":"pending","pid":0,"start_time":"","executable":"/unused","profile":"/unused","port":1,"endpoint":"ws://127.0.0.1:1"})).unwrap();
        manager.browsers.lock().await.insert(
            "pending".into(),
            Browser {
                record,
                last_used: Instant::now(),
                pins: 0,
                _proxy_server: None,
                proxy: None,
            },
        );
        assert_eq!(
            manager
                .close_idle_except(0, &["pending".into()])
                .await
                .unwrap(),
            0
        );
        assert_eq!(manager.browsers.lock().await.len(), 1);
    }
    #[tokio::test]
    async fn saved_visibility_is_loaded_before_browser_work() {
        let tmp = tempfile::tempdir().unwrap();
        atomic_json(
            &tmp.path().join("settings.json"),
            &json!({"showChromeWindow":false}),
        )
        .unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        assert!(
            !app.browsers.preferred_visible(true),
            "stale callers must not override the saved hidden preference"
        );
        app.browsers.visibility(true).await.unwrap();
        assert!(app.browsers.preferred_visible(false));
        app.browsers.visibility(false).await.unwrap();
        assert!(!app.browsers.preferred_visible(true));
    }
    #[test]
    fn urban_profiles_and_legacy_records_are_compatible() {
        let root = std::path::Path::new("/tmp/muse-profile-test");
        assert_eq!(
            profile_path(root, "acc_a", false),
            root.join("chrome-profiles/acc_a")
        );
        assert_eq!(
            profile_path(root, "acc_a", true),
            root.join("chrome-urban-profiles/acc_a")
        );
        let record: BrowserRecord = serde_json::from_value(json!({"account_id":"acc_a","pid":1,"start_time":"","executable":"/chrome","profile":"/tmp/a","port":1,"endpoint":"ws://127.0.0.1:1"})).unwrap();
        assert!(!record.urban && !record.manual_hold && !record.headless);
    }
    #[test]
    fn ownership_requires_exact_profile() {
        let r = BrowserRecord {
            account_id: "a".into(),
            pid: 1,
            start_time: "".into(),
            executable: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome".into(),
            profile: "/tmp/profiles/a".into(),
            port: 1,
            endpoint: "".into(),
            proxy: None,
            urban: false,
            manual_hold: false,
            headless: false,
        };
        let cmd = format!(
            "{} --remote-debugging-port=0 --user-data-dir={}",
            r.executable,
            r.profile.display()
        );
        assert!(argv_matches(&cmd, &r));
        assert!(!argv_matches(&(cmd + "b"), &r));
        assert!(!is_muse_url("https://muse.ai.evil.com"));
    }
}
