# garnet-scoping: design

How the first version meets [`requirements.md`](requirements.md). The requirements are the authority; this document records the choices made to meet them.

## Stack

An Electron app in plain JavaScript, built with electron-vite and packaged with electron-builder, as the handbook's `electron-tooling.md` describes and as the family's other Electron apps are built. Every dependency is bundled into the build, so the package carries no `node_modules`. The interface is plain DOM.

## Processes

- **Main** (`src/main/`): finds and reads the transcripts and memory stores, watches them, keeps the session models, owns the Desk's files in `~/.garnet-scoping/boards/`, and refuses every network request.
- **Preload** (`src/preload/`): a narrow bridge, `window.garnet`, with read calls and change events; the person's signals and the settings are the only writes it exposes.
- **Renderer** (`src/renderer/`): the session window (its panels), and a page shown only when the machine has no session at all.

## Reading transcripts

`src/main/transcript/` is the one place that knows Claude Code's record format (R6.1).

- **`records.js`** classifies a parsed line into the kinds the app uses: a human message, a system-injected user message (a task notification, a command echo, hook feedback, a skill's body), an assistant message with its text, reasoning and tool calls, a tool result, an attachment, a title, a pull-request link, and the rest. A kind it does not know is counted, not fatal. A human message is recognised by `origin.kind` where the record has it (Claude Code 2.1.18 and later); in older transcripts by elimination, and then marked as inferred.
- **`reader.js`** reads a file from a byte offset to its end and returns whole lines, holding back a final line that has no newline yet, so that a transcript being written is read incrementally and never half a record at a time.
- **`session.js`** folds records into a session model: the turns (each the person's message, the agent's actions, the files and notes touched, the closing message), the plan, the background work started and finished, the session's facts, and the counts of unknown kinds. The model is built once on open and extended with each new batch of lines.

The plan is read from whichever tool the session used: the desktop app's task list (`update_plan`, with its whole-list, advance and done/start forms), or the command line's (`TaskCreate` and `TaskUpdate`, the created task's id read from the call's result; or the older `TodoWrite`).

Background work is a shell command or an agent started in the background, recorded with its id in the call's result, and finished by a task notification carrying the same id.

## The session list

Built from each transcript's size and modification time, the first lines (its working folder and branch) and the last 64 KB (its title, last activity and version), never from whole files (R5.3). One recursive watcher on the projects folder updates it.

## Reading safely

- Nothing under the Claude configuration directory is opened for writing (R5.1).
- A shell action is shown by its description; its command and output are shown only when the person opens that action (R5.2).
- `session_context` and `prompt_snapshot` attachments are never rendered (R5.5).
- `session.webRequest.onBeforeRequest` cancels every request whose scheme is not the app's own (R5.4), before any connection is made. Windows may not open others.

## The Desk's files (R7)

Boards are Koinographa's (the lab's board app, `ParkviewLab/koinographa`): its plugin gives agents `board_read`, `board_change` and `board_answer`, served by its own MCP server, on its own board files. garnet-scoping has no board panel, no board editor and no board tool or signal, and it neither reads nor writes a board drawing. It had them until 0.17.0 handed the agent's side to Koinographa, and the panel was removed after Koinographa had been shown to open the old boards with their images (2026-12-10).

What the window keeps for the agent is the Desk's signals, in files in `~/.garnet-scoping/boards/`, named by the session's id. The folder, `GARNET_SCOPING_BOARDS`, the `board` in `<id>.board.md`, `src/main/board.js` and the `board:*` channels that carry Desk state (`board:set-state`, `board:state`, `board:delivery`, with `session:discuss`) keep their names from when there was a board; renaming them would need a migration of every running session's files and hooks, and would gain the person nothing.

