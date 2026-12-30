# JobSeeker 2.0 architecture (Phase 1)

This document describes the v2 foundation that lives beside the frozen v0.7 tree. v0.7 remains the released product on `main`. Nothing in `v2/` tags, publishes, or replaces that runtime yet.

## Why a new tree

v0.7 is a zero-dependency Node dashboard plus Markdown tables and Claude Code subagents launched from duplicated shell runners. Phase 1 replaces that runtime with a local daemon, SQLite, a provider adapter, an approval gate, and a Tauri desktop shell. The product philosophy stays the same: local-first memory, human-readable files, and no send or apply without explicit approval.

## Layout

```
v2/
  packages/core/       shared Zod schemas, ids, edition flags
  packages/daemon/     SQLite store, Markdown mirror, importer, providers, API, CLI
  apps/desktop/        React UI + Tauri 2 shell
  ARCHITECTURE.md
```

The desktop app is a thin client. The daemon owns data, model calls, and the approval gate.

## Process model

```
Tauri window  --localhost HTTP + per-install token-->  Node daemon
CLI (jobseeker) ------------------------------------>  same daemon / same store
                                                      |
                                                      +--> SQLite (FTS5)
                                                      +--> Markdown mirror
                                                      +--> OS keychain (API keys)
```

- The daemon binds `127.0.0.1` only.
- Every `/v1/*` route requires the per-install bearer token, or a session cookie created by an authenticated `POST /v1/session`.
- Unauthenticated responses never include the install token. The Host header must be `127.0.0.1` or `localhost` on the bound port. Browser origins are limited to the Tauri origin and the Vite dev server.
- The token lives in `~/.jobseeker-v2/daemon.token` with mode `0600` where the OS honours it.
- API keys go to the OS keychain. If the keychain is unavailable, storing a key fails. Environment variables `JOBSEEKER_KEY_<PROVIDER>` may be read. Keys are never written to a plaintext fallback file.
- The desktop app starts a bundled Node sidecar and stops it on exit. The daemon-served browser UI is development-only and off by default.
- The CLI talks to the running daemon when `connection.json` answers `/v1/health`. If the daemon is down, the CLI opens the local SQLite store directly.

## Storage

SQLite is the primary store. Tables cover companies, roles, contacts, conversations, messages, applications, tasks, approvals, audit log, settings, profile, and runs. FTS5 indexes those records for search.

After writes, the daemon rewrites a Markdown mirror under `~/.jobseeker-v2/mirror/`. The mirror is an export, not a second database. Users can still open, read, and archive those files.

`jobseeker import-v07 <dir>` is a one-way importer from the v0.7 `data/` layout (`proposals/`, `applications/`, `contacts.md`, `communications.md`, `tasks.md`, `approvals/`, `activity.md`, `markets/`).

## Providers

A `ModelProvider` adapter covers:

- Anthropic Messages API
- OpenAI Chat Completions
- any OpenAI-compatible endpoint
- Ollama (`/v1`)
- LM Studio's OpenAI-compatible server
- a mock provider for tests and sample data

Structured outputs are parsed as JSON and validated with Zod (`cvFit`, `morningBrief`). Each task has a configurable provider and model, split into fast vs strong tiers. Local-only mode refuses cloud providers.

Every model call writes an audit row: provider, model, and the data categories sent (CV, role, conversation, and so on). Optional redaction strips emails and phone numbers before the prompt is built.

## Approval gate

Any outbound action (`send`, `apply`, `message`) becomes an approval item. Phase 1 can queue, edit, dismiss, and approve those items. `execute()` always throws: nothing is sent. Editing a draft returns it to a state that needs a fresh approval.

Channel connectors (Gmail, Calendar, WhatsApp, LinkedIn, boards) exist as a stub interface. Manual role import and seed data keep the slice usable.

## Desktop security

- Strict CSP: no remote scripts, no remote content.
- Tauri capabilities are limited to window chrome. There is no shell, filesystem, or HTTP plugin in the allowlist.
- The UI talks only to the local daemon.
- Input is validated with Zod at the API boundary.
- Record ids used in paths must match a conservative allowlist.

## Edition seam

`packages/core/src/edition.ts` exposes a community edition and feature flags. Phase 1 has no billing, accounts, or telemetry. A later paid edition can flip flags without rewriting the daemon.

## Code signing (deferred)

Bundles are unsigned in this phase.

macOS notarization hook:

1. Set `bundle.macOS.signingIdentity` to a Developer ID Application identity.
2. Provide `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID` in CI.
3. Keep hardened runtime entitlements minimal; the app only needs localhost networking.

Windows signing hook:

1. Set `bundle.windows.certificateThumbprint` or a signing command in CI.
2. Timestamp with a public RFC 3161 server.
3. Do not require a certificate for local or CI debug builds (`tauri build --debug`).
4. Sign `jobseeker-daemon.exe` after the PE subsystem patch. Changing the bundled `node.exe` from a console process to a GUI process invalidates the upstream Node signature.

## What Phase 1 does not do

- Live Gmail / Calendar / WhatsApp / LinkedIn / board sync
- Sending mail or submitting applications
- Auto-update, installers for end users, or notarization
- SQLCipher encryption at rest
