use anyhow::{Context, Result};
use base64::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::oneshot,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParsedProxy {
    pub id: String,
    pub raw: String,
    pub protocol: String,
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
    pub label: String,
}

impl ParsedProxy {
    pub fn parse(line: &str) -> Option<Self> {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with("//") {
            return None;
        }

        // Case 1: Standard URL (http://user:pass@host:port or socks5://...)
        if trimmed.starts_with("http://")
            || trimmed.starts_with("https://")
            || trimmed.starts_with("socks5://")
            || trimmed.starts_with("socks5h://")
        {
            if let Ok(u) = url::Url::parse(trimmed) {
                let host = u.host_str()?.to_string();
                let port = u.port().unwrap_or(if u.scheme().starts_with("socks") {
                    1080
                } else {
                    8080
                });
                let username = if !u.username().is_empty() {
                    Some(u.username().to_string())
                } else {
                    None
                };
                let password = u.password().map(|p| p.to_string());
                let protocol = if u.scheme().starts_with("socks") {
                    "socks5".to_string()
                } else {
                    "http".to_string()
                };
                let id = format!("prx_{}", uuid::Uuid::new_v4().simple());
                let label = format!("{}:{} ({})", host, port, protocol);
                return Some(Self {
                    id,
                    raw: trimmed.to_string(),
                    protocol,
                    host,
                    port,
                    username,
                    password,
                    label,
                });
            }
        }

        // Case 2: user:pass@host:port
        if let Some(at_idx) = trimmed.find('@') {
            let user_pass = &trimmed[..at_idx];
            let host_port = &trimmed[at_idx + 1..];
            let up_parts: Vec<&str> = user_pass.splitn(2, ':').collect();
            let hp_parts: Vec<&str> = host_port.splitn(2, ':').collect();
            if hp_parts.len() == 2 {
                if let Ok(port) = hp_parts[1].parse::<u16>() {
                    let host = hp_parts[0].trim().to_string();
                    let username = Some(up_parts[0].trim().to_string());
                    let password = if up_parts.len() > 1 {
                        Some(up_parts[1].trim().to_string())
                    } else {
                        None
                    };
                    let protocol = "http".to_string();
                    let id = format!("prx_{}", uuid::Uuid::new_v4().simple());
                    let label = format!("{}:{} ({})", host, port, protocol);
                    return Some(Self {
                        id,
                        raw: trimmed.to_string(),
                        protocol,
                        host,
                        port,
                        username,
                        password,
                        label,
                    });
                }
            }
        }

        // Case 3: Delimited by ':' or whitespace/commas
        let clean = trimmed.replace([';', ',', '\t'], ":");
        let parts: Vec<&str> = clean
            .split(':')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        match parts.len() {
            2 => {
                // host:port
                if let Ok(port) = parts[1].parse::<u16>() {
                    let host = parts[0].to_string();
                    let protocol = "http".to_string();
                    let id = format!("prx_{}", uuid::Uuid::new_v4().simple());
                    let label = format!("{}:{} ({})", host, port, protocol);
                    return Some(Self {
                        id,
                        raw: trimmed.to_string(),
                        protocol,
                        host,
                        port,
                        username: None,
                        password: None,
                        label,
                    });
                }
            }
            4 => {
                // Could be host:port:user:pass OR user:pass:host:port
                if let Ok(port) = parts[1].parse::<u16>() {
                    // host:port:user:pass
                    let host = parts[0].to_string();
                    let username = Some(parts[2].to_string());
                    let password = Some(parts[3].to_string());
                    let protocol = "http".to_string();
                    let id = format!("prx_{}", uuid::Uuid::new_v4().simple());
                    let label = format!("{}:{} ({})", host, port, protocol);
                    return Some(Self {
                        id,
                        raw: trimmed.to_string(),
                        protocol,
                        host,
                        port,
                        username,
                        password,
                        label,
                    });
                } else if let Ok(port) = parts[3].parse::<u16>() {
                    // user:pass:host:port
                    let username = Some(parts[0].to_string());
                    let password = Some(parts[1].to_string());
                    let host = parts[2].to_string();
                    let protocol = "http".to_string();
                    let id = format!("prx_{}", uuid::Uuid::new_v4().simple());
                    let label = format!("{}:{} ({})", host, port, protocol);
                    return Some(Self {
                        id,
                        raw: trimmed.to_string(),
                        protocol,
                        host,
                        port,
                        username,
                        password,
                        label,
                    });
                }
            }
            _ => {}
        }

        None
    }

    pub fn to_value(&self) -> Value {
        json!({
            "id": self.id,
            "raw": self.raw,
            "protocol": self.protocol,
            "host": self.host,
            "port": self.port,
            "username": self.username,
            "password": self.password,
            "label": self.label,
        })
    }

