use crate::{
    engine,
    store::{self, id, now, text, Store},
    Shared,
};
use anyhow::{bail, Context, Result};
use axum::{
    body::Body,
    extract::{DefaultBodyLimit, State},
    http::{header, Request, StatusCode},
    response::{
        sse::{Event, Sse},
        IntoResponse, Response,
    },
    Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sha2::Sha256;
use std::{collections::HashMap, convert::Infallible, io::Write, sync::Arc, time::Duration};
use subtle::ConstantTimeEq;
use tokio::{
    io::{AsyncReadExt, AsyncSeekExt},
    net::TcpListener,
};
use tokio_util::io::ReaderStream;

pub fn token_eq(a: &str, b: &str) -> bool {
    a.len() == b.len() && bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}
pub fn media_signature(app: &Shared, name: &str, expires: i64) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(app.admin_token.as_bytes()).expect("HMAC key");
    mac.update(format!("{name}\n{expires}").as_bytes());
    format!("{:x}", mac.finalize().into_bytes())
}
pub async fn signed_url(app: &Shared, path: &str) -> String {
    if let Some(rest) = path.strip_prefix("/admin/kol-image/") {
        let key = rest.split('?').next().unwrap_or(rest);
        let decoded = percent_encoding::percent_decode_str(key)
            .decode_utf8_lossy()
            .into_owned();
        let expires = now() + 86400;
        let signature = media_signature(app, &format!("kol:{decoded}"), expires);
        let encoded =
            percent_encoding::utf8_percent_encode(&decoded, percent_encoding::NON_ALPHANUMERIC);
        return format!(
            "{}/admin/kol-image/{encoded}?expires={expires}&signature={signature}",
            app.base_url.read().await
        );
    }
    let clean = path
        .trim_start_matches("/v1/media/")
        .trim_start_matches("/admin/media/")
        .trim_start_matches("media/");
    let name = percent_encoding::percent_decode_str(clean)
        .decode_utf8_lossy()
        .into_owned();
    let expires = now() + 86400;
    let signature = media_signature(app, &name, expires);
    let encoded = percent_encoding::utf8_percent_encode(&name, percent_encoding::NON_ALPHANUMERIC);
    format!(
        "{}/v1/media/{encoded}?expires={expires}&signature={signature}",
        app.base_url.read().await
    )
}
pub async fn sign_media(app: &Shared, mut value: Value) -> Value {
    // Walk iteratively to collect replacements without recursive async futures.
    fn paths(v: &Value, path: Vec<String>, out: &mut Vec<(Vec<String>, String)>) {
        match v {
            Value::String(s)
                if s.starts_with("/v1/media/")
                    || s.starts_with("/admin/media/")
                    || s.starts_with("/admin/kol-image/") =>
            {
                out.push((path, s.clone()))
            }
            Value::String(s) => {
                if let Ok(u) = url::Url::parse(s) {
                    if u.host_str() == Some("127.0.0.1")
                        && (u.path().starts_with("/v1/media/")
                            || u.path().starts_with("/admin/media/")
                            || u.path().starts_with("/admin/kol-image/"))
                    {
                        out.push((path, u.path().into()));
                    }
                }
            }
            Value::Object(o) => {
                for (k, v) in o {
                    let mut p = path.clone();
                    p.push(k.clone());
                    paths(v, p, out)
                }
            }
            Value::Array(a) => {
                for (i, v) in a.iter().enumerate() {
                    let mut p = path.clone();
                    p.push(i.to_string());
                    paths(v, p, out)
                }
            }
            _ => {}
        }
    }
    let mut found = vec![];
    paths(&value, vec![], &mut found);
    for (path, s) in found {
        let replacement = json!(signed_url(app, &s).await);
        let mut target = &mut value;
        for key in path {
            target = if target.is_array() {
                &mut target[key.parse::<usize>().unwrap()]
            } else {
                &mut target[&key]
            };
        }
        *target = replacement;
    }
    value
}
pub async fn start(app: Shared, port: u16) -> Result<(u16, tokio::task::JoinHandle<()>)> {
    let listener = match TcpListener::bind(("127.0.0.1", port)).await {
        Ok(l) => l,
        Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
            TcpListener::bind(("127.0.0.1", 0)).await?
        }
        Err(e) => return Err(e.into()),
    };
    let port = listener.local_addr()?.port();
    *app.base_url.write().await = format!("http://127.0.0.1:{port}");
    let router = router(app.clone());
    let stop = app.shutdown.clone();
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(stop.cancelled_owned())
            .await;
    });
    Ok((port, handle))
}
pub fn router(app: Shared) -> Router {
    Router::new()
        .fallback(http)
        .layer(DefaultBodyLimit::max(250 * 1024 * 1024))
        .with_state(app)
}
fn error(status: StatusCode, message: impl ToString) -> Response {
    (
        status,
        axum::Json(json!({"ok":false,"error":{"message":message.to_string(),"type":"api_error"}})),
    )
        .into_response()
}
fn bearer(req: &Request<Body>) -> &str {
    req.headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .unwrap_or("")
}
async fn http(State(app): State<Shared>, req: Request<Body>) -> Response {
    let response = http_inner(app, req).await;
    let mut response = match response {
        Ok(r) => r,
        Err(e) => error(StatusCode::BAD_REQUEST, e),
    };
    for(name,value)in [("x-content-type-options","nosniff"),("x-frame-options","DENY"),("referrer-policy","no-referrer"),("content-security-policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")]{response.headers_mut().insert(header::HeaderName::from_static(name),header::HeaderValue::from_static(value));}
    if !response.headers().contains_key(header::CACHE_CONTROL) {
        response.headers_mut().insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-store"));
    }
    response
}
async fn http_inner(app: Shared, req: Request<Body>) -> Result<Response> {
    let expected = app
        .base_url
        .read()
        .await
        .trim_start_matches("http://")
        .to_string();
    if req
        .headers()
        .get(header::HOST)
        .and_then(|s| s.to_str().ok())
        != Some(&expected)
    {
        return Ok(error(StatusCode::FORBIDDEN, "Invalid host"));
    }
    let method = req.method().as_str().to_string();
    let path = req.uri().path().to_string();
    let query = req.uri().query().unwrap_or("").to_string();
    let params: HashMap<String, String> = url::form_urlencoded::parse(query.as_bytes())
        .into_owned()
        .collect();
    let key = app.store.lock().await.settings["apiKey"]
        .as_str()
        .unwrap_or("")
        .to_string();
    let cookie = req
        .headers()
        .get(header::COOKIE)
        .and_then(|s| s.to_str().ok())
        .unwrap_or("")
        .split(';')
        .filter_map(|s| s.trim().split_once('='))
        .find(|(k, _)| *k == "muse_admin")
        .map(|(_, v)| v)
        .unwrap_or("");
    let admin = token_eq(bearer(&req), &app.admin_token) || token_eq(cookie, &app.admin_token);
    let api = !key.is_empty() && token_eq(bearer(&req), &key);
    let origin = req
        .headers()
        .get(header::ORIGIN)
        .and_then(|s| s.to_str().ok())
        .unwrap_or("")
        .to_string();
    let extension = origin
        .strip_prefix("chrome-extension://")
        .is_some_and(|s| s.len() == 32 && s.bytes().all(|b| (b'a'..=b'p').contains(&b)));
    if method == "OPTIONS" {
        if path != "/admin/accounts" || !extension {
            return Ok(error(StatusCode::FORBIDDEN, "Cross-origin access denied"));
        }
        let mut r = StatusCode::NO_CONTENT.into_response();
        r.headers_mut()
            .insert("access-control-allow-origin", origin.parse()?);
        r.headers_mut().insert(
            "access-control-allow-headers",
            "Authorization, Content-Type".parse()?,
        );
        r.headers_mut()
            .insert("access-control-allow-methods", "POST, OPTIONS".parse()?);
        return Ok(r);
    }
    let extension_import = path == "/admin/accounts" && method == "POST" && api && extension;
    let native_media = (path.starts_with("/v1/media/")
        || path.starts_with("/admin/media/")
        || path.starts_with("/admin/kol-image/"))
        && ["GET", "HEAD"].contains(&method.as_str())
        && ["tauri://localhost", "http://tauri.localhost", "null"].contains(&origin.as_str());
    if !origin.is_empty()
        && origin != *app.base_url.read().await
        && !extension_import
        && !native_media
    {
        return Ok(error(StatusCode::FORBIDDEN, "Cross-origin access denied"));
    }
    if path == "/auth/login" && method == "POST" {
        let bytes = axum::body::to_bytes(req.into_body(), 4096).await?;
        let data: HashMap<String, String> =
            url::form_urlencoded::parse(&bytes).into_owned().collect();
        if !data
            .get("token")
            .is_some_and(|t| token_eq(t, &app.admin_token))
        {
            return Ok(error(StatusCode::UNAUTHORIZED, "Invalid admin token"));
        }
        let mut r = StatusCode::SEE_OTHER.into_response();
        r.headers_mut().insert(header::LOCATION, "/".parse()?);
        r.headers_mut().insert(
            header::SET_COOKIE,
            format!(
                "muse_admin={}; HttpOnly; SameSite=Strict; Path=/",
                app.admin_token
            )
            .parse()?,
        );
        return Ok(r);
    }
    if method == "GET" && ["/", "/admin", "/index.html"].contains(&path.as_str()) && !admin {
        return Ok(axum::response::Html("<!doctype html><meta charset=utf-8><title>Muse Studio Mac</title><h1>Muse Studio Mac</h1><form action=/auth/login method=post><label>Admin token <input type=password name=token required></label><button>Đăng nhập</button></form>").into_response());
    }
    if (path.starts_with("/v1/media/") || path.starts_with("/admin/media/"))
        && (method == "GET" || method == "HEAD")
    {
        let raw_name = if path.starts_with("/admin/media/") {
            path.trim_start_matches("/admin/media/")
        } else {
            path.trim_start_matches("/v1/media/")
        };
        let name = percent_encoding::percent_decode_str(raw_name)
            .decode_utf8()?
            .into_owned();
        let signed = params
            .get("expires")
            .and_then(|s| s.parse::<i64>().ok())
            .zip(params.get("signature"))
            .is_some_and(|(exp, sig)| {
                exp >= now()
                    && exp <= now() + 86400
                    && token_eq(sig, &media_signature(&app, &name, exp))
            });
        if !admin && !api && !signed {
            return Ok(error(StatusCode::UNAUTHORIZED, "Authentication required"));
        }
        let mut response = serve_media(
            &app,
            &name,
            req.headers()
                .get(header::RANGE)
                .and_then(|v| v.to_str().ok()),
            method == "HEAD",
        )
        .await?;
        if native_media {
            response
                .headers_mut()
                .insert("access-control-allow-origin", origin.parse()?);
            response.headers_mut().insert("vary", "Origin".parse()?);
        }
        return Ok(response);
    }
    if path.starts_with("/admin/kol-image/") && (method == "GET" || method == "HEAD") {
        let raw_key = path.trim_start_matches("/admin/kol-image/");
        let key = percent_encoding::percent_decode_str(raw_key)
            .decode_utf8()?
            .into_owned();
        let signed = params
            .get("expires")
            .and_then(|s| s.parse::<i64>().ok())
            .zip(params.get("signature"))
            .is_some_and(|(exp, sig)| {
                exp >= now()
                    && exp <= now() + 86400
                    && token_eq(sig, &media_signature(&app, &format!("kol:{key}"), exp))
            });
        if !admin && !api && !signed {
            return Ok(error(StatusCode::UNAUTHORIZED, "Authentication required"));
        }
        if let Some((mime, bytes)) = app
            .store
            .lock()
            .await
            .resolve_kol_image_uri(&format!("/admin/kol-image/{key}"))
        {
            let mut response = (
                [
                    (header::CONTENT_TYPE, mime),
                    (header::CACHE_CONTROL, "private, max-age=86400".to_string()),
                ],
                if method == "HEAD" { Vec::new() } else { bytes },
            )
                .into_response();
            if native_media {
                response
                    .headers_mut()
                    .insert("access-control-allow-origin", origin.parse()?);
                response.headers_mut().insert("vary", "Origin".parse()?);
            }
            return Ok(response);
        }
        return Ok(error(StatusCode::NOT_FOUND, "KOL image not found"));
    }
    if !admin && !(api && path.starts_with("/v1/")) && !extension_import {
        return Ok(error(StatusCode::UNAUTHORIZED, "Authentication required"));
    }
    if method == "GET" {
        let asset = match path.as_str() {
            "/" | "/admin" | "/index.html" => Some((
                include_bytes!("../frontend/index.html").as_slice(),
                "text/html; charset=utf-8",
            )),
            "/renderer.js" => Some((
                include_bytes!("../frontend/renderer.js").as_slice(),
                "application/javascript",
            )),
            "/bridge.js" => Some((
                include_bytes!("../frontend/bridge.js").as_slice(),
                "application/javascript",
            )),
            "/styles.css" => Some((
                include_bytes!("../frontend/styles.css").as_slice(),
                "text/css",
            )),
            "/assets/icon.ico" => Some((
                include_bytes!("../frontend/assets/icon.ico").as_slice(),
                "image/x-icon",
            )),
            "/assets/icon.png" => Some((
                include_bytes!("../frontend/assets/icon.png").as_slice(),
                "image/png",
            )),
            "/assets/app-logo.svg" => Some((
                include_bytes!("../frontend/assets/app-logo.svg").as_slice(),
                "image/svg+xml",
            )),
            "/assets/telegram-logo.svg" => Some((
                include_bytes!("../frontend/assets/telegram-logo.svg").as_slice(),
                "image/svg+xml",
            )),
            "/assets/zalo-logo.webp" => Some((
                include_bytes!("../frontend/assets/zalo-logo.webp").as_slice(),
                "image/webp",
            )),
            _ => None,
        };
        if let Some((bytes, mime)) = asset {
            return Ok(([(header::CONTENT_TYPE, mime)], bytes).into_response());
        }
        if path == "/admin/extension.zip" {
            return Ok((
                [
                    (header::CONTENT_TYPE, "application/zip"),
                    (
                        header::CONTENT_DISPOSITION,
                        "attachment; filename=muse-cookie-extension.zip",
                    ),
                ],
                extension_zip()?,
            )
                .into_response());
        }
    }
    let content_type = req
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let bytes = axum::body::to_bytes(req.into_body(), 250 * 1024 * 1024).await?;
    let body = if bytes.is_empty() {
        json!({})
    } else if content_type.contains("multipart/form-data") {
        parse_multipart(&content_type, &bytes)?
    } else {
        serde_json::from_slice::<Value>(&bytes)?
    };
    if path == "/v1/chat/completions" && method == "POST" && body["stream"] == true {
        return stream_http(app, body).await;
    }
    let result = dispatch(app.clone(), &method, &format!("{path}?{query}"), body).await;
    let mut response = match result {
        Ok(v) => axum::Json(sign_media(&app, v).await).into_response(),
        Err(e) => error(
            if e.to_string().contains("not found") {
                StatusCode::NOT_FOUND
            } else {
                StatusCode::BAD_REQUEST
            },
            e,
        ),
    };
    if extension_import {
        response
            .headers_mut()
            .insert("access-control-allow-origin", origin.parse()?);
    }
    Ok(response)
}

