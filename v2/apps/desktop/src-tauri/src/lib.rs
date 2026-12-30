use hmac::{Hmac, Mac};
use serde::Serialize;
use sha2::Sha256;
mod splash;

use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::sync::OnceLock;
use std::time::Instant;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{LogicalPosition, LogicalSize, Manager, RunEvent, WindowEvent};

type HmacSha256 = Hmac<Sha256>;

#[derive(Serialize)]
struct DaemonConnection {
    #[serde(rename = "baseUrl")]
    base_url: String,
    token: String,
}

struct DaemonChild(Mutex<Option<Child>>);
struct DaemonStopping(AtomicBool);
const DAEMON_RESTART_LIMIT: u32 = 3;

#[cfg(windows)]
struct KillOnCloseJob(Mutex<Option<isize>>);

#[cfg(windows)]
fn assign_kill_on_close(child: &Child) -> Option<isize> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            eprintln!("job object creation failed; sidecar kill-on-close is not guaranteed");
            return None;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let ok = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        if ok == 0 {
            eprintln!("job object limit setup failed; sidecar kill-on-close is not guaranteed");
            CloseHandle(job);
            return None;
        }
        if AssignProcessToJobObject(job, child.as_raw_handle() as HANDLE) == 0 {
            eprintln!("job object assignment failed; sidecar kill-on-close is not guaranteed");
            CloseHandle(job);
            return None;
        }
        Some(job as isize)
    }
}

#[cfg(windows)]
fn assign_child_to_existing_job(job: isize, child: &Child) -> bool {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
    unsafe { AssignProcessToJobObject(job as _, child.as_raw_handle() as HANDLE) != 0 }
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

fn daemon_script_beside_exe() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("JOBSEEKER_V2_DAEMON_SCRIPT") {
        let path = PathBuf::from(explicit);
        if path.exists() {
            return Some(path);
        }
    }
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    for candidate in [
        dir.join("daemon.mjs"),
        dir.join("resources").join("daemon.mjs"),
    ] {
        if candidate.exists() {
            return Some(candidate);
        }
    }
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/daemon.mjs");
    if dev.exists() {
        return Some(dev);
    }
    None
}

