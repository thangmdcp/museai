pub mod affiliate;
pub mod api;
pub mod brief;
pub mod browser;
pub mod cdp;
pub mod consistency;
pub mod controlled;
pub mod creative;
pub mod creative_ai;
pub mod dialogue;
pub mod engine;
pub mod proxy;
pub mod speech;
pub mod store;

use anyhow::Result;
use serde_json::{json, Value};
use std::{collections::HashMap, path::PathBuf, sync::Arc};
use tokio::sync::{broadcast, Mutex, Notify, RwLock, Semaphore};
use tokio_util::sync::CancellationToken;

pub type Shared = Arc<App>;

pub struct App {
    _data_lock: std::fs::File,
    pub store: Mutex<store::Store>,
    pub browsers: browser::BrowserManager,
    pub chrome_control: Mutex<()>,
    pub permits: RwLock<Arc<Semaphore>>,
    pub account_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    pub cancellations: Mutex<HashMap<String, CancellationToken>>,
    pub updates: broadcast::Sender<Value>,
    pub changed: Notify,
    pub shutdown: CancellationToken,
    pub base_url: RwLock<String>,
    pub admin_token: String,
    pub logs: Mutex<Vec<Value>>,
    pub export_directory: Mutex<Option<PathBuf>>,
    pub client: reqwest::Client,
}

impl App {
    pub async fn new(data_dir: PathBuf) -> Result<Shared> {
        use std::os::{fd::AsRawFd, unix::fs::OpenOptionsExt};
        store::private_dir(&data_dir)?;
        let data_lock = std::fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .mode(0o600)
            .open(data_dir.join("session.lock"))?;
        if unsafe { libc::flock(data_lock.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
            anyhow::bail!(
                "Muse Studio Mac đang dùng thư mục dữ liệu này. Hãy mở cửa sổ app đang chạy."
            );
        }
        let store = store::Store::open(data_dir.clone())?;
        let concurrency = store.settings["maxConcurrency"].as_u64().unwrap_or(2) as usize;
        let browsers = browser::BrowserManager::new(data_dir);
        browsers.set_visibility_preference(store.settings["showChromeWindow"] != false);
        let (updates, _) = broadcast::channel(256);
        Ok(Arc::new(Self {
            _data_lock: data_lock,
            store: Mutex::new(store),
            browsers,
            chrome_control: Mutex::new(()),
            permits: RwLock::new(Arc::new(Semaphore::new(concurrency))),
            account_locks: Mutex::new(HashMap::new()),
            cancellations: Mutex::new(HashMap::new()),
            updates,
            changed: Notify::new(),
            shutdown: CancellationToken::new(),
            base_url: RwLock::new(String::new()),
            admin_token: format!(
                "{}{}",
                uuid::Uuid::new_v4().simple(),
                uuid::Uuid::new_v4().simple()
            ),
            logs: Mutex::new(Vec::new()),
            export_directory: Mutex::new(None),
            client: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(50))
                .redirect(reqwest::redirect::Policy::none())
                .build()?,
        }))
    }

    pub async fn account_lock(&self, id: &str) -> Arc<Mutex<()>> {
        self.account_locks
            .lock()
            .await
            .entry(id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    pub async fn log(&self, message: impl Into<String>, level: &str) {
        let entry = json!({"time": chrono::Utc::now().to_rfc3339(), "level":level, "message":message.into()});
        let mut logs = self.logs.lock().await;
        logs.push(entry.clone());
        if logs.len() > 300 {
            logs.remove(0);
        }
        let _ = self.updates.send(json!({"type":"log", "entry":entry}));
    }

    pub async fn task_update(&self, id: &str, patch: Value) -> Result<Value> {
        let task = self.store.lock().await.update_task(id, patch)?;
        let _ = self
            .updates
            .send(json!({"type":"task", "task":store::Store::public_task(&task)}));
        self.changed.notify_waiters();
        Ok(task)
    }

    pub async fn busy(&self) -> bool {
        self.store.lock().await.tasks.iter().any(store::is_pending)
    }

    pub async fn stop(self: &Arc<Self>) -> Result<()> {
        self.shutdown.cancel();
        self.browsers.cancel_logins().await;
        for token in self.cancellations.lock().await.values() {
            token.cancel();
        }
        // Wait for worker RAII guards before closing their browsers.
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(8);
        while !self.cancellations.lock().await.is_empty() && tokio::time::Instant::now() < deadline
        {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        self.browsers.close_all().await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn data_directory_is_locked_until_owner_exits() {
        let directory = tempfile::tempdir().unwrap();
        let first = super::App::new(directory.path().into()).await.unwrap();
        assert!(super::App::new(directory.path().into()).await.is_err());
        drop(first);
        assert!(super::App::new(directory.path().into()).await.is_ok());
    }
}