    pub fn from_value(v: &Value) -> Option<Self> {
        let raw = v.get("raw")?.as_str()?;
        let mut p = Self::parse(raw)?;
        if let Some(id) = v.get("id").and_then(|i| i.as_str()) {
            p.id = id.to_string();
        }
        if let Some(lbl) = v.get("label").and_then(|l| l.as_str()) {
            p.label = lbl.to_string();
        }
        Some(p)
    }

    pub fn basic_auth_header(&self) -> Option<String> {
        if let (Some(u), Some(p)) = (&self.username, &self.password) {
            let credentials = format!("{}:{}", u, p);
            let encoded = BASE64_STANDARD.encode(credentials.as_bytes());
            Some(format!("Basic {}", encoded))
        } else {
            None
        }
    }
}

/// Lightweight local forwarder server for proxies that require HTTP basic auth.
/// Chrome connects locally to `127.0.0.1:local_port` with no auth,
/// and this server transparently injects `Proxy-Authorization` into upstream requests.
pub struct LocalProxyServer {
    pub local_port: u16,
    _shutdown_tx: Option<oneshot::Sender<()>>,
}

impl LocalProxyServer {
    pub async fn start(proxy: &ParsedProxy) -> Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .context("Không thể bind cổng proxy cục bộ")?;
        let local_port = listener.local_addr()?.port();
        let (shutdown_tx, mut shutdown_rx) = oneshot::channel();

        let upstream_host = proxy.host.clone();
        let upstream_port = proxy.port;
        let auth_header = proxy.basic_auth_header();

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut shutdown_rx => {
                        break;
                    }
                    accept_res = listener.accept() => {
                        match accept_res {
                            Ok((client_stream, _)) => {
                                let u_host = upstream_host.clone();
                                let u_port = upstream_port;
                                let a_hdr = auth_header.clone();
                                tokio::spawn(async move {
                                    let _ = handle_proxy_client(client_stream, u_host, u_port, a_hdr).await;
                                });
                            }
                            Err(_) => break,
                        }
                    }
                }
            }
        });

        Ok(Self {
            local_port,
            _shutdown_tx: Some(shutdown_tx),
        })
    }
}

async fn handle_proxy_client(
    mut client: TcpStream,
    upstream_host: String,
    upstream_port: u16,
    auth_header: Option<String>,
) -> Result<()> {
    let mut buf = [0u8; 4096];
    let n = client.read(&mut buf).await?;
    if n == 0 {
        return Ok(());
    }

    let req_str = String::from_utf8_lossy(&buf[..n]);
    let mut lines = req_str.lines();
    let first_line = lines.next().unwrap_or("");
    let parts: Vec<&str> = first_line.split_whitespace().collect();

    if parts.is_empty() {
        return Ok(());
    }

    // Connect to upstream proxy
    let upstream_addr = format!("{}:{}", upstream_host, upstream_port);
    let mut upstream =
        match tokio::time::timeout(Duration::from_secs(10), TcpStream::connect(&upstream_addr))
            .await
        {
            Ok(Ok(stream)) => stream,
            _ => {
                let _ = client
                    .write_all(b"HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n")
                    .await;
                return Ok(());
            }
        };

    if parts[0].eq_ignore_ascii_case("CONNECT") {
        // HTTPS Tunneling:
        // parts[1] is target host:port, e.g. "muse.ai:443"
        let target = if parts.len() > 1 { parts[1] } else { "" };
        let mut connect_req = format!("CONNECT {} HTTP/1.1\r\nHost: {}\r\n", target, target);
        if let Some(auth) = &auth_header {
            connect_req.push_str(&format!("Proxy-Authorization: {}\r\n", auth));
        }
        connect_req.push_str("Proxy-Connection: Keep-Alive\r\n\r\n");

        upstream.write_all(connect_req.as_bytes()).await?;

        // Read response from upstream proxy (e.g. HTTP/1.1 200 Connection established)
        let mut resp_buf = [0u8; 2048];
        let resp_n = upstream.read(&mut resp_buf).await?;
        let resp_str = String::from_utf8_lossy(&resp_buf[..resp_n]);

        if resp_str.contains(" 200 ")
            || resp_str.starts_with("HTTP/1.1 200")
            || resp_str.starts_with("HTTP/1.0 200")
        {
            client
                .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                .await?;
            let _ = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
        } else {
            // Forward error response (e.g. 407 Proxy Authentication Required)
            client.write_all(&resp_buf[..resp_n]).await?;
        }
    } else {
        // Plain HTTP Request:
        // Inject Proxy-Authorization if missing
        let mut modified = Vec::new();
        for line in req_str.split("\r\n") {
            if line.is_empty() {
                if let Some(auth) = &auth_header {
                    modified
                        .extend_from_slice(format!("Proxy-Authorization: {}\r\n", auth).as_bytes());
                }
                modified.extend_from_slice(b"\r\n");
                break;
            } else if !line
                .to_ascii_lowercase()
                .starts_with("proxy-authorization:")
            {
                modified.extend_from_slice(line.as_bytes());
                modified.extend_from_slice(b"\r\n");
            }
        }

        upstream.write_all(&modified).await?;
        let _ = tokio::io::copy_bidirectional(&mut client, &mut upstream).await;
    }

    Ok(())
}