fn parse_multipart(content_type: &str, bytes: &[u8]) -> Result<Value> {
    // Use a binary-safe parser: never split file bytes using lossy UTF-8.
    let boundary = content_type
        .split(';')
        .find_map(|s| s.trim().strip_prefix("boundary="))
        .context("Missing multipart boundary")?
        .trim_matches('"');
    if boundary.is_empty() || boundary.len() > 200 {
        bail!("Invalid multipart boundary");
    }
    let marker = format!("--{boundary}").into_bytes();
    let delimiter = format!("\r\n--{boundary}").into_bytes();
    let mut result = json!({});
    let mut pos = 0;
    while pos < bytes.len() {
        let Some(start) = bytes[pos..].windows(marker.len()).position(|w| w == marker) else {
            break;
        };
        let start = pos + start + marker.len();
        if bytes.get(start..start + 2) == Some(b"--") {
            break;
        }
        let head = start + 2;
        let Some(n) = bytes[head..].windows(4).position(|w| w == b"\r\n\r\n") else {
            bail!("Malformed multipart headers")
        };
        let body = head + n + 4;
        let headers = std::str::from_utf8(&bytes[head..head + n])?;
        let Some(end) = bytes[body..]
            .windows(delimiter.len())
            .position(|w| w == delimiter)
        else {
            bail!("Malformed multipart body")
        };
        let payload = &bytes[body..body + end];
        let name = headers
            .split("name=\"")
            .nth(1)
            .and_then(|s| s.split('"').next())
            .unwrap_or("");
        if headers.contains("filename=\"") {
            let filename = headers
                .split("filename=\"")
                .nth(1)
                .and_then(|s| s.split('"').next())
                .unwrap_or("reference.png");
            let mime = headers
                .lines()
                .find_map(|s| {
                    s.strip_prefix("Content-Type:")
                        .or_else(|| s.strip_prefix("content-type:"))
                })
                .unwrap_or("image/png")
                .trim();
            if !mime.starts_with("image/") || payload.len() > 20 * 1024 * 1024 {
                bail!("Reference file must be an image up to 20 MB");
            }
            result["referenceImage"] =
                json!({"name":filename,"mime":mime,"b64":STANDARD.encode(payload)});
        } else {
            result[name] = json!(std::str::from_utf8(payload)?);
        }
        pos = body + end + 2;
    }
    Ok(result)
}

async fn serve_media(
    app: &Shared,
    name: &str,
    range: Option<&str>,
    head: bool,
) -> Result<Response> {
    let path = app.store.lock().await.media_path(name)?;
    let mut file = tokio::fs::File::open(&path)
        .await
        .context("Media not found")?;
    let size = file.metadata().await?.len();
    let parsed = range.map(|r| parse_range(r, size)).transpose();
    let (start, end, partial) = match parsed {
        Ok(Some((a, b))) => (a, b, true),
        Ok(None) => (0, size.saturating_sub(1), false),
        Err(_) => {
            let mut r = StatusCode::RANGE_NOT_SATISFIABLE.into_response();
            r.headers_mut()
                .insert(header::CONTENT_RANGE, format!("bytes */{size}").parse()?);
            return Ok(r);
        }
    };
    let len = if size == 0 { 0 } else { end - start + 1 };
    file.seek(std::io::SeekFrom::Start(start)).await?;
    let body = if head {
        Body::empty()
    } else {
        Body::from_stream(ReaderStream::new(file.take(len)))
    };
    let mut r = Response::new(body);
    *r.status_mut() = if partial {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };
    r.headers_mut().insert(
        header::CONTENT_TYPE,
        mime_guess::from_path(&path)
            .first_or_octet_stream()
            .to_string()
            .parse()?,
    );
    r.headers_mut().insert(header::CONTENT_LENGTH, len.into());
    r.headers_mut()
        .insert(header::ACCEPT_RANGES, "bytes".parse()?);
    if partial {
        r.headers_mut().insert(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{size}").parse()?,
        );
    }
    Ok(r)
}
fn parse_range(range: &str, size: u64) -> Result<(u64, u64)> {
    let (a, b) = range
        .strip_prefix("bytes=")
        .and_then(|s| s.split_once('-'))
        .context("Invalid range")?;
    if size == 0 || b.contains(',') {
        bail!("Invalid range");
    }
    let (start, end) = if a.is_empty() {
        let suffix = b.parse::<u64>()?;
        if suffix == 0 {
            bail!("Invalid range");
        }
        (size.saturating_sub(suffix), size - 1)
    } else {
        (
            a.parse::<u64>()?,
            if b.is_empty() {
                size - 1
            } else {
                b.parse::<u64>()?.min(size - 1)
            },
        )
    };
    if start >= size || start > end {
        bail!("Invalid range");
    }
    Ok((start, end))
}
pub fn extension_zip() -> Result<Vec<u8>> {
    let cursor = std::io::Cursor::new(Vec::new());
    let mut zip = zip::ZipWriter::new(cursor);
    for (name, data) in [
        (
            "manifest.json",
            include_bytes!("../resources/extension/manifest.json").as_slice(),
        ),
        (
            "popup.html",
            include_bytes!("../resources/extension/popup.html").as_slice(),
        ),
        (
            "popup.js",
            include_bytes!("../resources/extension/popup.js").as_slice(),
        ),
    ] {
        zip.start_file(
            name,
            zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored),
        )?;
        zip.write_all(data)?;
    }
    Ok(zip.finish()?.into_inner())
}

