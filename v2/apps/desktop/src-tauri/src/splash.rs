//! A small native window shown at process entry, before WebView2 exists.

#[cfg(windows)]
mod windows_splash {
    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        BeginPaint, EndPaint, FillRect, GetStockObject, SetBkMode, SetTextColor, TextOutW,
        PAINTSTRUCT, TRANSPARENT, WHITE_BRUSH,
    };
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetClientRect,
        GetMessageW, GetSystemMetrics, LoadCursorW, PostMessageW, PostQuitMessage, RegisterClassW,
        ShowWindow, TranslateMessage, CS_HREDRAW, CS_VREDRAW, IDC_ARROW, MSG, SM_CXSCREEN,
        SM_CYSCREEN, SW_SHOWNOACTIVATE, WM_CLOSE, WM_DESTROY, WM_PAINT, WNDCLASSW, WS_CAPTION,
        WS_EX_TOOLWINDOW, WS_POPUP, WS_VISIBLE,
    };

    static SHOWN: AtomicBool = AtomicBool::new(false);
    static CLOSE_REQUESTED: AtomicBool = AtomicBool::new(false);
    static SPLASH: AtomicIsize = AtomicIsize::new(0);

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_PAINT => {
                let mut paint: PAINTSTRUCT = std::mem::zeroed();
                let hdc = BeginPaint(hwnd, &mut paint);
                let mut rect = RECT {
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: 0,
                };
                let _ = GetClientRect(hwnd, &mut rect);
                let brush = GetStockObject(WHITE_BRUSH);
                let _ = FillRect(hdc, &rect, brush as _);
                let _ = SetBkMode(hdc, TRANSPARENT as i32);
                let _ = SetTextColor(hdc, 0x0020_2020);
                let title = wide("JobSeeker");
                let detail = wide("Starting…");
                let _ = TextOutW(hdc, 24, 22, title.as_ptr(), (title.len() - 1) as i32);
                let _ = TextOutW(hdc, 24, 48, detail.as_ptr(), (detail.len() - 1) as i32);
                let _ = EndPaint(hwnd, &paint);
                0
            }
            WM_CLOSE => {
                let _ = DestroyWindow(hwnd);
                0
            }
            WM_DESTROY => {
                SPLASH.store(0, Ordering::SeqCst);
                PostQuitMessage(0);
                0
            }
            _ => DefWindowProcW(hwnd, msg, wparam, lparam),
        }
    }

    pub fn show() {
        if SHOWN.swap(true, Ordering::SeqCst) {
            return;
        }
        std::thread::spawn(|| unsafe {
            let class_name = wide("JobSeekerSplash");
            let title = wide("JobSeeker");
            let instance = GetModuleHandleW(std::ptr::null());
            let class = WNDCLASSW {
                style: CS_HREDRAW | CS_VREDRAW,
                lpfnWndProc: Some(wnd_proc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: instance,
                hIcon: std::ptr::null_mut(),
                hCursor: LoadCursorW(std::ptr::null_mut(), IDC_ARROW),
                hbrBackground: GetStockObject(WHITE_BRUSH) as _,
                lpszMenuName: std::ptr::null(),
                lpszClassName: class_name.as_ptr(),
            };
            if RegisterClassW(&class) == 0 {
                return;
            }
            let width = 320;
            let height = 120;
            let screen_w = GetSystemMetrics(SM_CXSCREEN);
            let screen_h = GetSystemMetrics(SM_CYSCREEN);
            let x = ((screen_w - width) / 2).max(0);
            let y = ((screen_h - height) / 2).max(0);
            let hwnd = CreateWindowExW(
                WS_EX_TOOLWINDOW,
                class_name.as_ptr(),
                title.as_ptr(),
                WS_POPUP | WS_CAPTION | WS_VISIBLE,
                x,
                y,
                width,
                height,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                instance,
                std::ptr::null(),
            );
            if hwnd.is_null() {
                return;
            }
            SPLASH.store(hwnd as isize, Ordering::SeqCst);
            if CLOSE_REQUESTED.load(Ordering::SeqCst) {
                let _ = DestroyWindow(hwnd);
            } else {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                crate::write_startup_marker("startup-splash-ms");
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    pub fn close() {
        CLOSE_REQUESTED.store(true, Ordering::SeqCst);
        let hwnd = SPLASH.load(Ordering::SeqCst);
        if hwnd != 0 {
            unsafe {
                let _ = PostMessageW(hwnd as HWND, WM_CLOSE, 0, 0);
            }
        }
    }
}

pub fn show() {
    #[cfg(windows)]
    windows_splash::show();
}

pub fn close() {
    #[cfg(windows)]
    windows_splash::close();
}