/// Check connection and get public IP through proxy
pub async fn check_proxy(proxy: &ParsedProxy) -> Result<Value> {
    let start = std::time::Instant::now();
    let proxy_url = if let (Some(u), Some(p)) = (&proxy.username, &proxy.password) {
        format!(
            "{}://{}:{}@{}:{}",
            proxy.protocol, u, p, proxy.host, proxy.port
        )
    } else {
        format!("{}://{}:{}", proxy.protocol, proxy.host, proxy.port)
    };

    let req_proxy = reqwest::Proxy::all(&proxy_url).context("Định dạng URL proxy không hợp lệ")?;
    let client = reqwest::Client::builder()
        .proxy(req_proxy)
        .timeout(Duration::from_secs(8))
        .build()?;

    let resp = client
        .get("http://ip-api.com/json")
        .send()
        .await
        .context("Không kết nối được tới proxy hoặc proxy bị timeout")?;

    let latency = start.elapsed().as_millis();
    let body: Value = resp.json().await.unwrap_or(json!({}));
    let ip = body.get("query").and_then(|v| v.as_str()).unwrap_or("");
    let country = body
        .get("country")
        .and_then(|v| v.as_str())
        .unwrap_or("Không rõ");
    let country_code = body
        .get("countryCode")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let city = body.get("city").and_then(|v| v.as_str()).unwrap_or("");

    Ok(json!({
        "ok": true,
        "ip": ip,
        "country": country,
        "country_code": country_code,
        "city": city,
        "latency_ms": latency,
        "proxy_id": proxy.id,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_various_proxy_formats() {
        // 1. host:port
        let p1 = ParsedProxy::parse("198.51.100.1:8080").unwrap();
        assert_eq!(p1.host, "198.51.100.1");
        assert_eq!(p1.port, 8080);
        assert!(p1.username.is_none());

        // 2. host:port:user:pass
        let p2 = ParsedProxy::parse("198.51.100.1:8080:thang:secret123").unwrap();
        assert_eq!(p2.host, "198.51.100.1");
        assert_eq!(p2.port, 8080);
        assert_eq!(p2.username.as_deref(), Some("thang"));
        assert_eq!(p2.password.as_deref(), Some("secret123"));

        // 3. user:pass:host:port
        let p3 = ParsedProxy::parse("thang:secret123:198.51.100.1:8080").unwrap();
        assert_eq!(p3.host, "198.51.100.1");
        assert_eq!(p3.port, 8080);
        assert_eq!(p3.username.as_deref(), Some("thang"));
        assert_eq!(p3.password.as_deref(), Some("secret123"));

        // 4. http://user:pass@host:port
        let p4 = ParsedProxy::parse("http://myuser:mypass@192.168.1.1:9090").unwrap();
        assert_eq!(p4.host, "192.168.1.1");
        assert_eq!(p4.port, 9090);
        assert_eq!(p4.username.as_deref(), Some("myuser"));
        assert_eq!(p4.password.as_deref(), Some("mypass"));

        // 5. socks5://user:pass@host:port
        let p5 = ParsedProxy::parse("socks5://suser:spass@10.0.0.1:1080").unwrap();
        assert_eq!(p5.protocol, "socks5");
        assert_eq!(p5.host, "10.0.0.1");
        assert_eq!(p5.port, 1080);

        // 6. Comments and blank
        assert!(ParsedProxy::parse("").is_none());
        assert!(ParsedProxy::parse("# This is a comment").is_none());
        assert!(ParsedProxy::parse("   \n").is_none());
    }

    #[tokio::test]
    #[ignore = "Requires MUSE_LIVE_PROXY env var (host:port:user:pass) and network"]
    async fn test_local_proxy_server_live() {
        let raw = std::env::var("MUSE_LIVE_PROXY")
            .expect("Set MUSE_LIVE_PROXY=host:port:user:pass to run live proxy check");
        let parsed = ParsedProxy::parse(&raw).unwrap();
        let expected_ip = parsed.host.clone();
        let server = LocalProxyServer::start(&parsed).await.unwrap();
        let local_port = server.local_port;

        let proxy = reqwest::Proxy::all(format!("http://127.0.0.1:{local_port}")).unwrap();
        let client = reqwest::Client::builder().proxy(proxy).build().unwrap();
        let res: Value = client
            .get("https://api.ipify.org?format=json")
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(res["ip"], expected_ip);
    }
}
