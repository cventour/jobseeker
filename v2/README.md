# JobSeeker 2.0 — Phase 1

Local daemon, CLI, and Tauri desktop app. v0.7 in the repository root is unchanged.

## Requirements

- Node.js 22.13 or newer (`node:sqlite` with FTS5)
- For the desktop shell: Rust stable, plus the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS

## Run on macOS or Windows

From this `v2/` directory:

```bash
npm install
npm test
npm run build:daemon
npm run seed --workspace=@jobseeker/daemon
```

Start the daemon (seeds sample data on first UI load if the store is empty):

```bash
npm run dev:daemon
```

In a second terminal, start the UI:

```bash
npm run dev:desktop
```

Open `http://127.0.0.1:5173/?token=TOKEN`, where `TOKEN` is the contents of:

- macOS: `~/.jobseeker-v2/daemon.token`
- Windows: `%USERPROFILE%\.jobseeker-v2\daemon.token`

Or run the desktop shell (starts the daemon when it can find `packages/daemon/dist/cli.js`):

```bash
npm run tauri -w @jobseeker/desktop -- dev
```

CLI examples:

```bash
npx jobseeker status
npx jobseeker today
npx jobseeker import-v07 ../data/.example
npx jobseeker review role_northwind_psa
npx jobseeker brief
npx jobseeker approvals
```

On Windows PowerShell the same commands work from `v2\`. Use `$env:USERPROFILE\.jobseeker-v2\daemon.token` for the token file.

## Tests

```bash
npm test
```

Covers the store and FTS search, the Markdown mirror, the v0.7 importer, the mock provider adapter, the approval gate, and API authentication.