fn daemon_script(app: &tauri::AppHandle) -> Option<PathBuf> {
    if let Some(path) = daemon_script_beside_exe() {
        return Some(path);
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

fn daemon_child_running(app: &tauri::AppHandle) -> bool {
    let Some(state) = app.try_state::<DaemonChild>() else {
        return false;
    };
    let mut slot = state.0.lock().unwrap();
    match slot.as_mut().map(|child| child.try_wait()) {
        Some(Ok(None)) => true,
        Some(Ok(Some(_))) => {
            *slot = None;
            false
        }
        _ => false,
    }
}

fn early_daemon() -> &'static Mutex<Option<Child>> {
    static SLOT: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

fn launch_sidecar(script: PathBuf) -> Option<Child> {
    let sidecar = sidecar_path()?;
    let mut cmd = Command::new(sidecar);
    cmd.arg(script)
        .arg("daemon")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Ok(home) = std::env::var("JOBSEEKER_V2_HOME") {
        cmd.env("JOBSEEKER_V2_HOME", home);
    }
    cmd.env("JOBSEEKER_PARENT_PID", std::process::id().to_string());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn().ok()
}

fn early_launch_done() -> &'static AtomicBool {
    static FLAG: OnceLock<AtomicBool> = OnceLock::new();
    FLAG.get_or_init(|| AtomicBool::new(false))
}

fn start_daemon_early() {
    early_launch_done().store(false, Ordering::SeqCst);
    std::thread::spawn(|| {
        if let Ok(token) = read_token() {
            if daemon_healthy(&token) {
                write_startup_marker("startup-daemon-ms");
                early_launch_done().store(true, Ordering::SeqCst);
                return;
            }
        }
        if let Some(script) = daemon_script_beside_exe() {
            if let Some(child) = launch_sidecar(script) {
                *early_daemon().lock().unwrap() = Some(child);
            }
        }
        early_launch_done().store(true, Ordering::SeqCst);
        for _ in 0..300 {
            if let Ok(token) = read_token() {
                if daemon_healthy(&token) {
                    write_startup_marker("startup-daemon-ms");
                    return;
                }
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    });
}

fn adopt_early_daemon(app: &tauri::AppHandle) -> bool {
    let Some(child) = early_daemon().lock().unwrap().take() else {
        return false;
    };
    keep_sidecar(app, child);
    true
}

fn keep_sidecar(app: &tauri::AppHandle, child: Child) {
    #[cfg(windows)]
    let mut child = child;
    #[cfg(windows)]
    {
        let mut in_job = false;
        if let Some(state) = app.try_state::<KillOnCloseJob>() {
            let mut slot = state.0.lock().unwrap();
            if let Some(job) = *slot {
                in_job = assign_child_to_existing_job(job, &child);
                if !in_job {
                    eprintln!("second sidecar could not join the existing job object; stopping it");
                }
            } else if let Some(job) = assign_kill_on_close(&child) {
                *slot = Some(job);
                in_job = true;
            } else {
                eprintln!("job object creation failed; sidecar kill-on-close is not guaranteed");
            }
        } else if let Some(job) = assign_kill_on_close(&child) {
            in_job = true;
            let _ = job;
        } else {
            eprintln!("job object assignment failed; sidecar kill-on-close is not guaranteed");
        }
        if !in_job {
            let _ = child.kill();
            let _ = child.wait();
            return;
        }
    }
    if let Some(state) = app.try_state::<DaemonChild>() {
        *state.0.lock().unwrap() = Some(child);
    }
}

fn spawn_daemon(app: &tauri::AppHandle) {
    if app
        .try_state::<DaemonStopping>()
        .map(|state| state.0.load(Ordering::SeqCst))
        .unwrap_or(false)
    {
        return;
    }
    if daemon_child_running(app) {
        return;
    }
    if adopt_early_daemon(app) {
        return;
    }
    if !early_launch_done().load(Ordering::SeqCst) {
        return;
    }
    if let Ok(token) = read_token() {
        if daemon_healthy(&token) {
            return;
        }
    }
    let Some(script) = daemon_script(app) else {
        return;
    };
    if let Some(child) = launch_sidecar(script) {
        keep_sidecar(app, child);
    }
}

#[cfg(windows)]
fn software_display_only() -> bool {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    let mut names = Vec::new();
    for index in 0..8 {
        let subkey = format!(
            "SYSTEM\\CurrentControlSet\\Control\\Class\\{{4d36e968-e325-11ce-bfc1-08002be10318}}\\{index:04}"
        );
        let subkey: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
        let value: Vec<u16> = "DriverDesc"
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect();
        let mut buffer = [0u16; 256];
        let mut size = (buffer.len() * 2) as u32;
        let status = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                subkey.as_ptr(),
                value.as_ptr(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                buffer.as_mut_ptr().cast(),
                &mut size,
            )
        };
        if status != 0 {
            continue;
        }
        let len = buffer
            .iter()
            .position(|unit| *unit == 0)
            .unwrap_or(buffer.len());
        names.push(String::from_utf16_lossy(&buffer[..len]).to_ascii_lowercase());
    }
    !names.is_empty()
        && names.iter().all(|name| {
            name.contains("basic render")
                || name.contains("basic display")
                || name.contains("hyper-v")
                || name.contains("remote display")
                || name.contains("virtual display")
        })
}

fn warm_webview_data_dir() {
    #[cfg(windows)]
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let _ = fs::create_dir_all(PathBuf::from(local).join("ai.jobseeker.desktop"));
    }
}

fn warm_webview_runtime() {
    std::thread::spawn(|| {
        warm_webview_data_dir();
        #[cfg(windows)]
        {
            use windows_sys::Win32::System::LibraryLoader::LoadLibraryW;
            let name: Vec<u16> = "WebView2Loader.dll"
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();
            unsafe {
                let _ = LoadLibraryW(name.as_ptr());
            }
        }
    });
}

fn apply_webview_flags(context: &mut tauri::Context) {
    let Some(window) = context.config_mut().app.windows.first_mut() else {
        return;
    };
    let mut args = window.additional_browser_args.clone().unwrap_or_default();
    let force_gpu = std::env::var("JOBSEEKER_FORCE_GPU").unwrap_or_default();
    let extra = std::env::var("JOBSEEKER_WEBVIEW_FLAGS").unwrap_or_default();
    let software = {
        #[cfg(windows)]
        {
            software_display_only()
        }
        #[cfg(not(windows))]
        {
            false
        }
    };
    let disable_gpu = if force_gpu == "1" {
        false
    } else if force_gpu == "0" {
        true
    } else {
        software
    };
    if disable_gpu {
        args.push_str(" --disable-gpu --disable-gpu-compositing");
    }
    if !extra.trim().is_empty() {
        args.push(' ');
        args.push_str(extra.trim());
    }
    window.additional_browser_args = Some(args.clone());
    let mode = if disable_gpu { "software" } else { "gpu" };
    let line = format!(
        "mode={mode} force_gpu={} software_display={} flags={args}",
        if force_gpu.is_empty() { "unset" } else { &force_gpu },
        software
    );
    let _ = fs::write(home_dir().join("startup-webview-mode"), &line);
    eprintln!("webview {line}");
}

fn idle_generation() -> &'static AtomicU64 {
    static GEN: OnceLock<AtomicU64> = OnceLock::new();
    GEN.get_or_init(|| AtomicU64::new(0))
}