pub async fn dispatch(app: Shared, method: &str, path: &str, mut p: Value) -> Result<Value> {
    if method == "POST" && !p.is_object() {
        bail!("Request body phải là JSON object");
    }
    let parsed = url::Url::parse(&format!("http://localhost{path}"))?;
    let path = parsed.path();
    let pieces: Vec<_> = path.trim_matches('/').split('/').collect();
    match (method, path) {
        ("GET", "/admin/license/status")
        | ("POST", "/admin/license/refresh")
        | ("POST", "/admin/license/activate") => {
            return Ok(
                json!({"valid":true,"standard":true,"expiresAt":null,"message":"Muse Studio Mac — bản cục bộ"}),
            )
        }
        ("GET", "/admin/status") => {
            let store = app.store.lock().await;
            let settings = store.settings.clone();
            let stats = store.stats();
            let running: Vec<_> = store
                .tasks
                .iter()
                .filter(|t| t["controlled_child"] != true && store::is_pending(t))
                .map(Store::public_task)
                .collect();
            let active = running.iter().filter(|t| t["status"] == "running").count();
            drop(store);
            return Ok(
                json!({"ok":true,"base_url":*app.base_url.read().await,"api_key":settings["apiKey"],"chrome_alive":app.browsers.alive().await,"chrome_installed":crate::browser::find_chrome(text(&settings,"chromeBin","")).is_some(),"chrome_bin":crate::browser::find_chrome(text(&settings,"chromeBin","")),"cdp_port":app.browsers.records().await.first().map(|r|r.port).unwrap_or(0),"active_tasks":active,"running_tasks":running,"max_concurrency":settings["maxConcurrency"],"keepalive_running":false,"keepalive_interval_minutes":settings["keepaliveIntervalMinutes"],"settings":settings,"stats":stats}),
            );
        }
        ("GET", "/admin/accounts") => {
            return Ok(json!({"accounts":app.store.lock().await.list_accounts()}))
        }
        ("GET", "/admin/proxies") => {
            return Ok(json!({"proxies": app.store.lock().await.list_proxies()}))
        }
        ("POST", "/admin/proxies") => {
            let raw_text = text(&p, "text", "");
            let mut new_proxies = Vec::new();
            if !raw_text.is_empty() {
                for line in raw_text.lines() {
                    if let Some(parsed) = crate::proxy::ParsedProxy::parse(line) {
                        new_proxies.push(parsed.to_value());
                    }
                }
            } else if let Some(arr) = p.get("proxies").and_then(|v| v.as_array()) {
                for item in arr {
                    let line = if let Some(s) = item.as_str() {
                        s
                    } else if let Some(s) = item.get("raw").and_then(|v| v.as_str()) {
                        s
                    } else {
                        continue;
                    };
                    if let Some(parsed) = crate::proxy::ParsedProxy::parse(line) {
                        new_proxies.push(parsed.to_value());
                    }
                }
            }
            let auto_assign = p
                .get("auto_assign")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let replace = p.get("replace").and_then(|v| v.as_bool()).unwrap_or(true);
            let final_list = if replace {
                new_proxies
            } else {
                let mut combined = app.store.lock().await.list_proxies();
                combined.extend(new_proxies);
                combined
            };
            let count = app
                .store
                .lock()
                .await
                .set_proxies(final_list.clone(), auto_assign)?;
            return Ok(json!({
                "ok": true,
                "count": count,
                "proxies": final_list
            }));
        }
        ("POST", "/admin/proxies/check") => {
            let proxy_str = text(&p, "proxy", "");
            let mut target_proxy = crate::proxy::ParsedProxy::parse(proxy_str);
            if target_proxy.is_none() {
                let store = app.store.lock().await;
                if let Some(found) = store.proxies.iter().find(|prx| prx["id"] == proxy_str) {
                    target_proxy = crate::proxy::ParsedProxy::from_value(found);
                }
            }
            if let Some(proxy) = target_proxy {
                match crate::proxy::check_proxy(&proxy).await {
                    Ok(check_res) => {
                        let _ = app.store.lock().await.update_proxy_status(
                            &proxy.id,
                            json!({
                                "status": "live",
                                "ip": check_res["ip"],
                                "country": check_res["country"],
                                "country_code": check_res["country_code"],
                                "city": check_res["city"],
                                "latency_ms": check_res["latency_ms"],
                            }),
                        );
                        return Ok(check_res);
                    }
                    Err(e) => {
                        let _ = app.store.lock().await.update_proxy_status(
                            &proxy.id,
                            json!({
                                "status": "die",
                                "last_error": e.to_string(),
                            }),
                        );
                        return Ok(json!({
                            "ok": false,
                            "error": e.to_string(),
                            "status": "die",
                            "proxy_id": proxy.id
                        }));
                    }
                }
            } else {
                bail!("Không tìm thấy hoặc không phân tích được thông tin proxy");
            }
        }
        ("POST", "/admin/proxies/check-all") => {
            let proxies_to_check = app.store.lock().await.list_proxies();
            let mut results = Vec::new();
            for p_val in proxies_to_check {
                if let Some(proxy) = crate::proxy::ParsedProxy::from_value(&p_val) {
                    match crate::proxy::check_proxy(&proxy).await {
                        Ok(res) => {
                            let _ = app.store.lock().await.update_proxy_status(
                                &proxy.id,
                                json!({
                                    "status": "live",
                                    "ip": res["ip"],
                                    "country": res["country"],
                                    "country_code": res["country_code"],
                                    "city": res["city"],
                                    "latency_ms": res["latency_ms"],
                                }),
                            );
                            results.push(res);
                        }
                        Err(e) => {
                            let _ = app.store.lock().await.update_proxy_status(
                                &proxy.id,
                                json!({
                                    "status": "die",
                                    "last_error": e.to_string(),
                                }),
                            );
                            results.push(json!({
                                "ok": false,
                                "error": e.to_string(),
                                "proxy_id": proxy.id,
                                "status": "die"
                            }));
                        }
                    }
                }
            }
            let updated = app.store.lock().await.list_proxies();
            return Ok(json!({"ok": true, "results": results, "proxies": updated}));
        }
        ("POST", "/admin/accounts") => {
            let raw = p
                .get("cookies")
                .or_else(|| p.get("cookie"))
                .cloned()
                .unwrap_or(Value::Null);
            let (a, is_new) = app.store.lock().await.add_account(
                text(&p, "name", text(&p, "label", "")),
                raw,
                text(&p, "email", ""),
                None,
            )?;
            let check = if p["autoCheck"] == true {
                Some(
                    engine::renew(app.clone(), text(&a, "id", ""), false, true)
                        .await
                        .unwrap_or_else(|e| json!({"ok":false,"error":e.to_string()})),
                )
            } else {
                None
            };
            let public = app
                .store
                .lock()
                .await
                .list_accounts()
                .into_iter()
                .find(|v| v["id"] == a["id"])
                .unwrap();
            return Ok(
                json!({"ok":true,"is_new":is_new,"account":public,"added":[{"id":a["id"],"label":a["name"],"cookie_count":public["cookie_count"],"expires_at":a["cookie_expires"]}],"check":check}),
            );
        }
        ("POST", "/admin/accounts/browser-login") => return engine::login(app, p).await,
        ("POST", "/admin/accounts/renew-all")
        | ("POST", "/admin/accounts/keepalive")
        | ("POST", "/admin/accounts/quota-all") => {
            let check_quota = path == "/admin/accounts/quota-all";
            let requested_ids = if check_quota {
                p["account_ids"]
                    .as_array()
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str().map(ToString::to_string))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default()
            } else {
                vec![]
            };
            let ids = app
                .store
                .lock()
                .await
                .accounts
                .iter()
                .filter(|a| a["status"] != "disabled")
                .map(|a| text(a, "id", "").to_string())
                .filter(|id| requested_ids.is_empty() || requested_ids.iter().any(|r| r == id))
                .collect::<Vec<_>>();
            let mut results = vec![];
            for id in ids {
                results.push(
                    engine::renew(app.clone(), &id, check_quota, true)
                        .await
                        .unwrap_or_else(
                            |e| json!({"ok":false,"account_id":id,"error":e.to_string()}),
                        ),
                );
            }
            let ok_count = results.iter().filter(|r| r["ok"] == true).count();
            let fail_count = results.len().saturating_sub(ok_count);
            return Ok(json!({
                "ok": true,
                "results": results,
                "live": ok_count,
                "die": fail_count,
                "checked": ok_count,
                "failed": fail_count,
                "total": results.len()
            }));
        }
        ("GET", "/admin/settings") => {
            return Ok(json!({"settings":app.store.lock().await.settings}))
        }
        ("POST", "/admin/settings") => {
            if !p.is_object() {
                bail!("Settings phải là object");
            }
            let concurrency = p
                .get("maxConcurrency")
                .map(|v| {
                    v.as_u64()
                        .filter(|n| (1..=8).contains(n))
                        .context("Số tác vụ đồng thời phải từ 1 đến 8")
                })
                .transpose()?;
            if let Some(n) = concurrency {
                if !(1..=8).contains(&n) {
                    bail!("Số tác vụ đồng thời phải từ 1 đến 8");
                }
            }
            for (k, lo, hi) in [
                ("genTimeout", 30, 7200),
                ("videoTimeout", 60, 7200),
                ("idleChromeSeconds", 30, 3600),
                ("keepaliveIntervalMinutes", 15, 1440),
            ] {
                if let Some(v) = p.get(k) {
                    if !v.as_u64().is_some_and(|n| n >= lo && n <= hi) {
                        bail!("Giá trị {k} ngoài khoảng {lo}–{hi}");
                    }
                }
            }
            let show_chrome = p.get("showChromeWindow").and_then(|v| v.as_bool());
            let _chrome_guard = if show_chrome.is_some() {
                Some(app.chrome_control.lock().await)
            } else {
                None
            };
            if let Some(show) = show_chrome {
                app.browsers.visibility(show).await?;
            }
            let mut store = app.store.lock().await;
            let mut next = store.settings.clone();
            store::merge(&mut next, p);
            store.save("settings.json", &next)?;
            if let Some(n) = concurrency {
                *app.permits.write().await = Arc::new(tokio::sync::Semaphore::new(n as usize));
            }
            store.settings = next;
            return Ok(json!({"ok":true,"settings":store.settings}));
        }
        ("POST", "/admin/apikey/rotate") => {
            let mut store = app.store.lock().await;
            store.settings["apiKey"] = json!(id("sk-muse-"));
            store.save("settings.json", &store.settings)?;
            return Ok(
                json!({"ok":true,"apiKey":store.settings["apiKey"],"api_key":store.settings["apiKey"]}),
            );
        }
        ("GET", "/admin/batch-rows") => return Ok(json!({"rows":app.store.lock().await.rows})),
        ("POST", "/admin/batch-rows") => {
            let mut rows = json!(p["rows"].as_array().context("rows phải là mảng")?.clone());
            let mut store = app.store.lock().await;
            let _ = crate::store::compact_batch_rows(&mut rows, &store.kols, &store.root);
            store.rows = rows;
            store.save("batch-rows.json", &store.rows)?;
            let count = store.rows.as_array().map(|a| a.len()).unwrap_or(0);
            return Ok(json!({"ok":true,"count":count}));
        }
        ("GET", "/admin/kol-library") => {
            let store = app.store.lock().await;
            return Ok(json!({
                "ok": true,
                "kols": store.kols,
                "active_id": store.active_kol_id
            }));
        }
        ("POST", "/admin/kol-library") => {
            let kols = p["kols"].as_array().context("kols phải là mảng")?;
            let active_id = text(&p, "active_id", "").to_string();
            let mut store = app.store.lock().await;
            store.kols = json!(kols);
            store.active_kol_id = active_id.clone();
            store.save(
                "kol-library.json",
                &json!({"kols": store.kols, "active_id": active_id}),
            )?;
            return Ok(json!({"ok": true, "count": kols.len()}));
        }
        ("GET", "/admin/voice-presets") => {
            return Ok(json!({
                "ok": true,
                "presets": [
                    {
                        "id": "nu_reviewer",
                        "name": "Nữ Reviewer Hào Hứng (TikTok Hot)",
                        "gender": "female",
                        "description": "Giọng nữ năng động, trẻ trung, truyền cảm, hợp mỹ phẩm & thời trang",
                        "engine_default": "f5"
                    },
                    {
                        "id": "nu_tram_am",
                        "name": "Nữ Trầm Ấm (Kể Chuyện & Tâm Sự)",
                        "gender": "female",
                        "description": "Giọng nữ trầm ấm, nhẹ nhàng, hợp sản phẩm mẹ & bé, chăm sóc sức khỏe",
                        "engine_default": "f5"
                    },
                    {
                        "id": "nam_boc_hop",
                        "name": "Nam Bóc Hộp Năng Động",
                        "gender": "male",
                        "description": "Giọng nam dứt khoát, tự tin, hợp đồ chơi, công nghệ, gia dụng thông minh",
                        "engine_default": "f5"
                    },
                    {
                        "id": "hoai_my",
                        "name": "Microsoft Hoài My (Chuẩn MC)",
                        "gender": "female",
                        "description": "Giọng đọc chuẩn đài truyền hình, phát âm số và tên hãng cực chuẩn",
                        "engine_default": "edge"
                    },
                    {
                        "id": "nam_minh",
                        "name": "Microsoft Nam Minh (Trầm Lắng)",
                        "gender": "male",
                        "description": "Giọng nam truyền cảm chuẩn miền Bắc",
                        "engine_default": "edge"
                    }
                ]
            }));
        }
        ("GET", "/admin/tasks") => {
            let limit = parsed
                .query_pairs()
                .find(|(k, _)| k == "limit")
                .and_then(|(_, v)| v.parse::<usize>().ok())
                .unwrap_or(100)
                .min(500);
            return Ok(
                json!({"tasks":app.store.lock().await.tasks.iter().rev().filter(|t|t["controlled_child"]!=true).take(limit).map(Store::public_task).collect::<Vec<_>>()}),
            );
        }
        ("DELETE", "/admin/tasks") => {
            let mut store = app.store.lock().await;
            let linked = store
                .tasks
                .iter()
                .filter(|t| store::is_pending(t) && t["creative_workflow"] == true)
                .flat_map(|t| {
                    [
                        text(t, "creative_child", "").to_string(),
                        text(t, "render_child", "").to_string(),
                    ]
                })
                .collect::<std::collections::HashSet<_>>();
            let controlled = store
                .tasks
                .iter()
                .filter(|t| {
                    t["controlled_workflow"] == true
                        && (store::is_pending(t) || t["status"] == "needs_review")
                })
                .map(|t| text(t, "id", "").to_string())
                .collect::<std::collections::HashSet<_>>();
            store.tasks.retain(|t| {
                store::is_pending(t)
                    || linked.contains(text(t, "id", ""))
                    || controlled.contains(text(t, "id", ""))
                    || controlled.contains(text(t, "internal_parent", ""))
            });
            store.save_tasks()?;
            return Ok(json!({"ok":true}));
        }
        ("GET", "/admin/logs") => {
            return Ok(
                json!({"logs":app.logs.lock().await.iter().rev().cloned().collect::<Vec<_>>()}),
            )
        }
        ("GET", "/admin/media") => return Ok(json!({"media":list_media(&app).await?})),
        ("GET", "/admin/chrome/status") => {
            let mut status = app.browsers.status().await;
            status["showChromeWindow"] =
                json!(app.store.lock().await.settings["showChromeWindow"] != false);
            return Ok(status);
        }
        ("POST", "/admin/chrome/show") | ("POST", "/admin/chrome/hide") => {
            let _guard = app.chrome_control.lock().await;
            let visible = path.ends_with("show");
            if visible && app.browsers.status().await["runningCount"] == 0 {
                let accounts = app.store.lock().await.list_accounts();
                let requested = text(&p, "accountId", "");
                let aid = if !requested.is_empty() {
                    requested.to_string()
                } else if accounts.len() == 1 {
                    text(&accounts[0], "id", "").to_string()
                } else if accounts.is_empty() {
                    bail!("Chưa có tài khoản. Hãy Đăng nhập Chrome trước")
                } else {
                    return Ok(json!({"ok":false,"needsSelection":true}));
                };
                engine::manual_browser(app.clone(), &aid, "open").await?;
            }
            let n = app.browsers.visibility(visible).await?;
            let mut store = app.store.lock().await;
            store.settings["showChromeWindow"] = json!(visible);
            store.save("settings.json", &store.settings)?;
            return Ok(json!({"ok":true,"visible":visible,"exists":n>0,"changed":n>0}));
        }
        ("POST", "/admin/chrome/close") => {
            let _guard = app.chrome_control.lock().await;
            if p["loginOnly"] == true {
                // Pending login sessions are pinned; cancellation is a separate
                // token so active generation browsers remain untouched.
                app.browsers.cancel_logins().await;
                return Ok(json!({"ok":true,"closed":true}));
            }
            if app.busy().await {
                return Ok(
                    json!({"ok":false,"busy":true,"error":"Chrome đang có tác vụ. Hãy dừng tác vụ trước."}),
                );
            }
            app.browsers.close_all().await?;
            return Ok(json!({"ok":true,"closed":true}));
        }
        ("POST", "/admin/ai/test-gemini") => {
            let text = gemini(&app, &p, "Trả lời ngắn gọn: OK", &[]).await?;
            return Ok(json!({"ok":true,"reply":text,"model":p["model"]}));
        }
        ("POST", "/admin/ai/generate-script") => return generate_script(app, p).await,
        ("POST", "/admin/creative/brief") => return Ok(json!({"brief":crate::brief::build(&p)?})),
        ("POST", "/admin/creative/compile") => {
            return Ok(json!({"plan":crate::creative_ai::compile_review(app,&p).await?}));
        }
        ("POST", "/admin/creative/prepare") | ("POST", "/admin/creative/generate") => {
            let render = path.ends_with("generate");
            let items = p["items"].as_array().context("Cần danh sách sản phẩm")?;
            if items.is_empty() || items.len() > 100 {
                bail!("Chọn từ 1 đến 100 dòng");
            }
            let results = crate::creative_ai::submit_many(app.clone(), items, render).await;
            return Ok(json!({"results":results}));
        }
        ("POST", "/admin/creative/plan") => return Ok(json!({"plan":crate::creative::plan(&p)?})),
        ("POST", "/admin/shopee/extract") => {
            let url = text(&p, "url", "").trim().to_string();
            if url.is_empty() {
                bail!("Vui lòng nhập link sản phẩm Shopee");
            }
            let res = extract_shopee_media(&url).await?;
            return Ok(res);
        }
        ("POST", "/admin/shopee/affiliate/test") => {
            let (app_id, secret) = shopee_affiliate_credentials(&app, &p).await;
            let params = crate::affiliate::SearchParams::from_json(&json!({ "limit": 3, "page": 1, "sortType": 1 }));
            let res = crate::affiliate::search_products(&app.client, &app_id, &secret, &params).await?;
            let mut sample_count = res["nodes"].as_array().map(|a| a.len()).unwrap_or(0);
            if sample_count == 0 {
                let bare_params = crate::affiliate::SearchParams::from_json(&json!({ "limit": 3, "page": 1 }));
                if let Ok(bare_res) = crate::affiliate::search_products(&app.client, &app_id, &secret, &bare_params).await {
                    let bare_count = bare_res["nodes"].as_array().map(|a| a.len()).unwrap_or(0);
                    if bare_count > 0 {
                        sample_count = bare_count;
                    }
                }
            }
            let message = if sample_count > 0 {
                format!("Kết nối Shopee Affiliate Open API thành công (lấy được {sample_count} SP mẫu).")
            } else {
                "Xác thực API hợp lệ nhưng Shopee trả về 0 SP mẫu — kiểm tra lại quyền truy cập Product Offer trên affiliate.shopee.vn.".to_string()
            };
            app.log(format!("Shopee Affiliate test -> {sample_count} SP mẫu"), "info").await;
            return Ok(json!({
                "ok": true,
                "connected": true,
                "sampleCount": sample_count,
                "message": message
            }));
        }
        ("POST", "/admin/shopee/affiliate/search") => {
            let (app_id, secret) = shopee_affiliate_credentials(&app, &p).await;
            let params = crate::affiliate::SearchParams::from_json(&p);
            match crate::affiliate::search_products(&app.client, &app_id, &secret, &params).await {
                Ok(res) => {
                    let count = res["nodes"].as_array().map(|a| a.len()).unwrap_or(0);
                    app.log(
                        format!(
                            "Shopee API search: kw=\"{}\" sort={:?} list={:?} shop={:?} item={:?} -> {} SP",
                            params.keyword, params.sort_type, params.list_type, params.shop_id, params.item_id, count
                        ),
                        "info",
                    )
                    .await;
                    return Ok(res);
                }
                Err(err) => {
                    app.log(format!("Shopee API search lỗi: {err}"), "warn").await;
                    return Err(err);
                }
            }
        }
        ("POST", "/admin/shopee/affiliate/shops") => {
            let (app_id, secret) = shopee_affiliate_credentials(&app, &p).await;
            let params = crate::affiliate::ShopSearchParams::from_json(&p);
            match crate::affiliate::search_shops(&app.client, &app_id, &secret, &params).await {
                Ok(res) => {
                    let count = res["nodes"].as_array().map(|a| a.len()).unwrap_or(0);
                    app.log(
                        format!("Shopee API shops: kw=\"{}\" -> {} shops", params.keyword, count),
                        "info",
                    )
                    .await;
                    return Ok(res);
                }
                Err(err) => {
                    app.log(format!("Shopee API shops lỗi: {err}"), "warn").await;
                    return Err(err);
                }
            }
        }
        ("POST", "/admin/shopee/affiliate/resolve") => {
            let input = text(&p, "input", text(&p, "url", "")).trim().to_string();
            if input.is_empty() {
                bail!("Vui lòng nhập từ khoá, link Shop, link Sản phẩm hoặc link rút gọn Shopee");
            }
            let (app_id, secret) = shopee_affiliate_credentials(&app, &p).await;
            return resolve_shopee_affiliate_input(&app.client, &app_id, &secret, &input).await;
        }
        ("POST", "/admin/generate") => {
            let kind = text(&p, "mode", "video").to_string();
            if !["image", "video", "chat"].contains(&kind.as_str()) {
                bail!("Invalid generation mode");
            }
            let task = if kind == "video"
                && !matches!(
                    text(&p, "creativeWorkflow", ""),
                    "muse_direct" | "muse_controlled"
                )
                && p["autoCreative"] == true
            {
                crate::creative_ai::submit(app.clone(), p.clone(), true).await?
            } else {
                engine::submit(app.clone(), p.clone(), &kind).await?
            };
            let tid = text(&task, "id", "");
            if p["async"] == true {
                return Ok(json!({"ok":true,"async":true,"jobId":tid,"taskId":tid}));
            }
            let result = engine::wait_task(&app, tid).await?;
            return Ok(ui_result(result, &kind));
        }
        ("GET", "/v1/models") => {
            return Ok(
                json!({"object":"list","data":(["muse-spark","muse-code","muse-image","muse-video","gpt-4o","gpt-4o-mini","claude-sonnet-4-20250514","dall-e-3","gpt-image-1","sora","veo-3"].iter().map(|m|json!({"id":m,"object":"model","created":now(),"owned_by":"muse-studio"})).collect::<Vec<_>>())}),
            )
        }
        ("POST", "/v1/chat/completions") => {
            let model = text(&p, "model", "muse-spark").to_string();
            let task = submit_chat(app.clone(), p).await?;
            let result = engine::wait_task(&app, text(&task, "id", "")).await?;
            let content = chat_text(&app, &result).await;
            return Ok(
                json!({"id":id("chatcmpl_"),"object":"chat.completion","created":now(),"model":model,"choices":[{"index":0,"message":{"role":"assistant","content":content},"finish_reason":"stop"}],"usage":{"prompt_tokens":0,"completion_tokens":0,"total_tokens":0}}),
            );
        }
        ("POST", "/v1/responses") => {
            let input = p["input"].clone();
            let prompt = if let Some(s) = input.as_str() {
                s.to_string()
            } else {
                input
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|v| {
                        if let Some(s) = v.as_str() {
                            s.to_string()
                        } else {
                            content_text(&v["content"])
                        }
                    })
                    .collect::<Vec<_>>()
                    .join("\n\n")
            };
            let task = engine::submit(
                app.clone(),
                json!({"prompt":prompt,"model":text(&p,"model","muse-spark")}),
                "chat",
            )
            .await?;
            let result = engine::wait_task(&app, text(&task, "id", "")).await?;
            let txt = text(&result, "text", "");
            return Ok(
                json!({"id":id("resp_"),"object":"response","created_at":now(),"status":"completed","model":text(&p,"model","muse-spark"),"output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":txt}]}],"output_text":txt}),
            );
        }
        ("POST", "/v1/images/generations")
        | ("POST", "/v1/images/edits")
        | ("POST", "/v1/images/tasks") => {
            p["aspectRatio"] = p["aspect_ratio"].clone();
            let task = engine::submit(app.clone(), p.clone(), "image").await?;
            let tid = text(&task, "id", "");
            if path.ends_with("/tasks") {
                return Ok(json!({"id":tid,"status":"running","created_at":task["created_at"]}));
            }
            let result = engine::wait_task(&app, tid).await?;
            let mut data = vec![];
            for image in result["images"].as_array().into_iter().flatten() {
                if p["response_format"] == "b64_json" {
                    let path = app
                        .store
                        .lock()
                        .await
                        .media_path(text(image, "filename", ""))?;
                    data.push(json!({"b64_json":STANDARD.encode(tokio::fs::read(path).await?),"revised_prompt":p["prompt"]}));
                } else {
                    data.push(json!({"url":image["url"],"revised_prompt":p["prompt"]}));
                }
            }
            return Ok(json!({"created":now(),"data":data}));
        }
        ("POST", "/v1/videos") => {
            p["aspectRatio"] = p
                .get("aspect_ratio")
                .or_else(|| p.get("size"))
                .cloned()
                .unwrap_or(json!("9:16"));
            if p["duration"].is_null() {
                p["duration"] = json!("5s");
            }
            if p["duration"].is_number() {
                p["duration"] = json!(format!("{}s", p["duration"]));
            }
            let task = engine::submit(app.clone(), p.clone(), "video").await?;
            let tid = text(&task, "id", "");
            if p["async"] == true || p["async"] == "true" {
                return Ok(
                    json!({"id":tid,"object":"video","status":"in_progress","created_at":task["created_at"]}),
                );
            }
            let result = engine::wait_task(&app, tid).await?;
            return Ok(
                json!({"id":tid,"object":"video","status":"completed","url":result["video"]["url"],"data":[{"url":result["video"]["url"]}]}),
            );
        }
        _ => {}
    }
    if pieces.len() == 4 && pieces[..2] == ["admin", "accounts"] {
        let aid = pieces[2];
        let action = pieces[3];
        app.store.lock().await.account(aid)?;
        match (method, action) {
            ("POST", "toggle") => {
                let lock = app.account_lock(aid).await;
                let _guard = lock.try_lock_owned().context("Tài khoản đang bận")?;
                let mut s = app.store.lock().await;
                if s.account_busy(aid) {
                    bail!("Tài khoản đang có tác vụ");
                }
                let status = if s.account(aid)?["status"] == "disabled" {
                    "live"
                } else {
                    "disabled"
                };
                s.update_account(aid, json!({"status":status}))?;
                return Ok(json!({"ok":true,"status":status}));
            }
            ("POST", "open-chrome")
            | ("POST", "urban-setup")
            | ("POST", "chrome-ip")
            | ("POST", "chrome-close") => {
                let _guard = app.chrome_control.lock().await;
                let action = match action {
                    "urban-setup" => "urban",
                    "chrome-ip" => "ip",
                    "chrome-close" => "close",
                    _ => "open",
                };
                return engine::manual_browser(app.clone(), aid, action).await;
            }
            ("POST", "network") => {
                let mode = text(&p, "mode", "");
                if !matches!(mode, "proxy" | "urban") {
                    bail!("Chế độ kết nối không hợp lệ");
                }
                let _chrome = app.chrome_control.lock().await;
                let lock = app.account_lock(aid).await;
                let _guard = lock
                    .try_lock_owned()
                    .context("Tài khoản đang tạo video hoặc đăng nhập")?;
                if app.store.lock().await.account_busy(aid) {
                    bail!("Tài khoản đang có tác vụ");
                }
                app.browsers.close(aid).await?;
                app.store
                    .lock()
                    .await
                    .update_account(aid, json!({"network_mode":mode}))?;
                return Ok(json!({"ok":true}));
            }
            ("POST", "renew") | ("POST", "test") => {
                return engine::renew(app, aid, false, true).await
            }
            ("POST", "quota") | ("GET", "quota") => {
                return engine::renew(app, aid, true, true).await
            }
            ("POST", "proxy") => {
                let _chrome = app.chrome_control.lock().await;
                let lock = app.account_lock(aid).await;
                let _guard = lock
                    .try_lock_owned()
                    .context("Tài khoản đang tạo video hoặc đăng nhập")?;
                if app.store.lock().await.account_busy(aid) {
                    bail!("Tài khoản đang có tác vụ");
                }
                let proxy_str = text(&p, "proxy", "direct");
                app.browsers.close(aid).await?;
                let acc = app.store.lock().await.set_account_proxy(aid, proxy_str)?;
                return Ok(json!({"ok": true, "account": acc}));
            }
            _ => {}
        }
    }
    if pieces == ["admin", "accounts", "batch-delete"] && method == "POST" {
        let ids: Vec<String> = p
            .get("ids")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str())
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();
        let mut count = 0;
        for aid in &ids {
            let _ = app.browsers.delete_profile(aid).await;
            if app.store.lock().await.delete_account(aid).is_ok() {
                count += 1;
            }
        }
        return Ok(json!({"ok": true, "deleted_count": count}));
    }
    if (pieces.len() == 4
        && pieces[..2] == ["admin", "accounts"]
        && pieces[3] == "delete"
        && method == "POST")
        || (pieces.len() == 3 && pieces[..2] == ["admin", "accounts"] && method == "DELETE")
    {
        let aid = pieces[2];
        let _ = app.browsers.delete_profile(aid).await;
        app.store.lock().await.delete_account(aid)?;
        return Ok(json!({"ok": true}));
    }
    if pieces.len() == 3 && pieces[..2] == ["admin", "proxies"] && method == "DELETE" {
        let pid = pieces[2];
        app.store.lock().await.delete_proxy(pid)?;
        return Ok(json!({"ok":true}));
    }
    if pieces == ["admin", "proxies"] && method == "DELETE" {
        app.store.lock().await.clear_proxies()?;
        return Ok(json!({"ok":true}));
    }
    if pieces.len() == 3 && pieces[..2] == ["admin", "media"] && method == "DELETE" {
        let name = percent_encoding::percent_decode_str(pieces[2]).decode_utf8()?;
        let p = app.store.lock().await.media_path(&name)?;
        tokio::fs::remove_file(p).await?;
        return Ok(json!({"ok":true}));
    }
    if pieces.len() == 4
        && pieces[..2] == ["admin", "tasks"]
        && pieces[3] == "quality"
        && matches!(method, "GET" | "POST")
    {
        let task = if method == "POST" && p["repairSegment"].as_u64().is_some() {
            crate::controlled::repair_segment(
                app.clone(),
                pieces[2],
                p["repairSegment"].as_u64().unwrap() as usize,
                text(&p, "issue", ""),
            )
            .await?
        } else if method == "POST" && p["recheck"] == true {
            crate::controlled::recheck(app.clone(), pieces[2]).await?
        } else {
            crate::controlled::review(
                app.clone(),
                pieces[2],
                method == "POST" && p["approve"] == true,
            )
            .await?
        };
        return Ok(json!({"task":task}));
    }
    if pieces.len() == 4 && pieces[..3] == ["admin", "generate", "job"] && method == "GET" {
        let t = app.store.lock().await.task(pieces[3])?;
        let status = if t["status"] == "succeeded" {
            "done"
        } else if store::is_pending(&t) {
            "running"
        } else {
            "error"
        };
        return Ok(
            json!({"jobId":pieces[3],"status":status,"progress":t["progress"],"progress_text":t["progress_text"],"result":if status=="done"{ui_result(t["result"].clone(),text(&t,"type","video"))}else{Value::Null},"error":t["error"]}),
        );
    }
    if pieces.len() == 4
        && pieces[..2] == ["admin", "tasks"]
        && pieces[3] == "recover"
        && method == "POST"
    {
        let task = engine::recover_task(app.clone(), pieces[2], text(&p, "thread_url", "")).await?;
        return Ok(json!({"ok":true,"task":task}));
    }
    if pieces.len() == 4
        && pieces[..2] == ["admin", "tasks"]
        && pieces[3] == "cancel"
        && method == "POST"
    {
        engine::cancel(&app, pieces[2]).await?;
        return Ok(json!({"ok":true}));
    }
    if pieces.len() == 4 && pieces[..3] == ["v1", "images", "tasks"] && method == "GET" {
        let t = app.store.lock().await.task(pieces[3])?;
        let mut out = Store::public_task(&t);
        if t["status"] == "succeeded" {
            out["result"] = json!({"data":t["result"]["images"].as_array().into_iter().flatten().map(|i|json!({"url":i["url"]})).collect::<Vec<_>>()});
        }
        return Ok(out);
    }
    if pieces.len() == 3 && pieces[..2] == ["v1", "videos"] && method == "GET" {
        let t = app.store.lock().await.task(pieces[2])?;
        return Ok(
            json!({"id":t["id"],"object":"video","status":if t["status"]=="succeeded"{"completed"}else if store::is_pending(&t){"in_progress"}else{"failed"},"url":t["result"]["video"]["url"],"error":t["error"]}),
        );
    }
    bail!("Route not found: {method} {path}")
}