- `<id>.state.json`: the person's signals and the agent's notes: `discuss`, `hold` with `holdAt` and `releasedAt`, `notes`, `asides` and `away`. `cleanState` keeps only those keys, so a state file written by an older version loses its `editing`, `review`, `reviewAt` and `questions` at the next write; nothing read them to signal an agent since 0.17.0 (the watcher and the channel ignored a standing Review, and the Waiting count did not include it).
- `<id>.board.md`: the rendition, rewritten on every change of state, which the rules and the watcher send the agent to: the Hold, Discuss and Away lines, the syntax for answering them, and the Asides and Notes lists. Its heading, `# Board`, is the name the file has always had.
- Hold and its release: `setState` in `src/main/board.js` sets `releasedAt` when `hold` returns to `off` from a hold, and clears it when a hold is next requested (`cleanState` keeps it only while the hold is off). `garnet-watch.sh` reports a `release <releasedAt>` signal while `hold` is `off` and `releasedAt` is set, so a release wakes an idle session and one given while the session was working is reported at the end of its turn; the channel already reports releases. The rendition's instructions name `desk_answer` and its keys (`discussed`, `holding`, `notes`), and give the request file only as the fallback where that tool is not offered.
- `<id>.request.json`: the agent's request file, which serves the Desk's signals only. `checkRequest` in `src/main/board.js` applies `discussed`, `holding` and `notes` (a note's target is `plan:`, `file:` or `last-message`; `shape:` is refused), and refuses the board keys in `BOARD_KEYS` (`add`, `relabel`, `remove`, `removeExchange`, `answers`, `reviewed`), so that an older plugin or an agent with stale rules is told rather than ignored: the file is removed and the board keys are not applied. A key counts only where it asks for something (`"reviewed": false` and `"add": []` ask for nothing). Where nothing else was applied, `<id>.outcome.json` carries `ok: false` and an error naming the refused keys; where a Desk key was applied (a call from a session started before the upgrade, with `{discussed, notes, reviewed}`), it carries `ok: true` and the refusal in `problems`, so that the older tool reports "Done … Problems" rather than "Refused" and is not sent again.

An earlier board's files (`<id>.excalidraw`, `<id>.files/`) are no longer read, written or taken over by a resumed or forked session; any that remain are the person's, and Koinographa opens them.

## Live state and the Sessions panel (R8)

The interface was settled with the owner through a clickable mock-up of the Sessions panel in a session window.

**Sources.** A new module, `src/main/live/`, is the one place that knows Claude Code's live-state format, as `transcript/` is for the transcript's (R6.1, P10).

- It watches `~/.claude/sessions/` (one file per Claude Code process, `<pid>.json`) and reads each file whole on change: `sessionId`, `kind`, `status` (`busy`, `idle`, `waiting`), `waitingFor` and `statusUpdatedAt`. A file is live only if its `pid` is a running process whose start matches `procStart`; otherwise it is stale and ignored, so that a crash leaves no session shown as running (P8).
- Where the folder is missing, or a file carries no field the module recognises, it runs `claude agents --json` every ten seconds with `execFile` (no shell, a five-second timeout, nothing written) and reads the same facts from its rows. Only where both fail is a session's state Unknown, and the panel says that live state is unavailable (R8.5).
- Each session is matched to its transcript by `sessionId`. A session with no live process is Not running.

**State.** The module turns those facts and the session model (`transcript/session.js`) into R8's five states:

- **Working:** `busy`.
- **Waiting for you:** `waiting`; or holding (the session's state file, R2.8); or a next-step question left at the end of the turn (the model's "Asked"). Background sessions (`kind` `bg`) that wait are labelled "background, attach to answer" (R8.2).
- **Idle:** `idle` otherwise, with `statusUpdatedAt` as the time it went idle; "your turn" beside it where the agent spoke last (R2.4).
- **Not running** and **Unknown**, as above.

**Why it waits (R8.4)** comes from the transcript, which records the pending call before the session waits on it: the last tool call with no result yet. A permission wait shows that call's tool and its description (never its command); a question shows the AskUserQuestion input's question and option labels. `waitingFor`, where Claude Code gives a value the module does not recognise, is shown as given.

**Delivery.** The module emits `live:changed` with the state of every session at most twice a second, so that a change reaches the window within R8.1's two seconds.

**The Sessions panel (R8.6)** (`renderer/src/sessions-panel.js`) replaces the list window; the list page remains only for a machine with no session. It is a panel of the session window, beside Desk, Trail, Memory, Discuss and Subagents in the header's toggles (D9), and shows:

- each session's title, folder, state badge and, when it waits, its reason and since when;
- three views (R8.3): Waiting first (all sessions, those waiting first), Recent first (by project, ordered by last activity) and Alphabetical (projects by name);
- a click on a session opens its window, or brings it forward.

At start the app opens a window on the most recently active session with the panel on. The Dock badge is `app.setBadgeCount` with the number of sessions waiting; on Ubuntu it shows where the `.deb`'s desktop file lets the dock count it (Q8's ruling).