fn bump_idle_generation() -> u64 {
    idle_generation().fetch_add(1, Ordering::SeqCst) + 1
}

fn set_webview_memory(app: &tauri::AppHandle, low: bool, suspend: bool) {
    #[cfg(windows)]
    {
        let Some(webview) = app.get_webview_window("main") else {
            return;
        };
        let applied = webview.with_webview(move |platform| {
            use webview2_com::Microsoft::Web::WebView2::Win32::{
                ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL,
            };
            use windows_core::Interface;
            let controller = platform.controller();
            unsafe {
                let Ok(core) = controller.CoreWebView2() else {
                    return;
                };
                let Ok(core19) = core.cast::<ICoreWebView2_19>() else {
                    return;
                };
                let level = COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL(if low { 1 } else { 0 });
                let _ = core19.SetMemoryUsageTargetLevel(level);
                if suspend {
                    let _ = controller.SetIsVisible(false);
                    let handler = webview2_com::TrySuspendCompletedHandler::create(Box::new(
                        |_result, _suspended| Ok(()),
                    ));
                    let _ = core19.TrySuspend(&handler);
                } else {
                    let _ = core19.Resume();
                    let _ = controller.SetIsVisible(true);
                }
            }
        });
        if applied.is_err() {
            let retry = app.clone();
            std::thread::spawn(move || {
                for _ in 0..20 {
                    std::thread::sleep(Duration::from_millis(100));
                    set_webview_memory(&retry, low, suspend);
                    break;
                }
            });
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (app, low, suspend);
    }
}

fn schedule_idle_memory(app: tauri::AppHandle) {
    let generation = bump_idle_generation();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        if idle_generation().load(Ordering::SeqCst) != generation {
            return;
        }
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        if window.is_minimized().unwrap_or(false) {
            return;
        }
        set_webview_memory(&app, true, false);
    });
}

