<p align="center">
  <img src="public/logo-mark.png" alt="JobSeeker" width="120">
</p>

<h1 align="center">JobSeeker</h1>

<p align="center">
  <strong>Your job search, remembered.</strong><br>
  A local-first assistant that watches your email, chats and calendar, finds roles worth your time,<br>
  and every morning tells you the few things that actually need you today.
</p>

<p align="center">
  <em>It never applies to anything, and never sends a message, without your explicit approval.</em>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: PolyForm Noncommercial 1.0.0" src="https://img.shields.io/badge/licence-PolyForm--Noncommercial--1.0.0-111?style=flat-square"></a>
  <img alt="Dependencies: none" src="https://img.shields.io/badge/dependencies-none-D6F84C?style=flat-square&labelColor=111">
  <img alt="Platform: macOS | Windows" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-111?style=flat-square">
  <a href="https://myjobseeker.ai"><img alt="Website" src="https://img.shields.io/badge/website-myjobseeker.ai-111?style=flat-square"></a>
</p>

---

## The problem

A job search falls apart in the gaps between apps. Applications live in ATS portals, recruiters
reply by email, referrals arrive over WhatsApp, conversations continue on LinkedIn, and interviews
land in a calendar. Nothing joins them up — so the things that go wrong are failures of *memory*,
not effort:

- An application goes quiet and you notice three weeks later.
- Someone offers a referral in a chat. The CV never gets sent.
- You apply to the same job twice, because it was reposted with a new reference number.
- You find a great role, then lose it in a list of forty.
- You agree a follow-up in one app and complete it in another, so it stays open forever.

**JobSeeker is the thing that remembers.** It reads the channels you already use, keeps one honest
picture of where everything stands, and surfaces the short list that needs you — while leaving every
decision, application and message to you.

---

## What it looks like

**Today** — the only screen most mornings need: what is due, what is waiting on a click, what is
overdue.

![Today tab](docs/img/today.png)

**Jobs** — roles found and scored against your CV, best match first. Reposts of jobs you have already
applied to are flagged rather than silently re-offered.

![Jobs tab](docs/img/jobs.png)

**Applications** — every application and lead, with its stage, its next action, and when it last
moved.

![Applications tab](docs/img/applications.png)

**Activity** — an append-only log of everything the system did, with run boundaries marked, so you
can always reconstruct what happened and when.

![Activity tab](docs/img/activity.png)

**Settings** — scoring weights, and one **Companies** page listing every company you are targeting:
why it is on the list, and where its jobs are read from. Grouped by market, collapsible, sortable,
and searchable across names, markets and notes.

![Settings — careers boards](docs/img/settings-boards.png)

> Every screenshot above uses a fictional sample dataset, not real data.
> See it yourself: `JOBSEEKER_DATA_DIR=data/.example npm run dashboard`

---

## How it works, in plain terms

Once a day (or whenever you ask), JobSeeker:

1. **Reads your email and calendar** for anything job-related — recruiter mail, "we received your
   application", interview invitations — and files it.
2. **Reads your WhatsApp and LinkedIn message lists** for job-related conversations, including ones
   you have already read but never acted on. That is usually where referrals hide.
3. **Looks for new roles** at companies matching what you are targeting, and scores each against
   your CV.
4. **Checks what has gone quiet** — applications with no movement, follow-ups you promised, offers
   with a deadline.
5. **Sends you a short summary** on WhatsApp with the handful of things that need you.

Then it stops. It does not apply. It does not reply. Anything that would act on your behalf is
queued for you to approve.

## What it will never do

- **Never applies to a job** without you approving that exact application.
- **Never sends a message** — email, LinkedIn or WhatsApp — without you approving that exact message.
- **Never opens an unread chat.** Opening a conversation marks it read, which would destroy your own
  sense of what still needs attention — so unread threads are left strictly alone and only their
  list preview is kept. Threads you have already read cost nothing to open, so those it does open and
  read properly, because "Sure, I will text you next week" is not a record of what was agreed.
- **Never logs your private conversations.** Most of a personal WhatsApp is family and friends. Only
  threads with a job-search signal are recorded; the rest are counted and left alone.
- **Never sends your data anywhere.** Everything stays in files on your own machine.

## Where your data lives

In a folder of plain text files you can open, read, edit and delete. No database, no cloud account,
no export needed. If you stop using JobSeeker tomorrow, you keep everything in a format any text
editor can read.

That folder is excluded from version control, so it cannot be published by accident.

> **Technical reader?** How it works, why local Markdown is the source of truth, how it drives Chrome
> without a debugging port, and the safety properties that hold: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**

---

## Getting started