fn ui_result(r: Value, kind: &str) -> Value {
    let media = if kind == "video" {
        r["video"].clone()
    } else {
        r["images"][0].clone()
    };
    let mut out = r;
    store::merge(
        &mut out,
        json!({"ok":true,"mode":kind,"mediaUrl":media["url"],"filename":media["filename"]}),
    );
    out
}
pub async fn list_media(app: &Shared) -> Result<Vec<Value>> {
    let root = app.store.lock().await.root.join("media");
    let mut dir = tokio::fs::read_dir(&root).await?;
    let mut out = vec![];
    while let Some(entry) = dir.next_entry().await? {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || !entry.file_type().await?.is_file() {
            continue;
        }
        // Don't show thumbnail companion files as standalone gallery cards
        if name.ends_with("_thumb.jpg") || name.ends_with("_thumb.png") {
            continue;
        }
        let mime = mime_guess::from_path(entry.path()).first_or_octet_stream();
        if !["image", "video"].contains(&mime.type_().as_str()) {
            continue;
        }
        let m = entry.metadata().await?;
        let created_at = m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);

        let stem = name.rsplit_once('.').map(|(s, _)| s).unwrap_or(&name);
        let mut item = json!({
            "name": name,
            "url": format!("/v1/media/{}", percent_encoding::utf8_percent_encode(&name, percent_encoding::NON_ALPHANUMERIC)),
            "type": mime.type_().as_str(),
            "size": m.len(),
            "created_at": created_at,
            "modified": created_at,
        });

        if mime.type_().as_str() == "video" {
            let thumb_candidate = format!("{stem}_thumb.jpg");
            let thumb_path = root.join(&thumb_candidate);
            if !thumb_path.exists() {
                let ffmpeg_bin = if std::path::Path::new("/opt/homebrew/bin/ffmpeg").exists() {
                    "/opt/homebrew/bin/ffmpeg"
                } else {
                    "ffmpeg"
                };
                let _ = std::process::Command::new(ffmpeg_bin)
                    .args(["-y", "-ss", "1.2", "-i"])
                    .arg(entry.path())
                    .args(["-vframes", "1", "-q:v", "2"])
                    .arg(&thumb_path)
                    .output();
            }
            if thumb_path.exists() {
                item["thumbnail_url"] = json!(format!(
                    "/v1/media/{}",
                    percent_encoding::utf8_percent_encode(
                        &thumb_candidate,
                        percent_encoding::NON_ALPHANUMERIC
                    )
                ));
            }
        }

        // Clean display title from filename
        let display_title = stem
            .rsplit_once('_')
            .map(|(prefix, _)| prefix.replace('_', " "))
            .unwrap_or_else(|| stem.replace('_', " "));
        item["product_title"] = json!(display_title);

        out.push(item);
    }
    out.sort_by_key(|v| std::cmp::Reverse(v["created_at"].as_u64().unwrap_or(0)));
    Ok(out)
}
pub fn content_text(v: &Value) -> String {
    if let Some(s) = v.as_str() {
        s.into()
    } else {
        v.as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n")
    }
}
pub async fn submit_chat(app: Shared, p: Value) -> Result<Value> {
    let prompt = p["messages"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|m| content_text(&m["content"]))
        .collect::<Vec<_>>()
        .join("\n\n");
    let model = text(&p, "model", "muse-spark");
    engine::submit(
        app,
        json!({"prompt":prompt,"model":model}),
        engine::model_kind(model),
    )
    .await
}
pub async fn chat_text(app: &Shared, r: &Value) -> String {
    if let Some(s) = r["text"].as_str() {
        s.into()
    } else if let Some(s) = r["video"]["url"].as_str() {
        format!("[Tải video]({})", signed_url(app, s).await)
    } else {
        let mut out = vec![];
        for i in r["images"].as_array().into_iter().flatten() {
            out.push(format!(
                "![Ảnh]({})",
                signed_url(app, text(i, "url", "")).await
            ));
        }
        out.join("\n\n")
    }
}
async fn stream_http(app: Shared, p: Value) -> Result<Response> {
    let model = text(&p, "model", "muse-spark").to_string();
    let task = submit_chat(app.clone(), p).await?;
    let tid = text(&task, "id", "").to_string();
    let mut updates = app.updates.subscribe();
    let (tx, rx) = tokio::sync::mpsc::channel::<Result<Event, Infallible>>(32);
    tokio::spawn(async move {
        let chat_id = id("chatcmpl_");
        let created = now();
        let mut sent = String::new();
        let wait = engine::wait_task(&app, &tid);
        tokio::pin!(wait);
        let chunk = |content: &str, finish: bool| json!({"id":chat_id,"object":"chat.completion.chunk","created":created,"model":model,"choices":[{"index":0,"delta":if finish{json!({})}else{json!({"content":content})},"finish_reason":if finish{json!("stop")}else{Value::Null}}]});
        loop {
            tokio::select! {
                result=&mut wait=>{match result{
                    Ok(r)=>{let text=chat_text(&app,&r).await;if let Some(delta)=text.strip_prefix(&sent){if !delta.is_empty(){let _=tx.send(Ok(Event::default().data(chunk(delta,false).to_string()))).await;}}let _=tx.send(Ok(Event::default().data(chunk("",true).to_string()))).await;},
                    Err(e)=>{let _=tx.send(Ok(Event::default().data(json!({"error":{"message":e.to_string()}}).to_string()))).await;}
                }let _=tx.send(Ok(Event::default().data("[DONE]"))).await;break},
                event=updates.recv()=>{if let Ok(v)=event{if v["type"]=="chat"&&v["taskId"]==tid{let text=text(&v,"text","");if let Some(delta)=text.strip_prefix(&sent){if !delta.is_empty(){if tx.send(Ok(Event::default().data(chunk(delta,false).to_string()))).await.is_err(){break}sent=text.into();}}}}}
            }
        }
    });
    Ok(
        Sse::new(futures_util::stream::unfold(rx, |mut rx| async move {
            rx.recv().await.map(|v| (v, rx))
        }))
        .keep_alive(axum::response::sse::KeepAlive::new().interval(Duration::from_secs(15)))
        .into_response(),
    )
}

