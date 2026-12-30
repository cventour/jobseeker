# Desktop memory

Idle memory is the resident set of the desktop shell, its web view processes, and the local daemon, while the app sits on Today.

## Windows 11 VM

| Build                                 | Screen     |   Shell |  Daemon |  WebView |    Total |
| ------------------------------------- | ---------- | ------: | ------: | -------: | -------: |
| `aa40af7`, before the memory changes  | Today idle | 30.5 MB | 54.9 MB | 307.9 MB | 393.3 MB |
| `381e8e0`, after the WebView2 changes | Today idle |         |         |          |   229 MB |
| `381e8e0`, after the WebView2 changes | Daily run  |         |         |          |   199 MB |

The r10 Windows VM measurement of `381e8e0` is 229 MB idle on Today. That is under the original **300 MB** target. The earlier 420 MB proposal is withdrawn.

kiosk1 r11 measured `8096d29` at 347 to 375 MB idle on Today. The source change from `0ec6c39` to `8096d29` does not load Playwright at startup and does not add a large in-memory cache. A Linux debug launch of the current shell measured the daemon at 69 MB, with no Playwright mappings. The WebView2 versus daemon split on Windows still needs the kiosk1 rerun. Settings now loads only when that screen is opened.

## What changed

- Windows WebView2 arguments keep the existing wry defaults and add `--renderer-process-limit=2`, `--disable-background-networking`, and disabled Translate, Media Router, Optimization Hints, and interest-feed suggestions. GPU rasterization stays on.
- When the window is minimized, the shell sets `MemoryUsageTargetLevel` to Low on `ICoreWebView2_19` and calls `TrySuspend`. Restoring the window resumes the web view and sets the level back to Normal.
- Today and Settings stay in the first bundle. The other screens load on demand.

## Linux debug build, Today idle

Measured on this Linux machine with a debug desktop build, before the Windows VM retest. Linux uses WebKitGTK, so these numbers are not the Windows target.

| Sample                  |    Shell | Network process | Web process |    Total |
| ----------------------- | -------: | --------------: | ----------: | -------: |
| Before, Today idle      | 171.7 MB |         47.2 MB |    297.9 MB | 516.7 MB |
| After, Today idle       | 174.4 MB |         47.5 MB |    297.3 MB | 519.2 MB |
| After, window minimized | 173.8 MB |         47.6 MB |    295.4 MB | 516.7 MB |
