use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};

#[derive(Serialize)]
struct DaemonConnection {
    #[serde(rename = "baseUrl")]
    base_url: String,
    token: String,
}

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

fn daemon_cli_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(explicit) = std::env::var("JOBSEEKER_V2_DAEMON") {
        candidates.push(PathBuf::from(explicit));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("packages/daemon/dist/cli.js"));
        candidates.push(cwd.join("../packages/daemon/dist/cli.js"));
        candidates.push(cwd.join("../../packages/daemon/dist/cli.js"));
        candidates.push(cwd.join("v2/packages/daemon/dist/cli.js"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("../../../../packages/daemon/dist/cli.js"));
            candidates.push(dir.join("../../../packages/daemon/dist/cli.js"));
            candidates.push(dir.join("daemon/cli.js"));
        }
    }
    candidates
}

fn daemon_healthy(token: &str) -> bool {
    let output = Command::new(if cfg!(windows) { "curl.exe" } else { "curl" })
        .args([
            "-s",
            "-o",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
            "-w",
            "%{http_code}",
            "-H",
            &format!("Authorization: Bearer {token}"),
            "http://127.0.0.1:47821/v1/health",
        ])
        .output();
    matches!(output, Ok(out) if String::from_utf8_lossy(&out.stdout).trim() == "200")
}

fn spawn_daemon() {
    if let Ok(token) = read_token() {
        if daemon_healthy(&token) {
            return;
        }
    }

    for cli in daemon_cli_candidates() {
        if cli.exists() {
            let mut cmd = Command::new("node");
            cmd.arg(&cli)
                .arg("daemon")
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            if let Ok(home) = std::env::var("JOBSEEKER_V2_HOME") {
                cmd.env("JOBSEEKER_V2_HOME", home);
            }
            let _ = cmd.spawn();
            std::thread::sleep(std::time::Duration::from_millis(800));
            return;
        }
    }
}

#[tauri::command]
fn daemon_connection() -> Result<DaemonConnection, String> {
    spawn_daemon();
    let token = read_token()?;
    if !daemon_healthy(&token) {
        return Err("Local daemon is not reachable on 127.0.0.1:47821".into());
    }
    Ok(DaemonConnection {
        base_url: "http://127.0.0.1:47821".into(),
        token,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    spawn_daemon();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![daemon_connection])
        .run(tauri::generate_context!())
        .expect("error while running JobSeeker");
}