async fn gemini(app: &Shared, p: &Value, prompt: &str, refs: &[Value]) -> Result<String> {
    let settings = app.store.lock().await.settings.clone();
    let key = text(
        p,
        "apiKey",
        text(p, "geminiApiKey", text(&settings, "geminiApiKey", "")),
    );
    let model = text(
        p,
        "model",
        text(
            p,
            "geminiModel",
            text(&settings, "geminiModel", "gemini-2.5-flash"),
        ),
    );
    if key.trim().is_empty() {
        bail!("Chưa nhập Gemini API Key");
    }
    let mut parts = vec![json!({"text":prompt})];
    for image in refs.iter().take(7) {
        parts.push(
            json!({"inlineData":{"mimeType":text(image,"mime","image/png"),"data":image["b64"]}}),
        );
    }
    let endpoint = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        percent_encoding::utf8_percent_encode(model, percent_encoding::NON_ALPHANUMERIC)
    );
    let response = app
        .client
        .post(endpoint)
        .header("x-goog-api-key", key)
        .json(&json!({"contents":[{"parts":parts}],"generationConfig":{"temperature":0.7}}))
        .send()
        .await?;
    let status = response.status();
    let data: Value = response.json().await?;
    if !status.is_success() {
        bail!(
            "Gemini HTTP {}: {}",
            status.as_u16(),
            text(&data["error"], "message", "Yêu cầu thất bại")
        );
    }
    let out = data["candidates"][0]["content"]["parts"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v["text"].as_str())
        .collect::<Vec<_>>()
        .join("\n");
    if out.trim().is_empty() {
        bail!("Gemini không trả về nội dung");
    }
    if p.get("apiKey").is_some() || p.get("geminiApiKey").is_some() {
        let mut s = app.store.lock().await;
        s.settings["geminiApiKey"] = json!(key);
        s.settings["geminiModel"] = json!(model);
        s.save("settings.json", &s.settings)?;
    }
    Ok(out)
}
async fn generate_script(app: Shared, p: Value) -> Result<Value> {
    let topic = text(&p, "topic", "");
    if topic.trim().is_empty() {
        bail!("Vui lòng nhập chủ đề kịch bản");
    }
    let count = p["count"].as_u64().unwrap_or(5).clamp(1, 30);
    let mode = text(&p, "mode", text(&p, "targetMode", "both"));
    let dur = text(&p, "duration", "20s");
    let quality = text(&p, "quality", "4K");
    let ratio = text(&p, "aspectRatio", "9:16");
    let format = if mode == "both" {
        format!("Viết {count} dòng [IMAGE] rồi {count} dòng [VIDEO] tương ứng; tạo ảnh trước, video sau.")
    } else {
        format!(
            "Viết chính xác {count} dòng prompt {}.",
            if mode == "video" { "video" } else { "ảnh" }
        )
    };
    let prompt=format!("Bạn là đạo diễn hình ảnh và biên kịch AI. Chủ đề: {topic}. {format} Tỉ lệ {ratio}, chất lượng {quality}, thời lượng video {dur}. Giữ nhất quán nhân vật/sản phẩm trong ảnh tham chiếu. Video trên 10 giây phải mô tả nhiều cảnh và yêu cầu ffmpeg ghép nối thành một MP4 đủ thời lượng. Mỗi dòng một prompt hoàn chỉnh, chi tiết ánh sáng, bối cảnh, góc máy. KHÔNG đánh số, gạch đầu dòng, lời mở đầu hoặc kết thúc.");
    let mut refs = p["productImages"].as_array().cloned().unwrap_or_default();
    for key in ["characterImage", "productImage"] {
        if p[key]["b64"].is_string() {
            refs.push(p[key].clone());
        }
    }
    let provider = text(&p, "provider", "muse-spark");
    let raw = if provider == "gemini" {
        gemini(&app, &p, &prompt, &refs).await?
    } else {
        let task = engine::submit(
            app.clone(),
            json!({"prompt":prompt,"model":"muse-spark","referenceImages":refs}),
            "chat",
        )
        .await?;
        engine::wait_task(&app, text(&task, "id", "")).await?["text"]
            .as_str()
            .unwrap_or("")
            .to_string()
    };
    Ok(parse_script(&raw, mode, count as usize, provider))
}
fn parse_script(raw: &str, mode: &str, count: usize, provider: &str) -> Value {
    let mut images = vec![];
    let mut videos = vec![];
    let mut others = vec![];
    for line in raw.lines().map(str::trim).filter(|l| l.len() > 8) {
        let line = line.trim_start_matches(|c: char| c.is_ascii_digit() || ".-)*• ".contains(c));
        let upper = line.to_uppercase();
        if ["[IMAGE]", "[ẢNH]", "[ANH]"]
            .iter()
            .any(|p| upper.starts_with(p))
        {
            images.push(
                line.split_once(']')
                    .unwrap()
                    .1
                    .trim_start_matches([' ', ':'])
                    .to_string(),
            );
        } else if ["[VIDEO]", "[VID]"].iter().any(|p| upper.starts_with(p)) {
            videos.push(
                line.split_once(']')
                    .unwrap()
                    .1
                    .trim_start_matches([' ', ':'])
                    .to_string(),
            );
        } else {
            others.push(line.to_string());
        }
    }
    if mode == "both" && images.is_empty() && videos.is_empty() {
        let split = others.len().div_ceil(2);
        videos = others.split_off(split);
        images = others;
    } else if mode == "image" {
        images.extend(others)
    } else if mode == "video" {
        videos.extend(others)
    }
    images.truncate(count);
    videos.truncate(count);
    let prompts: Vec<String> = if mode == "both" {
        images
            .iter()
            .map(|s| format!("[IMAGE] {s}"))
            .chain(videos.iter().map(|s| format!("[VIDEO] {s}")))
            .collect()
    } else if mode == "image" {
        images.clone()
    } else {
        videos.clone()
    };
    json!({"ok":true,"provider":provider,"imagePrompts":images,"videoPrompts":videos,"prompts":prompts,"text":prompts.join("\n")})
}

