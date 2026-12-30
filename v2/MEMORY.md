# Desktop memory

Idle memory is the resident set of the desktop shell, its web view processes, and the local daemon, while the app sits on Today.

## Windows 11 VM

| Build                                 | Screen     |   Shell |  Daemon |  WebView |    Total |
| ------------------------------------- | ---------- | ------: | ------: | -------: | -------: |
| `aa40af7`, before the memory changes  | Today idle | 30.5 MB | 54.9 MB | 307.9 MB | 393.3 MB |
| `381e8e0`, after the WebView2 changes | Today idle |         |         |          |   229 MB |
| `381e8e0`, after the WebView2 changes | Daily run  |         |         |          |   199 MB |

The r10 Windows VM measurement of `381e8e0` is 229 MB idle on Today. That is under the original **300 MB** target. The earlier 420 MB proposal is withdrawn.

## Windows CI gate

Windows CI still logs the full working-set series for the first minute: shell, daemon, WebView2, and the total, at 5, 10, 15, 20, 30, 45, and 60 seconds. The gate itself is two checks:

- peak private bytes over that minute must be under 300 MB
- working set at the 60 second sample must be under 300 MB

The first 20 seconds of working set are not gated. On the Windows runner, that early peak is mostly shared WebView2 pages that Windows trims lazily. On `9ad6013` the working set was 351.2 MB at 5 seconds and stayed near 347 MB through 20 seconds, then fell to 127.7 MB at 30 seconds. Private bytes stayed between 132.3 MB and 141 MB for the whole minute, and the 60 second working set was 168.5 MB. Private bytes measure the memory this app owns. Working set in the opening seconds also counts shared pages the process has not released yet, so it is the wrong number to fail on during that window. The logged series is kept so a later rise in working set is still visible.

kiosk1 r11 measured `8096d29` at 347 to 375 MB idle on Today. kiosk1 r12 measured `9f9e8bc` at 390.9 MB working set after 30 s idle, with WebView2 at 305 MB, then 178 MB at one minute and 134 MB at two minutes. Settings already loads only when that screen is opened.

## What changed

- Windows WebView2 arguments keep the existing wry defaults and add `--renderer-process-limit=1`, `--disable-background-networking`, and disabled Translate, Media Router, Optimization Hints, and interest-feed suggestions. GPU rasterization stays on.
- When the window is unfocused, idle for 3 seconds, or minimized, the shell sets `MemoryUsageTargetLevel` to Low on `ICoreWebView2_19`. The low target is also set when setup finishes, when the first page finishes loading, and when Today becomes interactive. Focus no longer restores Normal. `TrySuspend` still runs only while the window is minimized.
- The renderer process limit is 1.
- Today stays in the first bundle. Settings and the other screens load on demand. Settings data is fetched 1.5 s after Today is ready.

## Linux debug build, Today idle

Measured on this Linux machine with a debug desktop build, before the Windows VM retest. Linux uses WebKitGTK, so these numbers are not the Windows target.

| Sample                  |    Shell | Network process | Web process |    Total |
| ----------------------- | -------: | --------------: | ----------: | -------: |
| Before, Today idle      | 171.7 MB |         47.2 MB |    297.9 MB | 516.7 MB |
| After, Today idle       | 174.4 MB |         47.5 MB |    297.3 MB | 519.2 MB |
| After, window minimized | 173.8 MB |         47.6 MB |    295.4 MB | 516.7 MB |
