use hmac::{Hmac, Mac};
use serde::Serialize;
use sha2::Sha256;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{Manager, RunEvent};

type HmacSha256 = Hmac<Sha256>;

#[derive(Serialize)]
struct DaemonConnection {
    #[serde(rename = "baseUrl")]
    base_url: String,
    token: String,
}

struct DaemonChild(Mutex<Option<Child>>);

fn home_dir() -> PathBuf {
    if let Ok(override_home) = std::env::var("JOBSEEKER_V2_HOME") {
        return PathBuf::from(override_home);
    }
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join(".jobseeker-v2")
}

fn read_token() -> Result<String, String> {
    let path = home_dir().join("daemon.token");
    fs::read_to_string(&path)
        .map(|s| s.trim().to_string())
        .map_err(|_| format!("Daemon token not found at {}", path.display()))
}

fn daemon_healthy(token: &str) -> bool {
    let nonce = format!(
        "{:x}{:x}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0),
        std::process::id()
    );
    let mut stream = match TcpStream::connect_timeout(
        &"127.0.0.1:47821".parse().unwrap(),
        Duration::from_millis(400),
    ) {
        Ok(stream) => stream,
        Err(err) => {
            eprintln!("daemon health connect failed: {err}");
            return false;
        }
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    let request = format!(
        "GET /v1/identify?nonce={nonce} HTTP/1.1\r\nHost: 127.0.0.1:47821\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut buf = Vec::new();
    let _ = stream.read_to_end(&mut buf);
    let text = String::from_utf8_lossy(&buf);
    let Some((_, body)) = text.split_once("\r\n\r\n") else {
        return false;
    };
    let proof = body
        .split("\"proof\":\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .unwrap_or("");
    let mut mac = match HmacSha256::new_from_slice(token.as_bytes()) {
        Ok(mac) => mac,
        Err(_) => return false,
    };
    mac.update(nonce.as_bytes());
    let expected = mac
        .finalize()
        .into_bytes()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    proof == expected
}

fn sidecar_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let name = if cfg!(windows) {
        "jobseeker-daemon.exe"
    } else {
        "jobseeker-daemon"
    };
    let candidate = dir.join(name);
    if candidate.exists() {
        return Some(candidate);
    }
    None
}

fn daemon_script(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("JOBSEEKER_V2_DAEMON_SCRIPT") {
        let path = PathBuf::from(explicit);
        if path.exists() {
            return Some(path);
        }
    }
    if let Ok(resource) = app.path().resource_dir() {
        let bundled = resource.join("daemon.mjs");
        if bundled.exists() {
            return Some(bundled);
        }
        let nested = resource.join("resources").join("daemon.mjs");
        if nested.exists() {
            return Some(nested);
        }
    }
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/daemon.mjs");
    if dev.exists() {
        return Some(dev);
    }
    None
}

fn spawn_daemon(app: &tauri::AppHandle) {
    if let Ok(token) = read_token() {
        if daemon_healthy(&token) {
            return;
        }
    }
    let Some(sidecar) = sidecar_path() else {
        return;
    };
    let Some(script) = daemon_script(app) else {
        return;
    };
    let mut cmd = Command::new(sidecar);
    cmd.arg(script)
        .arg("daemon")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Ok(home) = std::env::var("JOBSEEKER_V2_HOME") {
        cmd.env("JOBSEEKER_V2_HOME", home);
    }
    if let Ok(child) = cmd.spawn() {
        if let Some(state) = app.try_state::<DaemonChild>() {
            *state.0.lock().unwrap() = Some(child);
        }
        std::thread::sleep(Duration::from_millis(800));
    }
}

fn stop_daemon(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<DaemonChild>() {
        if let Some(mut child) = state.0.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn http_exchange(
    token: &str,
    method: &str,
    path: &str,
    body: Option<&str>,
) -> Result<(u16, String), String> {
    let mut stream = TcpStream::connect_timeout(
        &"127.0.0.1:47821".parse().unwrap(),
        Duration::from_millis(800),
    )
    .map_err(|err| format!("daemon connect failed: {err}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(20)));
    let payload = body.unwrap_or("");
    let request = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:47821\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}",
        payload.len()
    );
    stream
        .write_all(request.as_bytes())
        .map_err(|err| format!("daemon write failed: {err}"))?;
    let mut buf = Vec::new();
    stream
        .read_to_end(&mut buf)
        .map_err(|err| format!("daemon read failed: {err}"))?;
    let text = String::from_utf8_lossy(&buf);
    let (head, rest) = text
        .split_once("\r\n\r\n")
        .ok_or_else(|| "daemon returned a malformed response".to_string())?;
    let status = head
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok())
        .unwrap_or(500);
    let body = if head
        .to_ascii_lowercase()
        .contains("transfer-encoding: chunked")
    {
        decode_chunked(rest)
    } else {
        rest.to_string()
    };
    Ok((status, body))
}

fn decode_chunked(input: &str) -> String {
    let mut rest = input;
    let mut out = String::new();
    while let Some((size_line, after)) = rest.split_once("\r\n") {
        let size = usize::from_str_radix(size_line.trim(), 16).unwrap_or(0);
        if size == 0 {
            break;
        }
        if after.len() < size {
            out.push_str(after);
            break;
        }
        out.push_str(&after[..size]);
        rest = after.get(size + 2..).unwrap_or("");
    }
    out
}

#[tauri::command]
fn daemon_request(
    app: tauri::AppHandle,
    method: String,
    path: String,
    body: Option<String>,
) -> Result<serde_json::Value, String> {
    let conn = daemon_connection(app)?;
    if !matches!(method.as_str(), "GET" | "POST" | "PUT") {
        return Err("Unsupported method".into());
    }
    if !path.starts_with("/v1/") || path.bytes().any(|b| b.is_ascii_control() || b == b' ') {
        return Err("Only local API paths are allowed".into());
    }
    let (status, text) = http_exchange(&conn.token, &method, &path, body.as_deref())?;
    let value: serde_json::Value =
        serde_json::from_str(&text).unwrap_or_else(|_| serde_json::json!({ "error": text }));
    if status >= 400 {
        let message = value
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("Request failed");
        return Err(message.to_string());
    }
    Ok(value)
}

#[tauri::command]
fn daemon_connection(app: tauri::AppHandle) -> Result<DaemonConnection, String> {
    spawn_daemon(&app);
    for _ in 0..10 {
        match read_token() {
            Ok(token) => {
                if daemon_healthy(&token) {
                    return Ok(DaemonConnection {
                        base_url: "http://127.0.0.1:47821".into(),
                        token,
                    });
                }
            }
            Err(err) => eprintln!("daemon token: {err}"),
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    Err("Local daemon is not reachable on 127.0.0.1:47821".into())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(DaemonChild(Mutex::new(None)))
        .setup(|app| {
            spawn_daemon(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![daemon_connection, daemon_request])
        .build(tauri::generate_context!())
        .expect("error while building JobSeeker")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                stop_daemon(app);
            }
        });
}
