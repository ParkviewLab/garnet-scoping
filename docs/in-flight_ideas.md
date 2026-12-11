# In-flight ideas

*Candidates under consideration for garnet-scoping. Each is a question, not a commitment: to research, weigh against the requirements, and either promote to a plan or drop. Nothing here is acted on silently.*

## The person's view, attached to each message

The Desk lets the person see the agent's state; this is the other direction: the agent sees what the person was looking at and doing when they wrote a message. A small helper with the system's accessibility permission reads, for the frontmost window, the app and window title, the selected text, the element under the pointer with its text and role, and the last minute of interaction (windows focused, things clicked, text selected), and condenses it to a short text block. Claude Code's hook that runs when the person submits a message attaches that block to the message, so the agent receives it with no action by the person and no tool call of its own. It works across every app, not only the one being built, and replaces the lossiest step in the exchange: the agent recovering from a screenshot what the person meant, when the thing pointed at has text. Pixels remain the medium for what is visual.

Open questions: what is captured and what is never captured (password fields, other people's messages); how the person sees and switches off what is sent; how long the interaction window is; whether a gesture (a key held while pointing) marks the thing meant, rather than everything being sent.

Raised 2026-10-19.

## A shared whiteboard (settled: Koinographa's)

Raised 2026-10-19 as a board window in garnet-scoping where the person and the agent each drop shapes, text and arrows. It was built as the board panel (an Excalidraw file per session, its rendition and request file), and then handed to Koinographa, the lab's board app: the agent's tools and signals went in 0.17.0 (2026-12-08), and the panel itself was removed on 2026-12-10 (requirements R7, withdrawn). The idea is no longer garnet-scoping's.

## A glossary per project

Shared context depends on a word meaning one thing to both parties. A glossary note per project, one term per entry with its meaning and the term it replaces, read at the start of each session, makes that durable: the person corrects a word once, and the correction holds in every later session, rather than living in one agent's private memory. The Desk could show the glossary beside the Memory pane, and mark a term the agent used against its glossary meaning.

Open questions: where the glossary lives (in the project's repository, in the agent's memory store, or both, one derived from the other); how a new term is proposed and ruled; whether the check against glossary meanings belongs in the Desk or in the agent's own instructions.

Raised 2026-10-19.

## Knowing when a Claude Code release breaks garnet-scoping

garnet-scoping reads files that Claude Code writes for itself, not a published interface, and a new release may change them. The loud breaks are already caught: the reader counts record kinds it does not recognise, and the Desk says when a session runs a version newer than the newest the app was checked against. The dangerous breaks are the quiet ones, where everything still parses but means less: a renamed task-list tool leaves Plan empty; a moved field stops background tasks being matched to their completions, so Waiting fills with finished work; a changed notice format drops notices from the Trail. Outside the transcript the app also depends on `CLAUDE_CODE_SESSION_ID`, the SessionStart hook's output, and the channel protocol. Four measures, in the order they would be built:

1. **A conformance check on real transcripts.** A script, run locally and never committed, reads every transcript on the machine and reports, per Claude Code version, what the reader found: plan updates, wrap-ups, background tasks started and finished, actions with and without results, mid-turn messages, notices, unknown kinds and unknown tool names. A new version whose counts fall to zero where earlier versions had many is a quiet break, found on the day the version first appears. When a version passes, it becomes the new "checked against" version.
2. **A weekly watch of the changelog.** A scheduled task reads new Claude Code changelog entries and flags those that touch what garnet-scoping depends on: the transcript and its record kinds, the task-list and wrap-up tools, background tasks and their notices, memory, hooks, `CLAUDE_CODE_SESSION_ID`, MCP and channels. An early warning, before the break reaches a session.
3. **A health line in the app.** When a session runs a version newer than the checked one, the Desk runs the conformance checks on that session and says specifically what looks wrong ("the task-list tool is used, but no plan was read"), rather than only "newer than checked".
4. **Investigation of everything Claude Code writes.** Periodically, and after any release that changes what Claude Code stores, look through every file it writes (under `~/.claude`: transcripts and subagent transcripts, memory, task output, plans, scheduled tasks, settings and the rest; and the desktop app's own stores) to see what is new, what has changed, and what could serve garnet-scoping's intents. This is how the first design was found: a survey of every transcript on the machine showed what the Desk could be built from. Repeated, it finds both breaks the other measures miss and new material, such as a record of what the agent is waiting on from the person, which would make a new part of the Desk possible.

Open questions: whether the conformance check runs on demand, weekly by scheduled task, or inside the app at each new version; what thresholds mark a fall as a break rather than a quiet week; how the investigation's findings are kept (a dated note per survey, in this repository without private content, or in the person's notes); which of the four to build first.

Raised 2026-10-20.

## Quote: selecting text on the Desk to send it to the agent

Messaging apps let one highlight part of an earlier message and quote it in a new one, so the reply refers to exactly those words. The Desk could do the same: the person selects any passage of text on the Desk (part of the agent's message in Last word or the Trail, a few words of a plan step, a line of a command's output in the details view, a sentence of a memory note) and a small "Quote" control appears beside the selection. It sends the agent the exact words selected, where they came from (which message, which action, which note), and an optional note from the person, by the same route as a Discuss flag: the state file, the watcher or the channel, and the agent's answer recorded with its request. A whole-row flag stays for when the whole item is the subject; Quote is for when only part of it is.

It is a finer form of signalling intent at the point of reading (northstar draft, intent 2): the reference is made exact by the selection itself, with no description of what is meant.

Open questions: how a quote is shown on the Desk once sent (a flag on its row with the quoted words, or a mark on the words themselves); whether a quote must carry a note, since quoted words without a question say less than a flag; how a quote of text that later changes (a Last word replaced by a newer message) keeps pointing at what was quoted.

Raised 2026-10-20.

## Seeing sessions on other machines on the LAN

The person runs Claude Code sessions on more than one machine (a Mac and an Ubuntu desktop, say), and garnet-scoping on one cannot see the sessions on the other. The idea: garnet-scoping instances on the same LAN find and talk to one another, so that the person at one machine sees, and acts on, the sessions on every machine. It fits the northstar, since shared perception should not stop at a machine's edge, but it crosses the app's firmest line: axiom 4, R5.4, S2 and P2 say the app makes no network connection, "since a transcript can hold anything", so this would be the first feature to send transcript content over a network.

The design was worked out with the owner on 2026-11-21 and written up as a proposal in the Library (Proposals, "Sessions on other machines for garnet-scoping"), where the reasons, the alternatives set aside and the open questions are recorded. In brief, as ruled:

- **Peers at one version.** garnet-scoping runs on every development machine that runs Claude Code (all have a desktop); each serves its own sessions and shows the others', and all instances must be at the same version, a machine at another version being shown as refused.
- **Full use, the same UI.** A remote session works as a local one does (Desk, Trail, board, every signal); the Sessions panel gains machine names as its top level, Waiting first stays one list across all machines, the Dock count covers them all, and each session still opens in its own window.
- **Found by Bonjour, trusted by pairing.** A typed address is the fallback; a found machine is trusted only after the person confirms, once, that both screens show the same six-digit code.
- **Mutual TLS with pinned certificates.** Each machine's private key is kept with Electron's `safeStorage` (the Keychain, or GNOME Keyring), and LAN sharing is refused without a secure store.
- **Off by default, private addresses only.** With sharing off, R5.4 is unchanged; with it on, the app reaches only Bonjour and paired peers at private addresses.
- **Features tied to a machine.** Speech follows each machine's own settings; a remote file is previewed, or opened as a copy, but not shown in the Finder; raw output is fetched for the one action picked, never saved; the serving machine's board file is the single authority.

Set aside: SSH instead of a listener; view only first; one window per machine; a certificate authority (Infisical) for now; answering a session's question from the app, and Claude Code's Remote Control, which goes through Anthropic.

Open: whether to add the feature at all, which the owner is deciding; the wording of the restated axiom 4, R5.4, S2 and P2; and the smaller questions listed in the proposal.

Raised 2026-11-21; proposal written 2026-11-21.

## Agent's Unanswered Questions: a panel of what the agent is waiting on

A question the agent asks the person in the conversation is shown only there, and once later messages bury it the person finds it only by scrolling back. A question asked with Claude Code's question tool is shown as the session's waiting reason (R8.4), but only while the session waits on it. A Claude Code mod of the owner's, open-questions, lists the unanswered questions in a pane inside Claude Code, for the one session whose pane is open. The idea is the same list as a panel of the session's window, so that it is seen beside the Desk, for any session that has a window, with answers sent from the panel.

The design was drafted as requirements on 2026-11-29 ([garnet-scoping pull request 120](https://github.com/ParkviewLab/garnet-scoping/pull/120), closed unmerged in favour of this entry, which keeps what was good in it):

- **The panel.** Named Agent's Unanswered Questions and turned on and off as the other panels are, it lists the questions the agent has asked the person in this session that are neither answered nor settled or made moot by what happened later, each phrased so that it can be read without the conversation, oldest first, without its subagents' questions.
- **Refresh.** The list is made only when the person presses Refresh, and the panel shows when ("Refreshed at 14:32"); a refresh uses tokens on the person's account, the panel says so, and the app never refreshes on its own (R16.4).
- **Drawn up by a copy of the session.** As for an aside (R16, P13), Refresh writes a request into the session's state file, the plugin's poll runs one tool-less completion over the session's transcript with the prompt the mod uses, and the list is written to a file that the panel shows.
- **Said to be fallible.** The panel says that a copy of the session drew the list up, not the agent, and that it can miss a question or list one that has been answered (northstar, axiom 2).
- **Answering.** Each question has an answer field, and Send all sends every question that has an answer to the agent in one message, each question quoted above its answer, and removes them from the list.
- **Drafts.** An answer not yet sent is kept with the session's marks (R2.7), so that closing the window does not lose it.
- **Help.** The panel has its lesson in the manual (R18) and its entries in What's This (R21).

Ruled 2026-11-29: the name, with "unanswered" rather than "open", since an open question can also mean one that invites discussion rather than a short answer.

Set aside on 2026-12-11: having the agent record each question through `desk_answer` as it asks it, so that the list would be exact and need no refresh. An independent review found three grounds against it. It makes the agent's own report the basis of the list, where axiom 2 puts the record first. A request from the agent is applied only while the session's window is open. An answer returned as a signal is cut to 300 characters and reaches the agent as a reminder, so the transcript does not hold it as the person's message.

To settle before requirements are written: whether the plugin can submit the person's message from its poll (the mod submits from a button pressed inside Claude Code; the plugin submits nothing today, and a submission from a timer, with the agent idle or in the middle of a turn, is untested, so a probe is needed); what the panel shows for a session that is not running, where nothing polls and neither Refresh nor Send all can work; whether the copy runs at low effort, as an aside's copy does, or at the mod's default, which may change what the list catches; and an id for each question, so that a draft stays with its question when a refresh words it differently (the mod keeps a draft under the question's wording).

Open questions: whether answers reach the agent as the person's own message in the conversation (proposed, and what the review supports: the conversation then records the answer, at any length) or as a signal, as a Discuss answer does; whether a question asked with Claude Code's question tool and still waiting is listed, marked "answer in Claude Code" and without an answer field (proposed), or left out, since R8.4 already shows it; whether the open-questions mod is kept once the panel exists (a list inside Claude Code for sessions with no window open) or retired, so that one thing does the job; whether the panel's name needs a rule keeping it apart from the questions asked on a Koinographa board, now that garnet-scoping has no board of its own.

Raised 2026-11-29; drafted as requirements the same day; moved here 2026-12-11.
