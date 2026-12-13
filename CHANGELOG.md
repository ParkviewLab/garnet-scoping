# Changelog

All notable changes to this project are recorded here.

## [Unreleased]

## [v1.2.1] - 2026-12-13

### Highlights

`--agent-setup` now works on Linux machines with no display, such as over SSH, where it previously aborted with a Chromium "Missing X server or $DISPLAY" error; macOS behaviour is unchanged. In switch mode, an uncaught exception or a stdout error now prints a line and exits 1 rather than leaving the run hanging. Cleanup of the plugin folder also removes stale `.tmp-<pid>` files older than a minute, which were previously kept indefinitely and copied into Claude Code's plugin cache.

### Bug fixes

- Run --agent-setup on Linux without a display (#138)

## [v1.2.0] - 2026-12-13

### Highlights

This release adds an `--agent-setup` command-line switch that installs or updates the Claude Code plugin without opening a window, running the same code as the Install or Update button under Help > Agent Set-up…. It writes the plugin folder, runs only the commands needed, prints a single line of JSON describing the before and after state and each command run, and exits 0 when the plugin ends up current or 1 when it does not. It takes no single-instance lock, so it can run alongside an already-open instance, and it hides the Dock icon on macOS.

### Features

- Add the --agent-setup switch to install or update the plugin without a window (#136)

## [v1.1.0] - 2026-12-12

### Highlights

The app's Claude Code plugin marketplace is now written to the application's own user-data folder rather than `~/.garnet-scoping/claude-plugin`; the old folder is left in place so installations that have not yet moved keep working. Help now offers Agent Set-up…, replacing Set-up Info, which locates `claude`, reads whether the plugin is missing, disabled, older, newer or installed from another folder, and offers Install or Update that run Claude Code's own `claude plugin` commands and show their output, alongside the equivalent commands for running by hand. Session window notices and hints, the manual (lessons 25 and 26 and What's This), the README and the downloads page have been updated to match, and runs from source now use a separate `garnet-scoping-dev` data folder.

### Features

- Agent Set-up installs the plugin from <userData>/claude-plugin (P5) (#134)

### Docs

- Add the Agent's Unanswered Questions panel (#133)

## [v1.0.2] - 2026-12-10

### Highlights

Compatibility is confirmed through Claude Code 2.1.345. The Trail now describes idle compactions accurately: sessions compacted automatically while you were away, or after the prompt cache expired, are labelled "by Claude Code, from a summary written whilst you were away" and "by Claude Code, because the prompt cache had expired" rather than the previous, incorrect "the context was full". Five new Claude Code bookkeeping record types are ignored instead of reported as unknown.

### Bug fixes

- Claude Code 2.1.345 compatibility (#131)

## [v1.0.1] - 2026-12-10

### Highlights

Session windows now re-check the installed Claude Code plugin each time they come to the front, rather than only when they open, so a stale-version notice clears once the plugin is updated instead of lingering until the window is closed and reopened. The download page also regains a screenshot, showing a session window with the Desk, Trail and Memory.

### Bug fixes

- Check the plugin again whenever a session window comes to the front (#129)

### Docs

- A new screenshot on the download page, without the board (#128)

## [v1.0.0] - 2026-12-10

### Highlights

The Board panel is gone, along with its toggle, splitter, Excalidraw editor, on-board questions and its side in Settings; boards now belong to Koinographa, which opens existing boards with every shape and image. Every Desk signal is unchanged — Discuss, Hold and its release, notes and their answers, Away, asides and receipts — and a stored board side, panel state or size is simply ignored. Manual lesson 27 has been removed and lessons 05, 06 and 25 no longer mention the board, with their changed captions voiced again.

### Breaking changes

- Remove the Board panel, now that boards are Koinographa's (#126)

## [v0.17.1] - 2026-12-08

### Highlights

On Linux, the application icon now appears in the Dock and app switcher instead of GNOME's generic placeholder. The `.deb` package installs the icon at 16 through 512 pixels, sizes the hicolor theme actually lists, and the window's Wayland app_id is set to match the desktop entry so running windows are associated with their icon.

### Bug fixes

- Install the icon in the sizes the Linux icon theme lists, and name the window (#124)

## [v0.17.0] - 2026-12-08

### Highlights

The board's agent-facing side now belongs to Koinographa: garnet-scoping no longer registers `board_read`, `board_change` or `board_answer`, and sessions have no board tools until Koinographa's plugin is installed. In their place the plugin registers a single tool, `desk_answer`, for the Desk's own signals — Hold, Discuss, Away, Asides and Notes still reach sessions, while board review and questions do not; the board panel, the session rendition, the manual and the docs have been reworded to match, and manual lessons 20 to 24 are withdrawn. The transcript reader has also been checked against Claude Code 2.1.328, where a new `relocated` record type is now ignored rather than raising the Desk's notice about unknown record kinds.

### Breaking changes

- Hand the board's tools and signals to Koinographa (#121)

### Bug fixes

- Claude Code 2.1.328 compatibility (#118)

### Docs

- Idea: seeing sessions on other machines on the LAN (#117)
- Idea: the LAN sessions design, proposed (#119)
- Remove what the board handover made untrue (#122)

## [v0.16.0] - 2026-11-21

### Highlights

This release adds optional spoken alerts through phonorheos, found only over its local Unix socket so the app still makes no network connection. Four features, each off until enabled in a new Speech section in Settings, cover a session beginning to wait for you, a session finishing its turn, the agent answering a question or Review on the board, and a Read aloud command on row menus for the Last word, aside answers, agent notes and What's This cards; Settings shows whether phonorheos was found, offers a Try button per alert, and lets you pick a voice from phonorheos's list where available. Events within 1.5 seconds of each other are merged into one sentence, and no alerts fire at start-up. The README now links the documentation site and offers the download page ahead of the releases page.

### Features

- Speech through phonorheos (R22) (#115)

### Docs

- Link the documentation site and the download page from the README (#113)
- Speech through phonorheos (R22) (#114)

## [v0.15.0] - 2026-11-21

### Highlights

This release adds a documentation site at parkviewlab.github.io/garnet-scoping/, with an introduction, an index of the project's documents, and a download page offering the macOS .dmg, Ubuntu .deb and AppImage installers alongside a screenshot and install steps. The README now reflects that the macOS build has been signed and notarised since 0.14.3, so the app opens like any other; earlier releases still need Control-click, Open on first launch.

### Features

- A documentation site with an introduction and a download page (#111)

### Docs

- The macOS build is signed and notarised from 0.14.3 (#110)

## [v0.14.3] - 2026-11-21

### Highlights

The repository has moved from garycoding to ParkviewLab on GitHub, and the links that pointed at the old account — the README's releases link, the homepage in package.json, the About window's source code and releases links, and the update publishing target — now point at the new location. Older changelog links are left unchanged and continue to redirect. The README's Ubuntu install instructions no longer pin a specific version number.

### Docs

- Garnet-scoping now lives in ParkviewLab (#108)

## [v0.14.2] - 2026-11-21

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- What's This cards say what each thing is and what it is for (#106)

## [v0.14.1] - 2026-11-21

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- What's This flickers: an unclosed CSS rule dropped its styles (#104)

## [v0.14.0] - 2026-11-21

### Highlights

_Highlights were not generated for this release._

### Features

- What's This, a mode that asks what any element is (R21) (#101)
- The manual window framed in teal stripes, with a practice strip (R18.12) (#102)

## [v0.13.1] - 2026-11-21

### Highlights

_Highlights were not generated for this release._

### Docs

- The plugin and spawned sessions in the README and the manual (#99)

## [v0.13.0] - 2026-11-21

### Highlights

_Highlights were not generated for this release._

### Features

- Spawned sessions in the Sessions panel, and garnet-scoping as a Claude Code plugin (#97)

## [v0.12.0] - 2026-11-15

### Highlights

_Highlights were not generated for this release._

### Features

- Splitters between the open panels (#95)

## [v0.11.0] - 2026-11-15

### Highlights

_Highlights were not generated for this release._

### Features

- Name the elements the manual's lessons act on (#85)
- The manual's demo session (#86)
- The manual window and lesson player, with two lessons (#87)
- The manual's lessons for following the agent (7 to 13) (#88)
- The manual's lessons for talking to the agent (15, 17, 18, 19) (#89)
- The manual's lessons for getting around (1 to 6) (#90)
- The manual's lessons for working on the board (20 to 24) (#91)
- The manual's lessons for setting up (25 to 28) (#92)
- The manual's voice-over, in bf_emma (#93)

### Docs

- The manual's requirements and design (R18) (#84)

## [v0.10.2] - 2026-11-14

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- Say signals wait for the turn's end while the agent works (#82)

## [v0.10.1] - 2026-11-14

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- Ship the garnet-board extension in the package (#80)

## [v0.10.0] - 2026-11-14

### Highlights

_Highlights were not generated for this release._

### Features

- A Subagents panel and a compaction marker in the Trail (#72)
- Background work, scheduled jobs and wake-ups in Waiting (#73)
- Board tools the agent calls, answered with what became of each request (#74)
- Questions on the board, sent with Review and answered on the board (#75)
- Notes the agent pins to items, and receipts for the person's signals (#76)
- Asides answered by a copy of the session, and an Away toggle (#77)
- Set-up Info installs the board extension and current rules, and the app says when they are stale (#78)

## [v0.9.0] - 2026-11-14

### Highlights

_Highlights were not generated for this release._

### Features

- Live state for every session in a Sessions panel (#69)

### Bug fixes

- Ignore the new record types of Claude Code 2.1.325 (#70)

### Docs

- Propose live state, dispatches, wake-ups, compaction and board tools (#63)
- Propose board questions, agent notes, receipts, asides, Away and the manual (#65)
- Record the results of the four probes (#66)
- Make the session list a Sessions panel (#67)
- Propose live state and the Sessions panel (#68)

## [v0.8.5] - 2026-11-14

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- Raise the checked Claude Code versions to 2.1.325 (#62)

## [v0.8.4] - 2026-11-09

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- File addresses and paths of delivered files (#60)

## [v0.8.3] - 2026-11-01

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- Claude Code 2.1.309 compatibility (#57)

### Docs

- The northstar (#27)

## [v0.8.2] - 2026-10-20

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- Give the channel's meta values as strings (#55)

## [v0.8.1] - 2026-10-20

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- Never run the watcher at a new session's start (#53)

### Docs

- The Ubuntu install command for 0.8.0 (#52)

## [v0.8.0] - 2026-10-20

### Highlights

_Highlights were not generated for this release._

### Features

- Claude Code runs the watcher itself, as a rewake hook (#50)

### Docs

- The Ubuntu install command (#49)

## [v0.7.0] - 2026-10-20

### Highlights

_Highlights were not generated for this release._

### Features

- Ubuntu, beside macOS (#47)

## [v0.6.2] - 2026-10-20

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- The jump highlight in yellow (#45)

## [v0.6.1] - 2026-10-20

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- A resumed or forked session takes over its board (#43)

## [v0.6.0] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- A Discuss badge in place of the flag (#40)

### Bug fixes

- The watcher fires only on new signals (#41)

### Docs

- In-flight idea, Quote (#39)

## [v0.5.0] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- Preview delivered files in the app, and discuss them (#35)
- Discuss as a flag on each row (#36)
- The list of requests to discuss, and the jump to each (#37)

## [v0.4.1] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- For you, the files the agent sent the person (#32)

## [v0.4.0] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- Fit, to zoom the board to its whole drawing (#28)
- Images on the board (#30)
- The microscope icon (#31)

### Docs

- In-flight idea on knowing when a Claude Code release breaks garnet-scoping (#29)

## [v0.3.0] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- Mark rows of the Desk to discuss (#23)
- Hold, to stop the agent after its current step (#24)
- The channel, and Set-up Info for the watcher (#25)

## [v0.2.2] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- The board keeps its full layout on a left or right half (#21)

## [v0.2.1] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Bug fixes

- The plan is complete once the agent wraps up (#19)

## [v0.2.0] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- Desk, Trail, Memory and Board as panels turned on and off (#16)
- Editing and Review signals on the board (#17)

### Bug fixes

- Render the Last word as Markdown (#15)

## [v0.1.2] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- The board's own look, midnight blue and yellow ink (#12)
- A whiter yellow for the board's ink (#13)

## [v0.1.1] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- The board in a plain face with crisp lines (#10)

## [v0.1.0] - 2026-10-19

### Highlights

_Highlights were not generated for this release._

### Features

- The transcript reader, session model, session list and memory store (#4)
- The session list and the Desk (#5)
- The shared board (#6)
- About, licences, icon and the macOS release (#7)

### Docs

- Write the requirements, draft 1 (#1)
- Add three collaboration ideas to the in-flight ideas (#2)
- Requirements draft 2 and the design (#3)
- The README for the first release (#8)

### Direct commits

- chore: start the repository at the specification stage (3d1187d)