**Tests** use synthetic session files and synthetic `claude agents` output, never the machine's own.

## Subagents and compaction (R9, R11)

**Subagents.** The session model (`transcript/session.js`) records each Agent call as a subagent: its type and task from the call, its id, model and (for a foreground one) duration, tokens and tool calls from the call's result, and for a background one the same figures and its report from the completion notice. The main process adds each one's effort from the last records of its own transcript, `<session>/subagents/agent-<id>.jsonl`, and reads that transcript whole when the person opens the row (`subagent:detail`), for its actions and its own subagents. The Subagents panel lists them newest first; a row opens to the actions, the nested subagents and the final report; "Show in Trail" and the action's "Subagent" button lead each to the other.

**Compaction.** `records.js` recognises the boundary record (`system`, subtype `compact_boundary`, with `compactMetadata.trigger`, `preTokens` and `postTokens`) and the summary record by `isCompactSummary`, never by its wording. An automatic compaction made whilst the person was away, or after the prompt cache expired, is followed by a `system` notice whose `tag` is `compacted_while_away` or `compacted_after_cache_expiry` (from 2.1.335); the model then gives that compaction the reason, and the Trail says it instead of "the context was full". The model places a compaction item in the Trail where it happened, carrying the summary; the Trail shows it as a marker that opens to the summary's first paragraph and then the whole.

## Background work and wake-ups (R10)

The watcher's hook (`setup/garnet-rewake.sh`), which Claude Code already runs at the end of every turn, keeps that turn's input whole as `<session>.work.json` in the app's folder: Claude Code gives it the session's running background work (`background_tasks`) and its scheduled jobs (`session_crons`). `src/main/work.js` reads it, showing each piece of work by its description, never its command, and works out each job's next run from its five-field schedule. Waiting shows the work the transcript shows at once, adds what only the report shows, lists the jobs and the session's own wake-ups (its ScheduleWakeup calls, from the transcript) with their next time and the first line of their prompt, opening to the whole, and says how old the report is, or that there is none yet. An installation made before this version has no such report until the hook is installed again.

## Board tools for the agent (R12), handed to Koinographa

Withdrawn. The plugin's hooks module (`setup/garnet-scoping/hooks/register.ts`) registers one tool, `desk_answer`, and answers asides (R16). `desk_answer` takes exactly the keys the app still carries out for the Desk (`discussed`, `holding`, `notes` on `plan:`, `file:` or `last-message`), writes them as a request with a request id, waits up to four seconds for `<session>.outcome.json` and answers in plain text with what became of each; it takes no board key (`add`, `relabel`, `remove`, `removeExchange`, `answers`, `reviewed`, a note on `shape:`) and refuses one at once, naming Koinographa, without sending anything. A tool is offered because Claude Code's permission classifier may refuse, or a manual-mode session stop to ask about, a write to the request file, which lies outside the session's folder; the request file remains as the fallback. `rules.md` tells the agent to use `desk_answer`, and says that the Desk's files keep their old `board` names. `rules.md` carries one line saying that boards are Koinographa's and naming its three tools and its server, `koinographa`, which reads sensibly where Koinographa's plugin is not installed. Sessions already running learn of the change when next started, resumed or compacted, as the rules are printed at each of those.

## Notes (R14) and receipts (R15)

**Notes.** The agent pins a one-line note with `notes` in a request, naming its item as `plan:<step>`, `file:<path>` or `last-message`; the session's state file keeps it. The Desk shows an open note on its item, in the agent's colour, and lists every note at the head of the Discuss panel, where the person confirms it, corrects it with a line, or dismisses it. The watcher reports each answer as a signal; the agent never waits for it.

**Receipts.** The watcher already records the signals it has delivered (`<session>.watched`) and its own process (`<session>.watcher.pid`). The app reads both, whenever they change, and shows each request to discuss as Sent, Delivered (the watcher woke the session with it, labelled as not meaning read) and Answered, the Hold button's title likewise; and a warning under the header whenever no watcher is running for an idle session, with the number of signals waiting and how they will next be delivered. While the session is working, no watcher is expected (the watcher exits once it has woken the session), so the line under the header says only that signals reach the agent when its turn ends, in muted text, and receipts read Delivering… rather than Not delivered.