async fn shopee_affiliate_credentials(app: &Shared, p: &Value) -> (String, String) {
    let store = app.store.lock().await;
    let app_id = text(p, "appId", text(&store.settings, "shopeeAffiliateAppId", ""))
        .trim()
        .to_string();
    let secret = text(p, "secret", text(&store.settings, "shopeeAffiliateSecret", ""))
        .trim()
        .to_string();
    (app_id, secret)
}

async fn run_shopee_extractor_script(args: &[&str], err_label: &str) -> Result<Value> {
    let script_content = include_str!("../resources/scripts/shopee_extractor.py");
    let temp_script = std::env::temp_dir().join("muse_shopee_extractor.py");
    let _ = std::fs::write(&temp_script, script_content);

    let candidates = [
        "/Library/Frameworks/Python.framework/Versions/3.14/bin/python3",
        "/usr/local/bin/python3",
        "/opt/homebrew/bin/python3",
        "python3",
        "python",
    ];

    let mut py_binary = "python3".to_string();
    for cand in candidates {
        if std::path::Path::new(cand).exists() {
            py_binary = cand.to_string();
            break;
        }
    }

    let output = tokio::process::Command::new(&py_binary)
        .arg(&temp_script)
        .args(args)
        .output()
        .await
        .context("Không thể thực thi Python để xử lý link Shopee")?;

    let stdout_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr_str = String::from_utf8_lossy(&output.stderr).trim().to_string();

    let json_slice = if let Some(idx) = stdout_str.find('{') {
        &stdout_str[idx..]
    } else {
        &stdout_str
    };

    if !output.status.success() {
        if let Ok(v) = serde_json::from_str::<Value>(json_slice) {
            if let Some(err) = v.get("error").and_then(|e| e.as_str()) {
                bail!("{err}");
            }
        }
        let detail = if !stdout_str.is_empty() {
            stdout_str
        } else if !stderr_str.is_empty() {
            stderr_str
        } else {
            format!("Mã lỗi: {}", output.status)
        };
        bail!("{err_label}: {detail}");
    }

    serde_json::from_str(json_slice)
        .context("Lỗi đọc dữ liệu JSON trả về từ Shopee extractor")
}

async fn extract_shopee_media(url: &str) -> Result<Value> {
    run_shopee_extractor_script(&[url], "Lỗi tải Shopee").await
}

async fn resolve_shopee_link_only(url: &str) -> Result<Value> {
    run_shopee_extractor_script(&["--resolve-only", url], "Lỗi giải mã link Shopee").await
}

fn match_shop_username_candidate<'a>(candidates: &'a [Value], username: &str) -> Option<&'a Value> {
    let target = username.trim().trim_start_matches('@').to_ascii_lowercase();
    candidates.iter().find(|shop| {
        let orig = shop["originalLink"].as_str().unwrap_or("").to_ascii_lowercase();
        let tail = orig.trim_end_matches('/').rsplit('/').next().unwrap_or("");
        tail == target
    })
}