**You need:** a Mac or a Windows 10/11 PC, [Google Chrome](https://google.com/chrome),
[Node 20+](https://nodejs.org), and [Claude Code](https://claude.com/claude-code). Gmail and Google
Calendar work through Claude Code's own connectors — nothing to install for those.

On Windows you also need [Git for Windows](https://git-scm.com/download/win): Claude Code runs its
commands through Git's bash. The setup window installs it for you, along with Node, Claude Code and
optionally Chrome.

**Optional — WhatsApp delivery.** By default the digest and approval prompts sit in the dashboard.
To have them reach your phone instead, install
[whatsapp-channel](https://github.com/Rich627/whatsapp-claude-plugin), a third-party Claude
Code plugin (not maintained by this project — a linked-device messaging bridge with its own access
control):

```bash
claude plugin marketplace add Rich627/whatsapp-claude-plugin
claude plugin install whatsapp-channel@whatsapp-claude-plugin
```

Then, inside Claude Code, pair it to your own WhatsApp:

```text
/whatsapp-channel:setup
```

`/jobseeker onboard` (below) then asks for your number and saves it as `whatsapp_owner_jid` in
`config/job-seeker.config.md`. Skip all of this and JobSeeker still works exactly the same — the
digest is written to `data/.last-digest.md` and shown in the dashboard either way.

**The short way, on a Mac.** Open Terminal, paste this, press Return:

```bash
curl -fsSL https://myjobseeker.ai/install.sh | bash
```

It downloads JobSeeker to `~/JobSeeker`, builds `JobSeeker.app` **on your Mac** out of tools macOS
already ships, and opens it. Setup then takes over in its own window: it checks what you have,
shows you exactly what it proposes to install and where each download comes from, waits for you to
agree, and installs only what is missing. When it finishes, that same window becomes JobSeeker.

There is no Gatekeeper warning to click through, and nothing about macOS security is being
disabled. macOS quarantines files downloaded by a *browser*; `curl` does not set that flag, and an
app compiled on the machine it runs on was never downloaded at all. Afterwards `JobSeeker.app`
lives in `~/Applications` and opens by double-click like anything else — the command above is a
first-run step, not how you launch it. Re-running it updates in place and leaves `data/` and
`config/` alone.

Quit the app to quit JobSeeker. Closing the window stops the server with it; there is no Terminal
window to leave open.

Read [`install.sh`](install.sh) before you run it if you like — it is short, and deliberately so.

**The short way, on Windows.** Open PowerShell, paste this, press Return:

```powershell
irm https://myjobseeker.ai/install.ps1 | iex
```

It downloads JobSeeker to `%USERPROFILE%\JobSeeker`, makes sure Node is there, and opens a setup
window. That window is Edge (or Chrome) in `--app` mode — a browser with no tabs and no address bar,
so it looks like an ordinary window. It shows you what it proposes to install and where each
download comes from, waits for you to agree, then installs Git for Windows, Claude Code and
optionally Chrome, writes your settings and starts the dashboard.

It puts a **JobSeeker** shortcut in your Start Menu and on your Desktop; that is how you open it
afterwards. There is a **Quit JobSeeker** shortcut next to it in the Start Menu, and a Quit button in
Settings. The install command refuses to run as administrator, and re-running it updates in place and
leaves `data/` and `config/` alone.

Read [`install.ps1`](install.ps1) before you run it if you like — it is short too.

**The developer way**, which does the same thing with more output:

```bash
git clone <this repo> && cd JobSeeker
npm run setup
```

`npm run setup` does the whole machine side for you. It checks what you have, installs what it can,
walks you through the one or two things macOS insists you click yourself, and then **verifies that
each one actually worked** rather than assuming. There is nothing to `npm install` — JobSeeker itself
has zero package dependencies; everything above is Claude Code or the OS, not an npm package.

`npm run setup` is the same command on Windows. It runs `scripts\win\setup.ps1` instead of
`scripts/setup.sh` — `server/platform.mjs` picks the right one, so you never name a shell. There are
no permissions to grant on Windows; setup explains how to load and pair the Chrome extension, then
checks that it worked.

It asks one question that decides how much setup you actually need:

- **Run it manually** (the default) — you run `/jobseeker job-run` when you want it, nothing runs on its own.
  No background job, no System Settings changes. This is the short path, and the one to start on.
- **Run it on a schedule** — it goes off at 08:00 and sends you a summary. Because that has to work
  while you are away, it needs a few one-time macOS permissions: an Automation grant for the
  scheduler specifically, and a Chrome setting or two. On Windows there is nothing to grant; the
  Chrome extension has to be loaded and paired instead, and the run only fires while you are logged
  in.

Start manual. Add the schedule later, in one command, once it has earned some trust:

```bash
npm run schedule -- 08:00
```

Then open the dashboard and introduce yourself:

```bash
npm run dashboard
```

A machine with nothing set up opens straight into a short wizard: what you are looking for, your CV,
the markets to hunt in, the answers every application form asks, which channels it may read, and
when it should run. Three of those steps can be skipped — Settings offers each one again on its own,
and says what skipping costs. Nothing runs and nothing is spent while you set up; when you finish,
Today asks whether to research your first market.

Prefer to type? Everything the wizard writes, `/jobseeker onboard` writes too:

```bash
claude
```
```text
/jobseeker onboard
```

The two are interchangeable — same questions, same files — so you can start in one and finish in the
other. Once a day after that:

```text
/jobseeker job-run
```

That is the whole routine. It reads your channels, finds roles, and sends you a summary.

---

## Talking to it

Everything runs through one command, **`/jobseeker <subcommand>`**. Each subcommand hands its work to
a specialist agent, and each specialist runs on the model it is set to: Sonnet for reading your
channels and researching markets, Opus for scoring roles, applying and writing in your voice.

For quick questions, address **`jobseeker`** in plain English. After setup this works in Claude Code
from **any** directory (setup installs a thin front-door agent into `~/.claude/agents` that defers to
this install; `node scripts/run.mjs install-global-agent --remove` takes it back out). It answers
status and task questions itself, and for anything bigger it tells you which `/jobseeker` subcommand
to run:

```text
jobseeker, what's my pipeline? what's due today?
jobseeker, add: call Dana on Friday about the referral
jobseeker, I already emailed the Acme recruiter, mark it done
```

The subcommands:

| Command | What it does |
|---|---|
| `/jobseeker job-run` | The full daily routine — the one the scheduler runs |
| `/jobseeker curate` | Find and score new roles |
| `/jobseeker track` | Update the tracker from Gmail, Calendar, WhatsApp and LinkedIn |
| `/jobseeker apply <id>` | Prepare an application — **pauses for your approval before submitting** |
| `/jobseeker followup` | Draft a follow-up — **pauses for your approval before sending** |
| `/jobseeker markets` | Build or refresh the ranked company list for a market |
| `/jobseeker reconcile` | Close tasks you have already done, using evidence from any channel |
| `/jobseeker check` | Health check: failed runs, duplicates, pending approvals, anything overdue |
| `/jobseeker onboard` · `/jobseeker parse-cv` | First-run setup and CV parsing — the terminal version of the dashboard wizard |

And two things you run in the terminal:

```bash
npm run dashboard    # the web view, at http://localhost:4319
                     #   Settings > Setup configures everything: targeting, spend caps,
                     #   the daily run time, and a live check of what is working
npm run audit        # a plain-text health check of your whole pipeline
npm run schedule -- 09:00   # move the daily run (--show / --remove)
```

## JobSeeker 2.0 (Phase 1, in progress)

A clean rebuild lives in [`v2/`](v2/). It does not replace or change the v0.7 runtime above.
v2 is a local daemon + CLI + Tauri desktop shell: SQLite with a Markdown mirror, multi-provider
models, and the same rule that nothing is sent or applied without your approval.

To run it on a Mac or Windows PC, install Node 22.13+ and (for the desktop window) Rust, then:

```bash
cd v2
npm install
npm run build:daemon
npm run dev:daemon
```

The desktop shell is the product: `npm run prepare:sidecar && npm run tauri -w @jobseeker/desktop -- dev`.
A development browser UI is available only with the daemon `--dev-ui` flag; paste the token from
`~/.jobseeker-v2/daemon.token` (macOS) or `%USERPROFILE%\.jobseeker-v2\daemon.token` (Windows).
Details: [`v2/README.md`](v2/README.md) and [`v2/ARCHITECTURE.md`](v2/ARCHITECTURE.md).

## Documentation


- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — **how it works, and why** (start here if you are technical)
- [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md) — what the system must do, and the constraints behind it
- [`.claude/AGENT-RULES.md`](.claude/AGENT-RULES.md) — normative rules every agent follows
- [`SECURITY.md`](SECURITY.md) — the trust model, what is protected, and what is knowingly exposed
- [`CONTRIBUTING.md`](CONTRIBUTING.md) — the rules that are not negotiable, and why
- [`docs/PERMISSIONS.md`](docs/PERMISSIONS.md) — macOS permissions and the Windows Chrome extension, what is *not* needed, and troubleshooting
- [`docs/SCHEDULER.md`](docs/SCHEDULER.md) — the unattended run
- [`docs/boards.md`](docs/boards.md) — careers-board quirks
- [`docs/PLAN.md`](docs/PLAN.md) — the original design (**superseded**, kept for history)

## Status and scope

Single-user, local, macOS and Windows. Built for one person's job search and shaped by its real failures — the
memory crash, the lost writes, the digest that contradicted itself, the nine runs in a row that
quietly read nothing. Most of the defensive design here exists because something went wrong first.

Not intended for multi-user or hosted operation, and deliberately incapable of bulk scraping or
unattended outbound messaging.

**Respecting the services it reads.** Channel access is read-only, low-volume, human-paced, and runs
from your own machine and connection. If a service challenges the session, JobSeeker stops and tells
you rather than working around it.

**Support.** This is a personal project, maintained as time allows. Bug reports with a reproduction
are welcome; a slow reply is bandwidth, not indifference. Security issues should go through
[private reporting](https://github.com/cventour/jobseeker/security/advisories/new) rather than a
public issue — see [`SECURITY.md`](SECURITY.md).

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE). You may use, modify and share it for noncommercial
purposes — personal use, research, and use by nonprofits, schools and government bodies are all
fine. Commercial use requires a separate licence from the author. It comes with no warranty. This is
source-available, not open source: PolyForm licences are not OSI-approved, deliberately.
