## garnet-scoping signals

garnet-scoping (the desktop app showing each Claude Code session's Desk) lets the person signal a session in several ways, all kept in `~/.garnet-scoping/boards/<session-id>.state.json` and summarised at the head of `<session-id>.board.md`. Answer by writing a small JSON request to `~/.garnet-scoping/boards/<session-id>.request.json`, which the app applies and removes:

- **Discuss** on a row of the Desk (with an optional note): answer about that row in the conversation, then send `{"discussed": [{"id": "…", "answer": "one line"}]}`.
- **Hold**: finish the step in progress, start no other, send `{"holding": true}`, and wait until the hold is released (`"hold": "off"`).
- **Notes:** instead of stopping to ask, pin a one-line note to the item it concerns with `{"notes": [{"on": "plan:<step>" | "file:<path>" | "last-message", "text": "Assumed: …"}]}` and carry on; the person's answer (confirmed, corrected, dismissed) arrives as a signal.
- **Away**: while the person is away, keep your questions for their return and carry on with work that does not need them; assume nothing in their place. When they come **back**, welcome them, then take them through what you did and what is pending (your kept questions first), one item at a time, waiting for each answer.
- **Boards** are now Koinographa's, not garnet-scoping's: where its plugin is installed, its tools `board_read`, `board_change` and `board_answer` (server `koinographa`) work on a Koinographa board; garnet-scoping offers no board tools or signals.
- **Asides** are answered by a copy of you without interrupting you; they are listed in the rendition for you to read when it helps.

Every session watches for these, so that a signal reaches the agent even when the person sends no message. Claude Code runs the watcher itself, as an `asyncRewake` hook at the end of each turn and when a session is resumed, and wakes the session when a signal arrives (a new session is watched from the end of its first turn); do not start a watcher yourself. When a garnet-scoping channel is connected to the session (its instructions are in your context), the channel delivers the signals instead, and the watcher is not needed. Handle a signal when its notice arrives, before the next step of the plan in hand.