fn fit_window_to_work_area(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };
    let scale = window
        .scale_factor()
        .unwrap_or_else(|_| monitor.scale_factor());
    let area = monitor.work_area();
    let work_x = (area.position.x as f64) / scale;
    let work_y = (area.position.y as f64) / scale;
    let work_w = (area.size.width as f64) / scale;
    let work_h = (area.size.height as f64) / scale;
    let inner = window.inner_size().ok();
    let outer = window.outer_size().ok();
    let deco_w = match (inner, outer) {
        (Some(inner), Some(outer)) if outer.width > inner.width => {
            ((outer.width - inner.width) as f64) / scale
        }
        _ => 16.0,
    };
    let deco_h = match (inner, outer) {
        (Some(inner), Some(outer)) if outer.height > inner.height => {
            ((outer.height - inner.height) as f64) / scale
        }
        _ => 40.0,
    };
    let max_w = (work_w - deco_w).floor().max(1.0);
    let max_h = (work_h - deco_h).floor().max(1.0);
    let width = 1180f64.min(max_w).max(1024f64.min(max_w));
    let min_height = if max_h >= 700.0 { 700.0 } else { max_h };
    let height = 740f64.min(max_h).max(min_height);
    let _ = window.set_size(LogicalSize::new(width, height));
    let outer_w = width + deco_w;
    let outer_h = height + deco_h;
    let x = work_x + ((work_w - outer_w) / 2.0).max(0.0);
    let y = work_y + ((work_h - outer_h) / 2.0).max(0.0);
    let _ = window.set_position(LogicalPosition::new(x, y));
}

fn stop_daemon(app: &tauri::AppHandle) {
    if let Some(stopping) = app.try_state::<DaemonStopping>() {
        stopping.0.store(true, Ordering::SeqCst);
    }
    if let Some(state) = app.try_state::<DaemonChild>() {
        if let Some(mut child) = state.0.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    if let Some(mut child) = early_daemon().lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn watch_daemon(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut restarts = 0u32;
        loop {
            std::thread::sleep(Duration::from_millis(500));
            let stopping = app
                .try_state::<DaemonStopping>()
                .map(|state| state.0.load(Ordering::SeqCst))
                .unwrap_or(true);
            if stopping {
                break;
            }
            let exited = {
                let Some(state) = app.try_state::<DaemonChild>() else {
                    break;
                };
                let mut slot = state.0.lock().unwrap();
                match slot.as_mut().map(|child| child.try_wait()) {
                    Some(Ok(Some(status))) => {
                        *slot = None;
                        Some(status)
                    }
                    _ => None,
                }
            };
            let Some(status) = exited else {
                continue;
            };
            eprintln!("daemon stopped: {status}");
            if restarts >= DAEMON_RESTART_LIMIT {
                eprintln!("daemon stopped and was not restarted");
                break;
            }
            restarts += 1;
            let backoff = Duration::from_millis(400 * 2u64.pow(restarts - 1));
            std::thread::sleep(backoff);
            let stopping = app
                .try_state::<DaemonStopping>()
                .map(|state| state.0.load(Ordering::SeqCst))
                .unwrap_or(true);
            if stopping {
                break;
            }
            spawn_daemon(&app);
        }
    });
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
async fn daemon_request(
    app: tauri::AppHandle,
    method: String,
    path: String,
    body: Option<String>,
) -> Result<serde_json::Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let conn = connect_daemon(&app)?;
        if !matches!(method.as_str(), "GET" | "POST" | "PUT" | "DELETE") {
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
    })
    .await
    .map_err(|err| format!("daemon request failed: {err}"))?
}