## Asides and Away (R16, R17)

**Asides.** "Ask aside…" on any row's menu keeps the question in the session's state file. The plugin's hooks module inside Claude Code polls the state every 1.5 s, answers each new aside with one tool-less completion over the session's own transcript (`$.model.fork`, low effort), and writes the answer to `<session>.asides.json`; the app, the state file's only writer, folds it in, and the row shows it under a label saying a copy with no tools answered, with "Ask the agent instead" to turn it into a Discuss mark. A fork started from a timer answered in under a second (probed 2026-11-14); it sees the session as of its last request.

**Away.** The header's Away button keeps `away` in the state (on, the time given for the return, when it began, when it ended). The watcher tells the agent when the person goes away (keep questions for their return, carry on with what does not need them, assume nothing) and when they come back (welcome them and take them through what is pending, one item at a time); the Sessions panel marks the session; on return, a line under the header counts what came while the person was away.

## Installing as a Claude Code plugin (P5)

`setup/garnet-scoping/` is the plugin: `.claude-plugin/plugin.json`, `hooks/hooks.json`, the three hook scripts, the hooks module (`hooks/register.ts`, which answers asides and registers `desk_answer`; the board tools it formerly registered are now Koinographa's) and `rules.md`, the text that was the `CLAUDE.md` section. `hooks.json` lists the module and the command hooks together: SessionStart on `startup|resume|clear|compact` runs `garnet-session-start.sh`, which prints `rules.md` into the session; SessionStart on `resume` and Stop run `garnet-rewake.sh` as `asyncRewake`, as before. The scripts find one another through `CLAUDE_PLUGIN_ROOT`, so no path under `~/.claude` is written into them.

At each start the app writes a local marketplace to `<userData>/claude-plugin/` (`src/main/plugin.js`, called from `src/main/agentSetup.js`): on macOS `~/Library/Application Support/garnet-scoping/claude-plugin`, on Ubuntu `~/.config/garnet-scoping/claude-plugin`, the one folder every lab app keeps its plugin in. It holds `.claude-plugin/marketplace.json` naming one plugin, and the plugin's folder, its `plugin.json` given the app's own version. Each file goes to a temporary name and is moved over the old one; a file that already holds the same bytes is left alone, and files and folders no longer shipped are removed. Claude Code copies an installed plugin to its cache by version, so the copy the app rewrites is read only by `claude plugin install` and `claude plugin update`. Installations made before this version have the marketplace from `~/.garnet-scoping/claude-plugin`, which the app no longer writes and leaves in place.

**Agent Set-up** (Help, Agent Set-up…; `src/main/agentSetup.js`, its page `agentSetupPage.js` and its preload `src/preload/agentSetup.js`, which exposes only `agent:state` and `agent:run`). The window finds `claude` on the PATH, then in `~/.local/bin`, `~/.claude/local`, `/opt/homebrew/bin` and `/usr/local/bin`, since a GUI app's PATH lacks what a shell adds. It reads, and never writes, Claude Code's configuration folder (`CLAUDE_CONFIG_DIR` where set, else `~/.claude`): `plugins/installed_plugins.json` (only a `user`-scope install counts), `settings.json` (`enabledPlugins`) and `plugins/known_marketplaces.json`, where the marketplace `garnet-scoping` is absent, from this folder, or from elsewhere. The Install or Update button is shown where `claude` is found and the plugin is missing, older than the app, or at the app's version from another folder or from a marketplace Claude Code no longer lists (then `marketplace add` and `update`). It runs, by `execFile` with no shell and standard input closed, stopping at the first failure: `marketplace add` then `install` where the marketplace is absent; `marketplace update` then `install` or `update` where it is from this folder; and `marketplace remove`, `marketplace add`, then `install` where it is from elsewhere, since removing a marketplace uninstalls its plugins; the fresh install is turned on, so a plugin that was off gets `claude plugin disable` last. It shows what they print and reads the state again. A plugin newer than the app gets no button; one turned off is updated like any other and kept off. Shipped files keep their permission bits, so that the hook scripts stay executable. A run from source uses its own data folder, `garnet-scoping-dev`, so that it never writes the installed app's settings or plugin copy. The window also lists the commands as text with Copy buttons, the text that has Claude remove the earlier installation, and the channel's configuration and command. A test runs the whole window's logic against a stand-in `claude` in a temporary home and shows that nothing but the commands it runs changes the configuration folder (R5.1).

**The `--agent-setup` switch** (`agentSetupSwitch` in `src/main/agentSetup.js`). Run with `--agent-setup`, the main process skips everything that opens windows: on Linux, unless already given `--ozone-platform=headless`, it runs itself again with that option first on the command line, waits, and exits as that run did, so that no display is needed (appending the option from inside the app proved too late); otherwise it hides the Dock icon on macOS and, starting before Electron is ready, writes the plugin's folder, reads the state, runs the same command plan as the button (or none), reads the state again, prints one line of JSON on standard output and calls `app.exit` with 0 or 1. It uses only the app's data folder and version, the file system and `execFile`, so a run beside an open instance shares with it only the plugin's folder and the data folder's Chromium `Local State`; the app takes no single-instance lock. The plugin's files are written atomically by temporary names that carry the process id, a writer leaves another's temporary files alone, and a write that finds its folder removed by the other writer is tried once more. `runCommands` returns, besides the text the window shows, a result for each command, which the line carries. The result is ok when every step succeeded and `isCurrent` holds afterwards: the plugin at the app's version from this folder, or newer from anywhere, whether or not it is turned off; pieces of the earlier installation do not count, since no command removes them. A run from source uses `garnet-scoping-dev` and reports the version in `package.json`.

Each session window reads, and never writes, `~/.claude/plugins/installed_plugins.json` (the plugin's version) and `~/.claude/settings.json` (whether `enabledPlugins` turns it off, and whether a hook still names `garnet-rewake.sh` or `garnet-session-start.sh` under `~/.claude/hooks`), and checks for `~/.claude/mods/garnet-board` and a "garnet-scoping signals" heading in `~/.claude/CLAUDE.md`. It says which is the case (not installed, disabled, another version, or an earlier installation left beside it, which would run a second watcher) with a button to open Agent Set-up. A plugin newer than the app raises no notice. It reads them when the window opens and again whenever the window comes to the front, so that the notice clears once the plugin has been updated, without reopening the window.

## The manual (R18, P14 to P16)

The mock-up the owner reviewed is [`manual-mockup.html`](manual-mockup.html): a session window with a **?** on each panel and **How do I…** in the Help menu, and the manual window beside it playing a lesson.

**Entry points.** Each panel's header carries a **?** at its right; it drops down the lessons whose script names that panel, each with Play, and a last line, "All lessons, How do I…". The Help menu's How do I… (⌘? on macOS, F1 on Ubuntu) opens the manual window with its search field focused; the search matches every word typed against each lesson's title and captions.

**The manual window.** One per app, opened beside the session window it was called from. Its top shows the lesson's number and title and "← All lessons"; below, a stage holding the demo session's window, drawn by the same renderer as a real session window; below that, the controls: Pause and Play, Back a step, Replay, Captions, Sound, and the step counter. A lesson marked macOS only, such as lesson 2, is not listed on Ubuntu.

**The demo's window.** The manual window is a session window opened on a fresh copy of the demo, in the app's own folder (`manual-demo` beside its settings), whose state, memory and work files are read and written there and never in `~/.garnet-scoping/boards`. Its Sessions panel lists the demo's four sessions alone (the CSV parser, and three others: one waiting on a question, one idle, one no longer running), so that no lesson opens a real session; another demo session's window opens on the same copy; its state is always Working, or Waiting for you while its own Hold is on, and it is never counted on the Dock. Replay and Back a step make a fresh copy and reopen the window where it was, which then does the earlier steps without pointer or voice, each given time to take effect.

**Telling it apart (R18.12).** The manual window's body carries `manual-window`. Its frame is a fixed, pointer-transparent layer over the window's edge, 9 px of `repeating-linear-gradient(45deg, …)` stripes in teal (`--demo: #1d9e75`) cut to a frame by a CSS mask, with the body padded by the same 9 px so that nothing lies beneath it. The lesson bar (`#manual-top`) is drawn in dark teal with the practice sentence and a Leave the manual button, which closes the window. The window's title is set to "garnet-scoping Manual" in place of the session's, and the Sessions panel tags each row whose project is the demo's.

**A lesson's script.** A JSON file per lesson in `manual/lessons/`, holding its number, title, group, the panels that list it, the platforms it plays on, and its steps. A step names the element it acts on by a `data-ui` attribute the interface carries for the purpose (`data-ui="hold"`, `data-ui="panel-plan"`), the action (point, click, type a given text, wait), and the caption, which is also what the voice says. The last step is the try: the pointer withdraws, the caption asks the person to act, and the manual waits for that action on the named element, with Skip the try beside it.

**Lessons outside the window.** Two lessons teach what lies in the app's other windows: 25 (Agent Set-up) and 31 (Speech, in Settings). A `window` step opens that window; a lesson cannot point inside it, nor have the person try it on the demo, since Settings would change the person's own setting. These two lessons therefore end without a try, a departure from R18.6 confined to them. For lesson 26, the demo's window always shows the notice that the install is stale.

**The agent's side.** A lesson that shows a reply (an aside answered, a note pinned, a request answered) has an `agent` step, which writes into the demo's copy what an agent would: a request to its request file, or the answer to the last aside. Nothing is sent to a real agent.

**Playing.** The pointer is an overlay that moves to the named element's centre over about a second; a click is shown as a brief ring and then performed on the demo, so the demo's own code changes what it shows (Hold turns to Holding). Each step's audio plays as its caption appears; the next step starts when both the audio and a minimum time have passed. Back a step restores the demo to the state recorded before that step; Replay restores it to the start.

**The demo session** (P16) is a folder in `manual/demo/` holding a short transcript and a state file, read by the same code that reads a real session. The manual window gives that code the demo folder in place of the boards folder, so a lesson's Hold is written there and goes nowhere; the folder is copied afresh for each lesson, so one lesson's clicks never carry into the next.

**Voice-over** (P14). The audio is made when a lesson is written, not when it is played: `scripts/voice-lessons.mjs` has phonorheos speak each changed caption, and each lesson's closing line, in the voice bf_emma into a WAV file (`phonorheos say --to-file`), and macOS's `afconvert` compresses it to AAC at 32 kbit/s as `manual/audio/<lesson>-<step>.m4a` (`<lesson>-done.m4a` for the closing line), with the text's hash in `manual/audio/index.json`. The 143 files of the 25 lessons come to 3.6 MB (as WAV they would be about ten times that). The script therefore runs on a Mac; the app plays the files on every system with the renderer's own audio element, and never calls phonorheos. A step waits for its voice to end and for its caption's reading time, whichever is longer.

**Kept current** (R18.11). A test reads every lesson and fails when a `data-ui` name a step uses is no longer present in the renderer's source, when a lesson's panel no longer exists, or when a caption's hash differs from the one its audio was made from. The last means that a changed caption cannot ship with the old voice.

**What phonorheos provides.** phonorheos 0.10.0 renders speech to a file without playing it: `POST /render` returns the speech as WAV (24 kHz, mono, 16-bit) once complete, and `phonorheos say --to-file <path.wav>` writes it (phonorheos decision R1). It writes WAV only, since Opus would add a C library to its three signed builds; the compression to AAC is done here, by the script above.

## Resizing panels (R19)

`layout()` in `session.js` places a splitter element between each pair of visible neighbours each time the open panels change, between the Desk's sections in their order. The Desk is a row, so every splitter is vertical.

Sizes are kept as flex weights, one per Desk panel (defaults 2.4 Sessions, 3 Desk, 5 Trail, 2.2 Memory, 2.2 Discuss, 3 Subagents, the shares used before splitters). A drag moves weight between the two neighbours only, clamped so that neither falls below 90 px, using pointer capture. A double-click restores the two neighbours' defaults. The weights are stored in `localStorage` under `garnet.sizes`, beside `garnet.panels`; the manual window keeps them in memory, as it does the panels. A stored `board` size or panel visibility, kept by versions that had a board panel, is ignored on loading and is not written again; there is no migration.

## Spawned sessions (R20)

`src/main/spawned.js` reads the desktop app's session records, `local_*.json` two folders under `~/Library/Application Support/Claude/claude-code-sessions/`, on macOS only (elsewhere it returns nothing). From each it takes `sessionId`, `cliSessionId` and `spawnedFrom.sessionId`, and keeps them by file and modification time, so that a refresh reads only the records that changed. It returns, for each transcript id, the transcript id of the session that started it. `listSessions` adds that as `parent` to each session; a record it cannot parse, or one without those fields, adds nothing (R20.3).

The Sessions panel orders the top-level sessions as before (R8.3) and places each session's spawned sessions after it, in the same order, recursively, a session whose parent is not in the list being top-level. In the by-project views a spawned session follows its parent even when its own folder differs. Each spawned row is indented 18 px a level, with a 1 px line at its left in the line colour, and its second line reads "started by the session above · <ago>". A parent's row has a chevron (`data-ui: session-fold`) that folds its spawned sessions; the folded set is kept in `localStorage` under `garnet.sessions.folded`, and a folded parent's title is followed by "· N spawned". The filter matches spawned sessions on their own; a match keeps its parent's row in view, so the indentation keeps its meaning.

## What's This (R21)

`renderer/src/whats-this.js` runs the mode in every session window but the manual's. Entering it (the header's `whats-this` button, or the main process's `whats-this` message from the Help menu item, accelerator `Alt+Cmd+Shift+/` on macOS and `Shift+F1` elsewhere) adds `body.whats-this`, whose rule gives every element `cursor: help`, and shows the line under the header. Listeners on the document in the capture phase take `pointerover`, `pointerdown` and `click` before any element's own handler: the element asked about is the nearest ancestor with a `data-ui` name, outlined by a positioned box with its name, and a click calls `preventDefault` and `stopPropagation`, so that no button or row acts.

The descriptions are `manual/whats-this.json`, a name, an explanation and a purpose for each `data-ui` name (the purpose shown on its own line, muted), shipped with the manual; names made from a pattern (`lessons-<panel>`, `menu-<label>`) share one entry by prefix. The lessons for an element are those with a step whose target names it; with none, those whose `panels` include the nearest panel (`panel-*` or `pane-*`) that holds it, and the card says "Lessons for this panel". The test that holds each lesson's targets to the interface's names (R18.11) also holds every name to a description.

## Speech (R22, P18)

`src/main/speech.js` owns phonorheos. It speaks HTTP to phonorheos's Unix socket only (`PHONORHEOS_SOCKET`, else the macOS Application Support path, else `$XDG_RUNTIME_DIR/phonorheos/` or phonorheos's data folder on Linux), so no network is reached (R5.4). `check()` asks `GET /health`, then `GET /status` for the version and the voice's state, and `GET /voices` once per version phonorheos reports; a phonorheos without that endpoint gives an empty list and only its default is offered. It runs at start, whenever a window comes to the front, 300 ms after anything changes in the socket's folder (watched once the folder exists), and every 30 seconds. Every window, Settings included, is sent `speech:changed` when what was found changes.

**Events.** A and B come from `computeLive`: `transitions()` compares each listed session's live state with the one last seen (nothing on the first, so start-up is silent) and reports a session that has begun waiting (a hold the person asked for excepted) or has become idle with the person's turn. D, the agent's answer on the board, is withdrawn, with its switch, Try button and sentence; an old `board` key in a settings file is dropped on reading. The manual's demo never speaks. `event()` drops an event whose setting is off, keeps one of each kind per session in the burst, and 1.5 s after the last one speaks `sentence(burst)`: one event as it is, several named together by kind. The app sends whatever phonorheos's mute; muting is phonorheos's own concern.

**Settings.** `settings.speech` holds `waiting`, `finished` and `readAloud`, all false until the person turns them on, and `voice` (null for phonorheos's default). The Settings window's Speech section shows the status line, a switch and a Try for each alert, Read aloud, and the voices phonorheos lists; its controls are disabled while phonorheos is not found.

**Read aloud.** While `readAloud` is on and phonorheos is found, the session window adds Read aloud and Stop to the row menu, the Last word, aside answers and the agent's notes, and What's This cards add them too. They call `speech:say` and `speech:stop` (`POST /speak` and `POST /stop`). The text read is what the window shows, so raw output is never read (R5.2).

## Versions checked

The app carries the list of Claude Code versions its reader was checked against, and the Desk says when a session's version is newer than any of them (R6.2). The first version was checked against 2.1.170 to 2.1.299, and later against versions up to 2.1.345. How a newer version is checked, and the record of each check, are in `claude-code-compatibility.md`.
