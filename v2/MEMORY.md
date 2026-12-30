# Desktop memory

Idle memory is measured as resident set size of the desktop shell, its web view processes, and the local daemon. The 300 MB target is for that total while the app sits on Today.

## Windows 11 VM, installed app, Today idle

Measured on the Windows VM retest of `aa40af7`, before the memory changes in this slice:

| Process         |      RSS |
| --------------- | -------: |
| `jobseeker.exe` |  30.5 MB |
| daemon          |  54.9 MB |
| WebView2        | 307.9 MB |
| Total           | 393.3 MB |

WebView2 alone is already above 300 MB. The shell and daemon add about 85 MB on top of that. A 300 MB idle total is not realistic while the desktop app uses WebView2.

## What changed

- Windows WebView2 arguments keep the existing wry defaults and add `--renderer-process-limit=2`, `--disable-background-networking`, and disabled Translate, Media Router, Optimization Hints, and interest-feed suggestions. GPU rasterization stays on.
- When the window is minimized, the shell sets `MemoryUsageTargetLevel` to Low on `ICoreWebView2_19` and calls `TrySuspend`. Restoring the window resumes the web view and sets the level back to Normal.
- Today and Settings stay in the first bundle, so the first Settings open does not wait on a lazy chunk. The other screens load on demand. The first JavaScript bundle went from 266 KB to 248 KB.
- The UI keeps only the small settings cache used to paint Settings immediately. It does not keep a second copy of roles, mail, or CV text.

These Windows suspend calls cannot be exercised on this Linux builder. They compile on the Windows CI job.

## Linux debug build, Today idle

Measured on this Linux machine with a debug desktop build. Debug symbols inflate the shell. Linux uses WebKitGTK, so the WebView2 arguments and suspend calls do not apply. The numbers show whether lazy loading changed the idle web process.

| Sample                  |    Shell | Network process | Web process |    Total |
| ----------------------- | -------: | --------------: | ----------: | -------: |
| Before, Today idle      | 171.7 MB |         47.2 MB |    297.9 MB | 516.7 MB |
| After, Today idle       | 174.4 MB |         47.5 MB |    297.3 MB | 519.2 MB |
| After, window minimized | 173.8 MB |         47.6 MB |    295.4 MB | 516.7 MB |

The daemon was not part of these Linux totals. Port 47821 was already held by an earlier development daemon, so the shell attached to that process instead of starting its own. A development daemon on this machine sits around 64 MB RSS. The Windows VM daemon was 54.9 MB.

Lazy loading and the smaller first bundle did not move idle memory. The web process stays near 297 MB on Linux, and WebView2 was 307.9 MB on the Windows VM. Minimizing the Linux window did not release that memory.

## Proposed target

Use **420 MB** as the Windows idle target for Today: the measured 393 MB, plus room for WebView2 runtime variation. Recheck the Windows VM after this build, including memory while the window is minimized. If suspend works, the minimized total should fall below the idle total. The visible Today screen should still be judged against 420 MB, not 300 MB.
