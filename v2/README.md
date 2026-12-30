# JobSeeker 2.0 — Phase 1

Local daemon, CLI, and Tauri desktop app. v0.7 in the repository root is unchanged.

## Requirements

- Node.js 22.13 or newer for development (`node:sqlite` with FTS5)
- For the desktop shell: Rust stable, plus the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/)

The packaged desktop app bundles Node and the daemon as a sidecar. End users do not need a system Node install.

## Run on macOS or Windows

From this `v2/` directory:

```bash
npm install
npm test
npm run build:daemon
```

A fresh install starts empty. Load sample data only on purpose:

```bash
npx jobseeker seed --workspace=@jobseeker/daemon
```

Desktop shell (starts the bundled sidecar daemon and stops it when the app exits):

```bash
npm run prepare:sidecar
npm run tauri -w @jobseeker/desktop -- dev
```

The daemon-served browser UI is a development convenience only. It is off unless you pass `--dev-ui`:

```bash
npm run build -w @jobseeker/desktop
node packages/daemon/dist/cli.js daemon --dev-ui --ui apps/desktop/dist
```

Then open `http://127.0.0.1:47821` and paste the token from:

- macOS: `~/.jobseeker-v2/daemon.token`
- Windows: `%USERPROFILE%\.jobseeker-v2\daemon.token`

Do not put the token in the URL.

The CLI uses the running daemon when it is up, and opens the local database only when the daemon is down.

CLI examples:

```bash
npx jobseeker status
npx jobseeker today
npx jobseeker import-v07 ../data/.example
npx jobseeker review role_northwind_psa
npx jobseeker brief
npx jobseeker approvals
```

## Google connectors

Gmail and Calendar use your own Google Cloud OAuth client. In Google Cloud Console, create a project, enable the Gmail API and Google Calendar API, configure the OAuth consent screen, and create an OAuth client of type Desktop app. Put the client id in Settings. If Google issued a client secret, store it with `PUT /v1/settings/google-secret`; it stays in the OS keychain. Connect each service. JobSeeker requests read-only scopes only:

- `https://www.googleapis.com/auth/gmail.readonly`
- `https://www.googleapis.com/auth/calendar.readonly`

The sign-in redirect is a loopback address on `127.0.0.1`. Tokens are stored in the OS keychain. Disconnect revokes the token at Google when possible, then deletes it locally. JobSeeker never sends mail or edits calendar events.

Data stays on this device except calls to the AI provider you choose, which are redacted unless you turn redaction off for that provider. Redaction cannot guarantee removing every identifying detail.

## Browser sweeps and the daily run

Job boards are read through a Playwright persistent profile in `~/.jobseeker-v2/browser-profile`. Sign in yourself with `jobseeker browser`. Sweeps only read pages. They never click Apply or submit a form.

Sweeps use the browser already installed on the machine: Microsoft Edge on Windows, and Google Chrome on macOS and Linux. JobSeeker does not download Chromium. If that browser is missing, Settings shows **Install a browser for job-board sweeps**, and the rest of the app still starts. Playwright is loaded only when a sweep or the sign-in window starts, so a browser problem cannot stop the daemon.

`jobseeker run` syncs Gmail and Calendar, sweeps LinkedIn Jobs and configured careers pages, reads LinkedIn message previews, optionally reads the WhatsApp chats you selected, scores new roles, writes the morning brief, and queues drafts in Approvals. A failed connector does not stop later steps. Retry one step with `jobseeker run --retry sweep`. Set `dailyRunAt` to `HH:MM` in Settings to schedule the same run.

LinkedIn messages are read from the inbox list in the same browser profile. JobSeeker does not open a thread, reply, connect, or send. WhatsApp digest is off by default. Turn it on only after the consent screen lists the chats that will be read, either from WhatsApp Web or from a chat export folder.

## Moving from v0.7

v0.7 keeps the live search in the `data/` folder of that install: Markdown tables such as `contacts.md`, `applications/`, `proposals/`, `tasks.md`, and `communications.md`. `data/.example/` is only the committed sample schema.

Import that folder with `jobseeker import-v07 <data-dir>`, or use Import on the empty Today screen, Onboarding, or Settings. The importer is one-way and does not change the v0.7 files.

v2 does not use the Chrome extension or the AppleScript bridge. Sign in to LinkedIn and WhatsApp once in the JobSeeker browser profile from Settings. After the import, the old Chrome extension can be removed.

## Desktop cold start

kiosk1 r11 measured `8096d29`, before the sidecar was started ahead of WebView2. On that build, setup finished at 4.95 to 12.00 s across five launches and at 19.08 s on the first launch after a reboot. The daemon became healthy 2 to 8 s after the web view, and Today became interactive at 9.3 to 18.6 s, or 31.85 s after the reboot. The setup marker on that build was written after Tauri had already created the WebView2 window, so those setup times include window creation.

`JOBSEEKER_FORCE_GPU=1` keeps GPU rendering on a virtual display, and `JOBSEEKER_FORCE_GPU=0` forces software rendering. `JOBSEEKER_WEBVIEW_FLAGS` appends extra WebView2 arguments without a rebuild. The chosen mode is written to `startup-webview-mode` in the v2 home folder.

The sidecar is a copy of the Node binary, about 122 MB on Linux. The daemon bundle is about 1.0 MB. kiosk1 already excludes `C:\` from Defender, so the remaining pre-setup gap is not a Defender scan. The shell writes `startup-entry-ms` at process entry, shows a native Starting window on Windows, and starts the sidecar on a background thread so WebView2 creation does not wait for Node. Each startup marker is written once per launch. Later daemon health checks leave `startup-daemon-ms` unchanged.

Windows CI on `9f9e8bc` reached the first interactive screen in 9725 ms. The split was: process entry at 0 ms, setup began at 9516 ms, setup finished at 9520 ms, the web view loaded at 9653 ms, and Today became interactive at 9725 ms. The daemon marker on that run read 9733 ms because a later health check overwrote the first value. Almost all of the runner time is still WebView2 window creation before the setup hook.

The 3000 ms target is for a real Windows machine. The runner gate is a regression guard: it fails if first-interactive time exceeds twice the `8469386` runner baseline of 6836 ms, which is 13672 ms. The real-machine number is the Windows VM measurement and is recorded separately when that run is available.

## Desktop memory

The Windows idle target is 300 MB on Today, including the shell, WebView2, and the daemon. Windows CI logs the full working-set series for the first minute, and fails if peak private bytes reach 300 MB or if the working set at 60 seconds reaches 300 MB. The Windows VM measured 229 MB on `381e8e0`. Details are in [MEMORY.md](MEMORY.md).

## Tests

```bash
npm ci
npm test
```

`npm test` builds `@jobseeker/core` first, so it works on a clean checkout.

## Code signing

Signing is deferred. `tauri.conf.json` leaves macOS `signingIdentity` and Windows `certificateThumbprint` null. When certificates exist, set those fields and provide Apple notarization credentials in CI. Unsigned debug builds are enough for this phase.

The Windows sidecar is a copy of `node.exe` whose PE subsystem is changed from console to GUI so the daemon does not open a console window. That patch invalidates the original Node signature. A future signing step must sign `jobseeker-daemon.exe` after the patch, and must not treat the upstream Node signature as intact.
