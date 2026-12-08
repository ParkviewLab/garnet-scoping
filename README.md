# garnet-scoping

<img src="build/icon.png" alt="The garnet-scoping icon" width="128" align="right">

A desktop app for macOS and Ubuntu that shows what a Claude Code session is doing, for the person working with it, and shows the boards the person drew in it before boards became Koinographa's.

Documentation: https://parkviewlab.github.io/garnet-scoping/

It reads each session's transcript, the file Claude Code writes as the session runs, and opens on the most recently active session. Each session's window shows:

- **Sessions:** every session on the machine with its live state (Working, Idle, Waiting for you, Not running), and, for one waiting, what it waits on and since when; waiting first, recent first by project, or alphabetically by project. A session that another session started is listed, indented, beneath it, with an arrow on the parent that folds such sessions away. The Dock icon counts the sessions waiting for you. Click a session to open its window.
- **Desk:** the agent's plan and the step it is on, what it is doing now, what it is waiting on, the files it has read and changed, the project's memory notes, its last word and any question it has not had answered, and beneath them the session's trail, turn by turn.
- **For you:** the files the agent has sent you in the session, newest first, with thumbnails for images. Click one to preview it in the app; right-click for Discuss and for opening it in its default app.
- **Board:** an earlier Excalidraw whiteboard of that session, kept as it was. Boards are now [Koinographa](https://github.com/ParkviewLab/koinographa)'s: agents read and change a Koinographa board with its own tools (`board_read`, `board_change`, `board_answer`), and garnet-scoping offers no board tools or board signals. The panel stays for the person's existing boards, with a line pointing to Koinographa; Review, Editing and the controls for asking a question are withdrawn, and nothing on these boards is sent to an agent.
- **What's This and the manual:** press the **?** at the right of a window's header (or ⌥⌘?, ⇧F1 on Ubuntu) and click anything to see what it is for and the lessons that teach it; the manual's lessons play on a demo session, and How do I… (⌘?, F1 on Ubuntu) searches them all.

The app only reads what Claude Code writes: it never writes under `~/.claude`, and it makes no network connection. Each window follows its transcript as it grows, so the Desk is current whilst the session runs.

## Install

Download from the [download page](https://parkviewlab.github.io/garnet-scoping/downloads/), or from the [releases page](https://github.com/ParkviewLab/garnet-scoping/releases).

- **macOS (Apple silicon):** open the `.dmg` and drag garnet-scoping to Applications. From 0.14.3 the app is signed with a Developer ID and notarised by Apple, so it opens like any other. Releases before 0.14.3 were not signed: macOS refuses their first launch until you open them once with Control-click, Open.

- **Ubuntu (x64):** the `.deb` puts the app in `/opt/garnet-scoping` and in the applications menu. On Ubuntu, install with:

  ```bash
  sudo apt install ./garnet-scoping-<version>-amd64.deb
  ```

  Or run the `.AppImage` directly after `chmod +x` on it. With the AppImage, the watcher cannot find the app's binary on its own; set `GARNET_SCOPING_APP` to the AppImage's path in your shell profile.

Then open **Set-up Info** from the app's menu and run its two install commands in a terminal; they install the garnet-scoping plugin into Claude Code (see [Signals reaching the agent](#signals-reaching-the-agent)). The plugin is then listed on the Claude app's Plugins page (Settings, Plugins), where it can be turned off and on. If you used garnet-scoping before 0.13, paste Set-up Info's third block into a session as well, to remove the earlier installation.

The app does not check for newer versions, since it makes no network connection; new releases appear on the releases page. After installing a new release, run Set-up Info's two update commands, so that the plugin matches the app; each session window says when it does not.

## The boards, kept for the person

Each session's earlier board lives in `~/.garnet-scoping/boards/`, named by the session's id (`<id>.excalidraw`, with images in `<id>.files/`; `<id>.board.md` is no longer a rendition of the board but the session's signals for the agent: Hold, Discuss, Away, asides and notes). Nothing of an existing board is deleted or converted, and the person can still look at it and draw on it in the Board panel, whose header says that boards are now Koinographa's. When a conversation is resumed or forked under a new session id, the new session's board still takes over the earlier one's drawing, by copy, the first time its window opens.

Agents no longer read or change these boards: the plugin registers no `board_read`, `board_change` or `board_answer` (Koinographa's plugin serves tools of those names, on its own boards); its one tool, `desk_answer`, answers the Desk's signals (Discuss, Hold, notes) and takes no board key, and the app does not carry out the board keys of a request file (`add`, `relabel`, `remove`, `removeExchange`, `answers`, `reviewed`). A request holding any of them is removed and its outcome (`<id>.outcome.json`) says that boards are Koinographa's; its Discuss, hold and note keys are still applied. The board sends no signal: Review, Editing and the questions are withdrawn, and a Review left standing in an older state file is not reported to the agent.

## Discussing a row, for the agent

Any row of Plan, Now, Trail, Memory or For you can be marked to discuss: the right-click menu marks it with or without a note, and a double-click marks it too. A marked row shows a Discuss badge at its right-hand end, filled while it is a request; clicking the badge turns the request off or on again. The header's Discuss button counts the open requests and lists them all, as does the Discuss panel; choosing one shows the item where it is, highlighted for two seconds. Each mark goes into `<id>.state.json` beside the board, under `"discuss"`, with the row's panel, its text, the note, its status (`open`, `off` or `answered`), and, for an action, its id in the key (`action:<id>`). The rendition's Discuss line counts the open marks. The agent answers in the conversation, then records a one-line answer, shown on the Desk, with a request:

```json
{ "discussed": [{ "id": "<mark id>", "answer": "A flaky watcher; fixed in the next release." }] }
```

## Hold, for the agent

The Hold button on a session's window asks the agent to stop after its current step. The state file's `"hold"` reads `"requested"`, and the rendition's Hold line says so. The agent finishes the step it is in, starts no other, and confirms with `{"holding": true}`; the button then shows "Holding". The person releases the hold with the same button, and `"hold"` returns to `"off"`, with `"releasedAt"` recording when. The release is a signal like the others: the watcher (or the channel) wakes an idle session with a notice that the hold has ended, a session that was working learns it when its turn ends, and the rendition's Hold line reads "no (released at …)". The agent answers its signals with the tool `desk_answer`; the rendition and the rules say so, and give the request file only as a fallback. Nothing running is cancelled.

## Signals reaching the agent

Discuss, Hold, notes and Away are written to the session's state file. For the agent to notice them without a message from the person, open **Set-up Info** in the app's menu:

- **The plugin (any session).** garnet-scoping's side of Claude Code is one Claude Code plugin, `garnet-scoping`, which the app keeps at its own version in a local marketplace in `~/.garnet-scoping/claude-plugin`. Set-up Info gives the two `claude plugin` commands that install it, and the two that update it after an app update; the plugin is then listed on the Claude app's Plugins page. It brings a watcher, which Claude Code itself runs as an `asyncRewake` hook at the end of every turn and when a session is resumed (a new session is watched from the end of its first turn, because Claude Code waits for any hook run at a new session's start); the Desk's tool, `desk_answer`; the Desk's tool, `desk_answer`; and the rules for answering signals, which its session-start hook gives each session at its start and after a compaction. When a signal appears, the watcher exits and Claude Code wakes the session at once, mid-task or idle, with a description of the new signal. Nothing depends on the agent remembering to watch, and since the desktop app does not count a hook as work, a waiting watcher raises no "Claude is still working" warning on quit. Versions up to 0.12 installed these pieces one by one into `~/.claude`; Set-up Info has the text that has Claude remove them, and each session window says while they remain.
- **The channel (terminal sessions).** garnet-scoping ships a channel server, an MCP server that pushes each signal into the session the moment it appears. Claude Code supports channels as a research preview, in terminal sessions only; the desktop app does not load them yet. The second block is the command that starts a terminal session with it. The server runs with the app's own binary, needs no separate Node install, and opens no network connection.

## Speech

When [phonorheos](https://github.com/ParkviewLab/phonorheos), the lab's speaking app, runs on the same computer, garnet-scoping can speak through it. It reaches phonorheos over its local socket only, never over the network. In Settings, under Speech, each feature is off until you turn it on:

- **A session needs you:** spoken when a session stops for a permission or a question.
- **A session finishes its turn:** spoken when the agent ends its turn and it is yours.
- **Read aloud:** a Read aloud button, with Stop, on rows, the Last word, aside answers, the agent's notes and What's This cards.

The voice is chosen from those phonorheos lists. Alerts that arrive together are said in one sentence, and they are sent whether or not phonorheos is muted; phonorheos shows what arrived while it was muted.

## Limits

The transcript is Claude Code's internal format, not a published interface, and a new version of Claude Code may change it. This release was checked against Claude Code 2.1.170 to 2.1.328; the Desk says when a session's version is newer than that, and counts any record it does not recognise, so that a change shows rather than passing silently. Subagents' own transcripts are not shown.

## Documents

The project's purpose, its intents and the axioms that follow from them are in [`docs/northstar.md`](docs/northstar.md), the authority over every other document. The requirements are in [`docs/requirements.md`](docs/requirements.md) and the design in [`docs/design.md`](docs/design.md). Ideas not yet decided are in [`docs/in-flight_ideas.md`](docs/in-flight_ideas.md).

## Contributing

See [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md). The app is licensed under AGPL-3.0-or-later; see [`LICENSING.md`](LICENSING.md). The name garnet-scoping and its icon identify this project and are not covered by that licence: a modified version must use another name and icon.

---
<sub>© 2026 Gary Frattarola · Licensed under [CC-BY-4.0](LICENSES/CC-BY-4.0.txt)</sub>
