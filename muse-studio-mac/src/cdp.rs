use anyhow::{anyhow, bail, Context, Result};
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};
use tokio::{net::TcpStream, sync::Mutex};
use tokio_tungstenite::{
    tungstenite::{protocol::WebSocketConfig, Message},
    MaybeTlsStream, WebSocketStream,
};

/// One sequential command stream per connection. CDP events are consumed while
/// awaiting replies; every command and navigation has a bounded wait.
pub struct Cdp {
    ws: Mutex<WebSocketStream<MaybeTlsStream<TcpStream>>>,
    next: AtomicU64,
}
impl Cdp {
    pub async fn connect(endpoint: &str) -> Result<Self> {
        let u = url::Url::parse(endpoint)?;
        if u.scheme() != "ws" || u.host_str() != Some("127.0.0.1") || u.port().is_none() {
            bail!("CDP endpoint must be loopback WebSocket");
        }
        let mut cfg = WebSocketConfig::default();
        cfg.max_message_size = Some(8 * 1024 * 1024);
        cfg.max_frame_size = Some(8 * 1024 * 1024);
        let (ws, _) = tokio::time::timeout(
            Duration::from_secs(5),
            tokio_tungstenite::connect_async_with_config(endpoint, Some(cfg), false),
        )
        .await
        .context("CDP connect timeout")??;
        Ok(Self {
            ws: Mutex::new(ws),
            next: AtomicU64::new(1),
        })
    }
    pub async fn send(&self, method: &str, params: Value) -> Result<Value> {
        self.send_timeout(method, params, Duration::from_secs(20))
            .await
    }
    pub async fn send_timeout(
        &self,
        method: &str,
        params: Value,
        limit: Duration,
    ) -> Result<Value> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        tokio::time::timeout(limit, async {
            let mut ws = self.ws.lock().await;
            ws.send(Message::Text(
                json!({"id":id,"method":method,"params":params})
                    .to_string()
                    .into(),
            ))
            .await?;
            while let Some(message) = ws.next().await {
                match message? {
                    Message::Text(s) => {
                        let value: Value = serde_json::from_str(&s)?;
                        if value["id"].as_u64() == Some(id) {
                            if let Some(e) = value.get("error") {
                                bail!("CDP {method}: {}", e["message"]);
                            }
                            return Ok(value["result"].clone());
                        }
                    }
                    Message::Ping(p) => ws.send(Message::Pong(p)).await?,
                    Message::Close(_) => bail!("Chrome CDP connection closed"),
                    _ => {}
                }
            }
            Err(anyhow!("Chrome CDP disconnected"))
        })
        .await
        .with_context(|| format!("CDP {method} timed out"))?
    }
    pub async fn eval(&self, script: &str) -> Result<Value> {
        let r=self.send_timeout("Runtime.evaluate",json!({"expression":script,"awaitPromise":true,"returnByValue":true,"userGesture":true}),Duration::from_secs(45)).await?;
        if let Some(e) = r.get("exceptionDetails") {
            let desc = e["exception"]["description"]
                .as_str()
                .or_else(|| e["exception"]["value"].as_str())
                .and_then(|s| s.lines().next())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            match desc {
                Some(d) => bail!("Muse page script failed: {d}"),
                None => bail!("Muse page script failed: {}", e["text"]),
            }
        }
        Ok(r["result"]["value"].clone())
    }
}

pub async fn targets(port: u16) -> Result<Vec<Value>> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .no_proxy()
        .build()?;
    Ok(client
        .get(format!("http://127.0.0.1:{port}/json/list"))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?)
}
pub async fn browser_endpoint(port: u16) -> Result<String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .no_proxy()
        .build()?;
    let r: Value = client
        .get(format!("http://127.0.0.1:{port}/json/version"))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    r["webSocketDebuggerUrl"]
        .as_str()
        .map(str::to_string)
        .context("Missing browser WebSocket endpoint")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn rejects_remote_debugger() {
        assert!(Cdp::connect("ws://example.com:9222/devtools/page/x")
            .await
            .is_err());
    }
    #[tokio::test]
    async fn correlates_responses_ignores_events_and_bounds_wait() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
            let msg = ws.next().await.unwrap().unwrap();
            let v: Value = serde_json::from_str(msg.to_text().unwrap()).unwrap();
            ws.send(Message::Text(
                json!({"method":"Page.event","params":{}})
                    .to_string()
                    .into(),
            ))
            .await
            .unwrap();
            ws.send(Message::Text(
                json!({"id":v["id"],"result":{"result":{"value":"ok"}}})
                    .to_string()
                    .into(),
            ))
            .await
            .unwrap();
            let _ = ws.next().await;
            tokio::time::sleep(Duration::from_secs(1)).await;
        });
        let c = Cdp::connect(&format!("ws://127.0.0.1:{port}/page"))
            .await
            .unwrap();
        assert_eq!(c.eval("1").await.unwrap(), "ok");
        assert!(c
            .send_timeout("NoReply", json!({}), Duration::from_millis(20))
            .await
            .is_err());
    }
}