async fn resolve_username_via_affiliate_api(
    client: &reqwest::Client,
    app_id: &str,
    secret: &str,
    username: &str,
) -> (Option<Value>, Vec<Value>) {
    if app_id.is_empty() || secret.is_empty() {
        return (None, vec![]);
    }
    let clean_query = username.replace(['.', '_', '-'], " ").trim().to_string();
    let queries: Vec<String> = if clean_query.eq_ignore_ascii_case(username) {
        vec![username.to_string()]
    } else {
        vec![username.to_string(), clean_query]
    };

    let mut all_candidates: Vec<Value> = Vec::new();
    let mut seen_ids = std::collections::HashSet::new();
    for q in &queries {
        let shop_params = crate::affiliate::ShopSearchParams::from_json(&json!({
            "keyword": q,
            "limit": 12,
            "page": 1
        }));
        if let Ok(res) = crate::affiliate::search_shops(client, app_id, secret, &shop_params).await {
            if let Some(arr) = res["nodes"].as_array() {
                for node in arr {
                    let sid = node["shopId"].as_i64().unwrap_or(0);
                    if sid > 0 && seen_ids.insert(sid) {
                        all_candidates.push(node.clone());
                    }
                }
            }
        }
        if let Some(exact) = match_shop_username_candidate(&all_candidates, username) {
            return (Some(exact.clone()), all_candidates);
        }
    }

    // Extra hint: if shopOfferV2 returned nothing, check productOfferV2 for shops matching keyword
    if all_candidates.is_empty() {
        for q in &queries {
            let prod_params = crate::affiliate::SearchParams::from_json(&json!({
                "keyword": q,
                "limit": 12,
                "page": 1
            }));
            if let Ok(res) = crate::affiliate::search_products(client, app_id, secret, &prod_params).await {
                if let Some(arr) = res["nodes"].as_array() {
                    for pnode in arr {
                        let sid = pnode["shopId"].as_i64().unwrap_or(0);
                        if sid > 0 && seen_ids.insert(sid) {
                            all_candidates.push(json!({
                                "shopId": sid,
                                "shopName": pnode["shopName"],
                                "commissionRatePct": pnode["commissionRatePct"],
                                "ratingStar": pnode["ratingStar"],
                                "shopType": pnode["shopType"],
                                "imageUrl": pnode["imageUrl"],
                                "originalLink": format!("https://shopee.vn/shop/{sid}"),
                                "offerLink": pnode["offerLink"],
                            }));
                        }
                    }
                }
            }
            if !all_candidates.is_empty() {
                break;
            }
        }
    }

    (None, all_candidates)
}