fn connect_daemon(app: &tauri::AppHandle) -> Result<DaemonConnection, String> {
    spawn_daemon(app);
    for _ in 0..40 {
        match read_token() {
            Ok(token) => {
                if daemon_healthy(&token) {
                    write_startup_marker("startup-daemon-ms");
                    return Ok(DaemonConnection {
                        base_url: "http://127.0.0.1:47821".into(),
                        token,
                    });
                }
            }
            Err(err) => eprintln!("daemon token: {err}"),
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Err("Local daemon is not reachable on 127.0.0.1:47821".into())
}

#[tauri::command]
async fn daemon_connection(app: tauri::AppHandle) -> Result<DaemonConnection, String> {
    tauri::async_runtime::spawn_blocking(move || connect_daemon(&app))
        .await
        .map_err(|err| format!("daemon connection failed: {err}"))?
}

fn process_started() -> Instant {
    static START: OnceLock<Instant> = OnceLock::new();
    *START.get_or_init(Instant::now)
}

pub(crate) fn write_startup_marker(name: &str) {
    let path = home_dir().join(name);
    let Ok(mut file) = OpenOptions::new().write(true).create_new(true).open(&path) else {
        return;
    };
    let _ = write!(file, "{}", process_started().elapsed().as_millis());
}

fn reset_startup_markers() {
    let home = home_dir();
    for name in [
        "startup-entry-ms",
        "startup-splash-ms",
        "startup-builder-ms",
        "startup-setup-begin-ms",
        "startup-setup-ms",
        "startup-webview-ms",
        "startup-daemon-ms",
        "startup-ready",
        "startup-first-paint-ms",
        "startup-webview-mode",
        "startup-launch-id",
    ] {
        let _ = fs::remove_file(home.join(name));
    }
}

pub fn mark_process_entry() {
    let _ = process_started();
    let _ = fs::create_dir_all(home_dir());
    reset_startup_markers();
    write_startup_marker("startup-entry-ms");
    let launch_id = format!(
        "{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    );
    let _ = fs::write(home_dir().join("startup-launch-id"), launch_id);
    splash::show();
    warm_webview_runtime();
}

fn watch_daemon_ready(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        for _ in 0..300 {
            if let Ok(token) = read_token() {
                if daemon_healthy(&token) {
                    write_startup_marker("startup-daemon-ms");
                    return;
                }
            }
            spawn_daemon(&app);
            std::thread::sleep(Duration::from_millis(50));
        }
    });
}

#[tauri::command]
fn mark_first_paint() -> Result<(), String> {
    write_startup_marker("startup-first-paint-ms");
    Ok(())
}

#[tauri::command]
fn mark_ready(app: tauri::AppHandle) -> Result<(), String> {
    write_startup_marker("startup-ready");
    splash::close();
    set_webview_memory(&app, true, false);
    schedule_idle_memory(app.clone());
    std::thread::spawn(move || {
        for _ in 0..10 {
            std::thread::sleep(Duration::from_millis(200));
            set_webview_memory(&app, true, false);
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = process_started();
    let _ = fs::create_dir_all(home_dir());
    if !home_dir().join("startup-entry-ms").exists() {
        mark_process_entry();
    }
    warm_webview_data_dir();
    start_daemon_early();
    let mut context = tauri::generate_context!();
    apply_webview_flags(&mut context);
    write_startup_marker("startup-builder-ms");
    tauri::Builder::default()
        .manage(DaemonChild(Mutex::new(None)))
        .manage(DaemonStopping(AtomicBool::new(false)))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            write_startup_marker("startup-setup-begin-ms");
            #[cfg(windows)]
            app.manage(KillOnCloseJob(Mutex::new(None)));
            spawn_daemon(app.handle());
            watch_daemon(app.handle().clone());
            watch_daemon_ready(app.handle().clone());
            fit_window_to_work_area(app.handle());
            set_webview_memory(app.handle(), true, false);
            write_startup_marker("startup-setup-ms");
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                write_startup_marker("startup-webview-ms");
                splash::close();
                set_webview_memory(webview.app_handle(), true, false);
                schedule_idle_memory(webview.app_handle().clone());
            }
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Focused(true)) {
                static REFIT_AFTER_SHOW: AtomicBool = AtomicBool::new(false);
                if !REFIT_AFTER_SHOW.swap(true, Ordering::SeqCst) {
                    fit_window_to_work_area(window.app_handle());
                    splash::close();
                }
                set_webview_memory(window.app_handle(), true, false);
                schedule_idle_memory(window.app_handle().clone());
            }
            if matches!(event, WindowEvent::Focused(false)) {
                let minimized = window.is_minimized().unwrap_or(false);
                bump_idle_generation();
                set_webview_memory(window.app_handle(), true, minimized);
            }
            if matches!(
                event,
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed
            ) {
                stop_daemon(window.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            daemon_connection,
            daemon_request,
            mark_ready,
            mark_first_paint
        ])
        .build(context)
        .expect("error while building JobSeeker")
        .run(|app, event| {
            if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
                stop_daemon(app);
            }
        });
}