pub async fn resolve_shopee_affiliate_input(
    client: &reqwest::Client,
    app_id: &str,
    secret: &str,
    raw_input: &str,
) -> Result<Value> {
    use crate::affiliate::{parse_shopee_input, ParsedShopeeInput};

    let parsed = parse_shopee_input(raw_input);
    match parsed {
        ParsedShopeeInput::Product {
            shop_id,
            item_id,
            canonical_url,
        } => Ok(json!({
            "ok": true,
            "kind": "product",
            "shopId": shop_id,
            "itemId": item_id,
            "resolvedUrl": canonical_url,
            "username": "",
            "shopName": "",
            "wafBlocked": false,
            "shopCandidates": [],
            "source": "local_url_parser"
        })),
        ParsedShopeeInput::ShopId {
            shop_id,
            canonical_url,
        } => Ok(json!({
            "ok": true,
            "kind": "shop",
            "shopId": shop_id,
            "itemId": Value::Null,
            "resolvedUrl": canonical_url,
            "username": "",
            "shopName": "",
            "wafBlocked": false,
            "shopCandidates": [],
            "source": "local_url_parser"
        })),
        ParsedShopeeInput::ShortLink { url } | ParsedShopeeInput::ShopUsername { canonical_url: url, .. } => {
            let py_res = resolve_shopee_link_only(&url).await.unwrap_or_else(|e| {
                json!({
                    "ok": true,
                    "kind": "unknown",
                    "resolvedUrl": url,
                    "shopId": Value::Null,
                    "itemId": Value::Null,
                    "username": "",
                    "shopName": "",
                    "wafBlocked": true,
                    "error": e.to_string()
                })
            });

            let kind = py_res["kind"].as_str().unwrap_or("unknown");
            let resolved_sid = py_res["shopId"].as_i64().filter(|&n| n > 0);
            if resolved_sid.is_some() && matches!(kind, "shop" | "product") {
                return Ok(json!({
                    "ok": true,
                    "kind": kind,
                    "shopId": py_res["shopId"],
                    "itemId": py_res["itemId"],
                    "resolvedUrl": py_res["resolvedUrl"],
                    "username": py_res["username"].as_str().unwrap_or(""),
                    "shopName": py_res["shopName"].as_str().unwrap_or(""),
                    "wafBlocked": false,
                    "shopCandidates": [],
                    "source": "python_resolver"
                }));
            }

            let username = py_res["username"].as_str().unwrap_or("").trim().to_string();
            if !username.is_empty() {
                let (exact, candidates) =
                    resolve_username_via_affiliate_api(client, app_id, secret, &username).await;
                if let Some(matched) = exact {
                    return Ok(json!({
                        "ok": true,
                        "kind": "shop",
                        "shopId": matched["shopId"],
                        "itemId": Value::Null,
                        "resolvedUrl": matched["originalLink"],
                        "username": username,
                        "shopName": matched["shopName"].as_str().unwrap_or(""),
                        "wafBlocked": py_res["wafBlocked"] == true,
                        "shopCandidates": candidates,
                        "source": "affiliate_shop_offer"
                    }));
                }
                return Ok(json!({
                    "ok": true,
                    "kind": "shop_username",
                    "shopId": Value::Null,
                    "itemId": Value::Null,
                    "resolvedUrl": py_res["resolvedUrl"].as_str().unwrap_or(&url),
                    "username": username,
                    "shopName": "",
                    "wafBlocked": py_res["wafBlocked"] == true,
                    "shopCandidates": candidates,
                    "source": "affiliate_candidates"
                }));
            }

            Ok(json!({
                "ok": true,
                "kind": kind,
                "shopId": Value::Null,
                "itemId": Value::Null,
                "resolvedUrl": py_res["resolvedUrl"].as_str().unwrap_or(&url),
                "username": "",
                "shopName": "",
                "wafBlocked": py_res["wafBlocked"] == true,
                "shopCandidates": [],
                "source": "unresolved"
            }))
        }
        ParsedShopeeInput::Keyword { text } => Ok(json!({
            "ok": true,
            "kind": "keyword",
            "keyword": text,
            "shopId": Value::Null,
            "itemId": Value::Null,
            "resolvedUrl": "",
            "username": "",
            "shopName": "",
            "wafBlocked": false,
            "shopCandidates": [],
            "source": "keyword"
        })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tower::ServiceExt;
    #[tokio::test]
    async fn controlled_children_and_drafts_stay_private_and_history_keeps_review() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        let id = "task_1234567890abcdef1234567890abcdef";
        {
            let mut s = app.store.lock().await;
            s.tasks.push(json!({"id":id,"type":"video","controlled_workflow":true,"creativeWorkflow":"muse_controlled","status":"needs_review","children":{"writer":"private_writer"},"draft":{"filename":format!(".draft_{id}.mp4")}}));
            s.tasks.push(json!({"id":"private_writer","controlled_child":true,"internal_parent":id,"status":"succeeded"}));
            std::fs::write(
                s.media_path(&format!(".draft_{id}.mp4")).unwrap(),
                b"invalid file",
            )
            .unwrap();
        }
        let tasks = dispatch(app.clone(), "GET", "/admin/tasks", json!({}))
            .await
            .unwrap();
        assert_eq!(tasks["tasks"].as_array().unwrap().len(), 1);
        let media = dispatch(app.clone(), "GET", "/admin/media", json!({}))
            .await
            .unwrap();
        assert_eq!(media["media"].as_array().unwrap().len(), 0);
        let quality = dispatch(
            app.clone(),
            "GET",
            &format!("/admin/tasks/{id}/quality"),
            json!({}),
        )
        .await
        .unwrap();
        assert_eq!(quality["task"]["status"], "needs_review");
        assert!(dispatch(
            app.clone(),
            "POST",
            &format!("/admin/tasks/{id}/quality"),
            json!({"approve":true})
        )
        .await
        .is_err());
        dispatch(app.clone(), "DELETE", "/admin/tasks", json!({}))
            .await
            .unwrap();
        assert_eq!(app.store.lock().await.tasks.len(), 2);
        assert!(app.cancellations.lock().await.is_empty());
    }
    #[tokio::test]
    async fn creative_preview_never_creates_tasks_or_changes_rows() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        let old = app.store.lock().await.rows.clone();
        let result = dispatch(
            app.clone(),
            "POST",
            "/admin/creative/plan",
            json!({"title":"Loa Bluetooth","customSetting":"Kho xưởng đóng gói","referenceCast":1}),
        )
        .await
        .unwrap();
        assert_eq!(result["plan"]["referenceCast"], 1);
        assert_eq!(result["plan"]["supportingCast"], 2);
        assert_eq!(result["plan"]["backgroundExtras"], 12);
        assert_eq!(result["plan"]["productCopies"], 20);
        let result=dispatch(app.clone(),"POST","/admin/creative/brief",json!({"title":"Dụng cụ bón phân","presetId":"drama_skit","duration":"30s","customSetting":"Xưởng sản xuất","characterMode":"generated","productImages":["preview-only"]})).await.unwrap();
        assert_eq!(result["brief"]["version"], 1);
        assert_eq!(result["brief"]["productCopies"], 20);
        assert!(result["brief"]["dialogueCues"].is_null());
        assert!(app.store.lock().await.tasks.is_empty());
        assert_eq!(app.store.lock().await.rows, old);
        assert!(app.browsers.records().await.is_empty());
    }
    #[tokio::test]
    async fn chrome_modes_preserve_proxy_and_reject_busy_accounts() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        app.store.lock().await.accounts =
            vec![json!({"id":"acc_fixture","proxy":"http://127.0.0.1:9","proxy_id":"fixture"})];
        dispatch(
            app.clone(),
            "POST",
            "/admin/accounts/acc_fixture/network",
            json!({"mode":"urban"}),
        )
        .await
        .unwrap();
        let account = app.store.lock().await.account("acc_fixture").unwrap();
        assert_eq!(account["network_mode"], "urban");
        assert_eq!(account["proxy"], "http://127.0.0.1:9");
        assert!(dispatch(
            app.clone(),
            "POST",
            "/admin/accounts/acc_fixture/network",
            json!({"mode":"unknown"})
        )
        .await
        .is_err());
        let lock = app.account_lock("acc_fixture").await;
        let guard = lock.lock().await;
        for path in [
            "network",
            "proxy",
            "open-chrome",
            "urban-setup",
            "chrome-ip",
            "chrome-close",
        ] {
            assert!(
                dispatch(
                    app.clone(),
                    "POST",
                    &format!("/admin/accounts/acc_fixture/{path}"),
                    json!({"mode":"proxy","proxy":"direct"})
                )
                .await
                .is_err(),
                "{path} must reject an account locked by a worker/login"
            );
        }
        drop(guard);
        dispatch(
            app.clone(),
            "POST",
            "/admin/accounts/acc_fixture/network",
            json!({"mode":"proxy"}),
        )
        .await
        .unwrap();
        assert_eq!(
            app.store.lock().await.account("acc_fixture").unwrap()["proxy"],
            "http://127.0.0.1:9"
        );
        let status = dispatch(app.clone(), "GET", "/admin/chrome/status", json!({}))
            .await
            .unwrap();
        assert_eq!(status["runningCount"], 0);
        assert!(dispatch(
            app.clone(),
            "POST",
            "/admin/accounts/acc_fixture/urban-setup",
            json!({})
        )
        .await
        .is_err());
        dispatch(app.clone(), "POST", "/admin/chrome/hide", json!({}))
            .await
            .unwrap();
        assert_eq!(app.store.lock().await.settings["showChromeWindow"], false);
        app.store
            .lock()
            .await
            .accounts
            .push(json!({"id":"acc_second"}));
        let selection = dispatch(app.clone(), "POST", "/admin/chrome/show", json!({}))
            .await
            .unwrap();
        assert_eq!(selection["needsSelection"], true);
        assert_eq!(
            app.store.lock().await.settings["showChromeWindow"],
            false,
            "requesting a picker must not mark Chrome as visible"
        );
        assert!(app.browsers.records().await.is_empty());
    }
    #[tokio::test]
    async fn recovery_rejects_unsent_or_unverifiable_tasks_without_launching() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        app.store
            .lock()
            .await
            .tasks
            .push(json!({"id":"task_unsent","status":"failed","submission":"not_sent"}));
        assert!(dispatch(
            app.clone(),
            "POST",
            "/admin/tasks/task_unsent/recover",
            json!({})
        )
        .await
        .is_err());
        assert!(dispatch(
            app.clone(),
            "POST",
            "/admin/tasks/task_missing/recover",
            json!({"thread_url":"https://evil.example/"})
        )
        .await
        .is_err());
        assert!(app.cancellations.lock().await.is_empty());
    }
    #[tokio::test]
    async fn invalid_body_and_settings_are_transactional() {
        let t = tempfile::tempdir().unwrap();
        let app = crate::App::new(t.path().into()).await.unwrap();
        assert!(
            dispatch(app.clone(), "POST", "/v1/images/generations", json!([]))
                .await
                .is_err()
        );
        assert!(dispatch(
            app.clone(),
            "POST",
            "/admin/settings",
            json!({"maxConcurrency":1,"genTimeout":0})
        )
        .await
        .is_err());
        assert_eq!(app.permits.read().await.available_permits(), 2);
        assert_eq!(app.store.lock().await.settings["maxConcurrency"], 2);
        assert!(dispatch(
            app.clone(),
            "POST",
            "/admin/settings",
            json!({"maxConcurrency":"invalid"})
        )
        .await
        .is_err());
    }
    #[test]
    fn binary_multipart_and_ranges() {
        let input=b"--abc\r\nContent-Disposition: form-data; name=\"prompt\"\r\n\r\nhello\r\n--abc\r\nContent-Disposition: form-data; name=\"image\"; filename=\"a.png\"\r\nContent-Type: image/png\r\n\r\n\x89\xff\x00\r\n--abc--\r\n";
        let p = parse_multipart("multipart/form-data; boundary=abc", input).unwrap();
        assert_eq!(p["prompt"], "hello");
        assert_eq!(
            STANDARD
                .decode(text(&p["referenceImage"], "b64", ""))
                .unwrap(),
            b"\x89\xff\x00"
        );
        assert_eq!(parse_range("bytes=-3", 10).unwrap(), (7, 9));
        assert!(parse_range("bytes=10-", 10).is_err());
    }
    #[tokio::test]
    async fn loopback_auth_separates_admin_and_api() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        *app.base_url.write().await = "http://127.0.0.1:18638".into();
        let key = app.store.lock().await.settings["apiKey"]
            .as_str()
            .unwrap()
            .to_string();
        let r = router(app.clone());
        for (path, token, status) in [
            ("/v1/models", "", 401),
            ("/admin/accounts", key.as_str(), 401),
            ("/v1/models", key.as_str(), 200),
            ("/admin/accounts", app.admin_token.as_str(), 200),
        ] {
            let req = Request::builder()
                .uri(path)
                .header("host", "127.0.0.1:18638")
                .header("authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .unwrap();
            assert_eq!(
                r.clone().oneshot(req).await.unwrap().status().as_u16(),
                status
            );
        }
        let req = Request::builder()
            .uri("/v1/models")
            .header("host", "evil.com")
            .header("authorization", format!("Bearer {key}"))
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            r.oneshot(req).await.unwrap().status(),
            StatusCode::FORBIDDEN
        );
    }
    #[tokio::test]
    async fn fallback_port_and_signed_media() {
        let t = tempfile::tempdir().unwrap();
        let app = crate::App::new(t.path().into()).await.unwrap();
        let occupied = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let occupied_port = occupied.local_addr().unwrap().port();
        let (port, handle) = start(app.clone(), occupied_port).await.unwrap();
        assert_ne!(port, occupied_port);
        let sig = media_signature(&app, "a.mp4", now() + 60);
        assert_eq!(sig.len(), 64);
        assert!(!token_eq(&sig, &media_signature(&app, "b.mp4", now() + 60)));
        std::fs::write(t.path().join("media/sample.png"), b"fixture-image").unwrap();
        let signed = signed_url(&app, "/v1/media/sample.png").await;
        let uri = url::Url::parse(&signed).unwrap();
        let request = Request::builder()
            .uri(format!("{}?{}", uri.path(), uri.query().unwrap()))
            .header("host", format!("127.0.0.1:{port}"))
            .header("origin", "tauri://localhost")
            .header("range", "bytes=0-6")
            .body(Body::empty())
            .unwrap();
        let response = router(app.clone()).oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(
            response.headers()["access-control-allow-origin"],
            "tauri://localhost"
        );
        assert_eq!(
            axum::body::to_bytes(response.into_body(), 100)
                .await
                .unwrap()
                .as_ref(),
            b"fixture"
        );
        app.shutdown.cancel();
        handle.await.unwrap();
    }
    #[test]
    fn script_keeps_both_sections() {
        let p = parse_script(
            "[IMAGE] image detail one\n[VIDEO] video detail one",
            "both",
            1,
            "muse-spark",
        );
        assert_eq!(p["imagePrompts"].as_array().unwrap().len(), 1);
        assert_eq!(p["videoPrompts"].as_array().unwrap().len(), 1);
    }
    #[tokio::test]
    async fn proxies_import_and_assign_round_robin() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        *app.base_url.write().await = "http://127.0.0.1:18638".into();

        // Add 2 dummy accounts with distinct session cookies
        let cookies1 = json!([{"name": "hatch_sess", "value": "val1", "domain": ".muse.ai"}]);
        let cookies2 = json!([{"name": "hatch_sess", "value": "val2", "domain": ".muse.ai"}]);
        app.store
            .lock()
            .await
            .add_account("Acc 1", cookies1, "a1@test.com", Some("acc_1"))
            .unwrap();
        app.store
            .lock()
            .await
            .add_account("Acc 2", cookies2, "a2@test.com", Some("acc_2"))
            .unwrap();

        let r = router(app.clone());
        let payload = json!({
            "text": "198.51.100.1:8080:u1:p1\n198.51.100.2:8080:u2:p2",
            "auto_assign": true,
            "replace": true
        });

        let req = Request::builder()
            .method("POST")
            .uri("/admin/proxies")
            .header("host", "127.0.0.1:18638")
            .header("authorization", format!("Bearer {}", app.admin_token))
            .header("content-type", "application/json")
            .body(Body::from(serde_json::to_vec(&payload).unwrap()))
            .unwrap();

        let resp = r.clone().oneshot(req).await.unwrap();
        assert_eq!(resp.status(), StatusCode::OK);

        let body_bytes = axum::body::to_bytes(resp.into_body(), 1024).await.unwrap();
        let res: Value = serde_json::from_slice(&body_bytes).unwrap();
        assert_eq!(res["ok"], true);
        assert_eq!(res["count"], 2);

        // Verify accounts got assigned proxies round-robin
        let accounts = app.store.lock().await.list_accounts();
        assert_eq!(accounts[0]["proxy"], "198.51.100.1:8080:u1:p1");
        assert_eq!(accounts[1]["proxy"], "198.51.100.2:8080:u2:p2");

        // Test changing account proxy
        let change_req = Request::builder()
            .method("POST")
            .uri("/admin/accounts/acc_1/proxy")
            .header("host", "127.0.0.1:18638")
            .header("authorization", format!("Bearer {}", app.admin_token))
            .header("content-type", "application/json")
            .body(Body::from(
                serde_json::to_vec(&json!({"proxy": "direct"})).unwrap(),
            ))
            .unwrap();

        let change_resp = r.clone().oneshot(change_req).await.unwrap();
        assert_eq!(change_resp.status(), StatusCode::OK);
        let acc1 = app.store.lock().await.account("acc_1").unwrap();
        assert_eq!(acc1["proxy"], "direct");
    }

    #[tokio::test]
    async fn test_shopee_extractor_live() {
        let res = extract_shopee_media("https://shopee.vn/product/93963889/51319146260")
            .await
            .unwrap();
        assert_eq!(res["ok"], true);
        let images = res["images"].as_array().expect("images array");
        assert!(!images.is_empty(), "Shopee images should not be empty");
        let desc = res["description"].as_str().expect("description string");
        assert!(!desc.is_empty(), "Shopee description should not be empty");
        let attrs = res["attributes"].as_array().expect("attributes array");
        assert!(!attrs.is_empty(), "Shopee attributes should not be empty");
        let specs_text = res["specs_text"].as_str().expect("specs_text string");
        assert!(
            !specs_text.is_empty(),
            "Shopee specs_text should not be empty"
        );
    }

    #[tokio::test]
    async fn affiliate_routes_require_credentials_before_calling_remote() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        let host = app
            .base_url
            .read()
            .await
            .trim_start_matches("http://")
            .to_string();
        let r = router(app.clone());
        for (uri, payload) in [
            ("/admin/shopee/affiliate/search", json!({"keyword":"giày"})),
            ("/admin/shopee/affiliate/shops", json!({"keyword":"Coolmate"})),
        ] {
            let req = Request::builder()
                .method("POST")
                .uri(uri)
                .header("host", &host)
                .header("authorization", format!("Bearer {}", app.admin_token))
                .header("content-type", "application/json")
                .body(Body::from(serde_json::to_vec(&payload).unwrap()))
                .unwrap();
            let resp = r.clone().oneshot(req).await.unwrap();
            assert_eq!(resp.status(), StatusCode::BAD_REQUEST, "{uri} must return 400 when credentials are missing");
        }
    }

    #[tokio::test]
    async fn affiliate_resolve_route_extracts_shop_and_product_links_offline() {
        let tmp = tempfile::tempdir().unwrap();
        let app = crate::App::new(tmp.path().into()).await.unwrap();
        let host = app
            .base_url
            .read()
            .await
            .trim_start_matches("http://")
            .to_string();
        let r = router(app.clone());

        for (input, expected_kind, expected_shop, expected_item) in [
            ("https://shopee.vn/shop/228135375/search", "shop", Some(228135375i64), None),
            ("https://shopee.vn/Ao-thun-i.228135375.987654321", "product", Some(228135375i64), Some(987654321i64)),
            ("https://shopee.vn/universal-link/x?origin_link=https%3A%2F%2Fshopee.vn%2Fshop%2F999888", "shop", Some(999888i64), None),
        ] {
            let req = Request::builder()
                .method("POST")
                .uri("/admin/shopee/affiliate/resolve")
                .header("host", &host)
                .header("authorization", format!("Bearer {}", app.admin_token))
                .header("content-type", "application/json")
                .body(Body::from(serde_json::to_vec(&json!({ "input": input })).unwrap()))
                .unwrap();
            let resp = r.clone().oneshot(req).await.unwrap();
            assert_eq!(resp.status(), StatusCode::OK);
            let bytes = axum::body::to_bytes(resp.into_body(), 4096).await.unwrap();
            let body: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(body["kind"], expected_kind);
            assert_eq!(body["shopId"].as_i64(), expected_shop);
            assert_eq!(body["itemId"].as_i64(), expected_item);
        }
    }
}
