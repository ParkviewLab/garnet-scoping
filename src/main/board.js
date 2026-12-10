// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A session's Desk state on disk (R7): the plain-text rendition the agent
// reads, the request file the agent writes, and the state of the person's
// signals (Discuss, Hold, notes, asides, Away). The window reports the
// signals; this module saves them atomically, keeps the rendition current,
// and passes on requests. The names of the files and channels date from the
// board that the app once had: boards are Koinographa's now.

import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises'
import { watch } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

const POLL_MS = 2000

// GARNET_SCOPING_BOARDS points the app at another folder, so that a test run
// never touches the person's files.
export const BOARDS = process.env.GARNET_SCOPING_BOARDS || join(homedir(), '.garnet-scoping', 'boards')

export const boardPaths = (id, dir = BOARDS) => ({
  dir,
  rendition: join(dir, `${id}.board.md`),
  request: join(dir, `${id}.request.json`),
  state: join(dir, `${id}.state.json`),
  // What became of the agent's last request (R12.1): written by the app.
  outcome: join(dir, `${id}.outcome.json`),
})

// The person's signals to the agent: the rows of the Desk they want to
// discuss (R2.7), and a hold (R2.8): the
// person asks the agent to stop after its current step ("requested"), the
// agent confirms it has stopped ("holding"), and the person releases it.
export const NO_STATE = { discuss: [], hold: 'off', holdAt: null, releasedAt: null, notes: [], asides: [], away: { on: false, until: null, at: null, backAt: null } }
// The keys of a request that changed or answered a board, no longer carried out.
const BOARD_KEYS = ['add', 'relabel', 'remove', 'removeExchange', 'answers', 'reviewed']
const HOLDS = new Set(['off', 'requested', 'holding'])
const PANELS = new Set(['plan', 'now', 'trail', 'memory', 'foryou', 'subagents'])
const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : null)
function cleanMark(m) {
  if (!m || typeof m.id !== 'string' || !PANELS.has(m.panel) || typeof m.key !== 'string') return null
  // open: a request to discuss; off: turned off by the person, kept so it
  // can be turned on again; answered: the agent has answered it.
  const status = ['open', 'off', 'answered'].includes(m.status) ? m.status : 'open'
  const answered = status === 'answered' || (status === 'off' && typeof m.answer === 'string')
  return {
    id: m.id.slice(0, 40),
    panel: m.panel,
    key: m.key.slice(0, 400),
    text: str(m.text) ?? '',
    note: str(m.note),
    at: str(m.at, 40),
    status,
    answer: answered ? str(m.answer) : null,
    answeredAt: answered ? str(m.answeredAt, 40) : null,
  }
}
// A note the agent pinned to an item (R14): what it is pinned to, its one
// line, and the person's answer (confirmed, corrected with a line, or
// dismissed).
const NOTE_PANELS = new Set(['plan', 'foryou', 'lastword'])
function cleanNote(n) {
  if (!n || typeof n.id !== 'string' || !NOTE_PANELS.has(n.on?.panel)) return null
  const status = ['open', 'confirmed', 'corrected', 'dismissed'].includes(n.status) ? n.status : 'open'
  return {
    id: n.id.slice(0, 40),
    on: { panel: n.on.panel, key: str(n.on.key, 400) ?? '' },
    text: (str(n.text, 300) ?? '').replace(/\s+/g, ' '),
    at: str(n.at, 40),
    status,
    reply: status === 'corrected' ? str(n.reply, 300) : null,
    answeredAt: status === 'open' ? null : str(n.answeredAt, 40),
  }
}
// The agent's way of naming an item: "plan:<step>", "file:<path>" or
// "last-message".
export function noteTarget(on) {
  const s = String(on ?? '')
  if (s.startsWith('plan:')) return { panel: 'plan', key: s }
  if (s.startsWith('file:')) return { panel: 'foryou', key: s }
  if (s === 'last-message') return { panel: 'lastword', key: 'lastword' }
  return null
}
// An aside (R16): a question about a row, answered by a copy of the session
// with no tools, so that the agent is not interrupted; kept with the marks.
function cleanAside(a) {
  if (!a || typeof a.id !== 'string' || !PANELS.has(a.panel) || typeof a.key !== 'string') return null
  return {
    id: a.id.slice(0, 40),
    panel: a.panel,
    key: a.key.slice(0, 400),
    text: str(a.text) ?? '',
    question: str(a.question) ?? '',
    at: str(a.at, 40),
    answer: str(a.answer, 4000),
    answeredAt: str(a.answeredAt, 40),
    error: str(a.error, 300),
  }
}
// Away (R17): whether the person is away, until when, and when they came back.
function cleanAway(a) {
  return { on: a?.on === true, until: str(a?.until, 40), at: str(a?.at, 40), backAt: str(a?.backAt, 40) }
}
export function cleanState(raw) {
  return {
    discuss: (Array.isArray(raw?.discuss) ? raw.discuss : []).map(cleanMark).filter(Boolean).slice(-100),
    hold: HOLDS.has(raw?.hold) ? raw.hold : 'off',
    holdAt: HOLDS.has(raw?.hold) && raw.hold !== 'off' ? str(raw.holdAt, 40) : null,
    // When the last hold was released; kept while the hold stays off, so that the watcher can tell the session.
    releasedAt: HOLDS.has(raw?.hold) && raw.hold !== 'off' ? null : str(raw?.releasedAt, 40),
    notes: (Array.isArray(raw?.notes) ? raw.notes : []).map(cleanNote).filter(Boolean).slice(-100),
    asides: (Array.isArray(raw?.asides) ? raw.asides : []).map(cleanAside).filter(Boolean).slice(-100),
    away: cleanAway(raw?.away),
  }
}
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')

async function writeAtomic(path, text) {
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, text, typeof text === 'string' ? 'utf8' : undefined)
  await rename(tmp, path)
}

// The agent's view of a session (R7.3): the Desk's signals and what the
// agent should answer, preceded by how to answer. The heading "Board" is the
// name the file has always had.
export function rendition({ title = null, requestPath = '', statePath = '', state = NO_STATE } = {}) {
  const lines = [`# Board${title ? `: ${title}` : ''}`, '']
  lines.push(
    `Hold: ${
      state.hold === 'requested'
        ? `requested${state.holdAt ? ` at ${state.holdAt}` : ''} (finish the step you are in, start no other, send "holding": true, and wait until the person releases it)`
        : state.hold === 'holding'
          ? 'holding (you have stopped; wait until the person releases the hold)'
          : `no${state.releasedAt ? ` (released at ${state.releasedAt}: the hold has ended, and you may start work again)` : ''}`
    }`,
    `Discuss: ${(() => {
      const open = (state.discuss ?? []).filter((m) => m.status === 'open')
      return open.length ? `${open.length} open (rows of the Desk the person wants to talk about; listed under "discuss" in ${statePath || '<id>.state.json'})` : 'nothing open'
    })()}`,
    `Away: ${state.away?.on ? `yes, since ${state.away.at}${state.away.until ? `, back about ${state.away.until}` : ''} (keep your questions for the person's return; carry on with work that does not need them; assume nothing in their place)` : 'no'}`,
    `Notes you pinned: ${(() => {
      const ns = state.notes ?? []
      const answered = ns.filter((n) => n.status !== 'open').length
      return ns.length ? `${ns.length - answered} awaiting the person, ${answered} answered (listed under "## Notes" below)` : 'none'
    })()}`,
    '',
    'This file is written by garnet-scoping whenever the board changes; do not edit it.',
    'To answer a signal, call the tool desk_answer with the keys below (discussed, holding, notes); it applies them at once and says what became of the call. Boards are now Koinographa\'s: garnet-scoping does not change a board for the agent, and desk_answer takes no board key.',
    'For each open "discuss" item, answer the person in the conversation, then call desk_answer with discussed: [ { "id": "…", "answer": "a line shown on the Desk" } ].',
    'When a hold is requested, finish the step you are in, start no other, call desk_answer with holding: true, and wait until the Hold line reads "no". When it does (a release notice says so), the hold has ended: take up work again.',
    'To pin a one-line note to an item instead of stopping to ask (an assumption you made, or something you want looked at), call desk_answer with notes: [ { "on": "plan:<step text>" | "file:<path>" | "last-message", "text": "Assumed: …" } ]; carry on without waiting for the answer.',
    `Only where desk_answer is not offered, write the same keys as JSON to ${requestPath || '<id>.request.json'}; the app applies it and deletes the file.`,
  )
  lines.push('', '## Asides (questions a copy of you answered, without interrupting you)')
  for (const a of state.asides ?? []) lines.push(`- [${a.id}] about "${a.text.replace(/\n/g, ' ').slice(0, 120)}": "${a.question}"${a.answer ? ` (answered: "${a.answer.replace(/\n/g, ' ').slice(0, 300)}")` : ''}`)
  if (!(state.asides ?? []).length) lines.push('- (none)')
  lines.push('', '## Notes')
  for (const n of state.notes ?? []) lines.push(`- [${n.id}] on ${n.on.panel} ${n.on.key}: "${n.text}" (${n.status}${n.reply ? `: "${n.reply}"` : ''})`)
  if (!(state.notes ?? []).length) lines.push('- (none)')
  return lines.join('\n') + '\n'
}

// One session's Desk state: keep it, and watch for requests, asides and receipts.
export function openBoard(id, { title = null, dir = BOARDS, onState, onDelivery }) {
  const p = boardPaths(id, dir)
  let state = { ...NO_STATE }
  const stateLoaded = readFile(p.state, 'utf8').then(
    (t) => {
      try {
        state = cleanState(JSON.parse(t))
      } catch {}
    },
    () => {},
  )
  let closed = false

  async function writeRendition() {
    await writeAtomic(p.rendition, rendition({ title, requestPath: p.request, statePath: p.state, state }))
  }

  // The window reports the person's signals; the state is kept on disk and in
  // the rendition.
  async function setState(next) {
    await stateLoaded
    const before = state
    state = cleanState({ ...state, ...next, discuss: next.discuss ?? state.discuss })
    if (state.hold !== before.hold) {
      state.holdAt = state.hold === 'off' ? null : now()
      state.releasedAt = state.hold === 'off' ? now() : null
    }
    await mkdir(dir, { recursive: true })
    await writeAtomic(p.state, JSON.stringify(state, null, 2))
    await writeRendition()
    onState?.(state)
    return state
  }

  // The person marks a row to discuss, withdraws a mark, or dismisses an
  // answered one; the agent answers marks through its request.
  async function discuss(op) {
    await stateLoaded
    if (op?.op === 'get') return state
    let list = [...state.discuss]
    if (op?.op === 'mark' && op.mark) {
      list = list.filter((m) => !(m.key === op.mark.key && m.status === 'open'))
      list.push({ ...op.mark, id: `d${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, at: now(), status: 'open' })
    } else if (op?.op === 'remove') {
      list = list.filter((m) => m.id !== op.id)
    } else if (op?.op === 'toggle') {
      // The flag: an open request is turned off; one turned off or answered
      // is requested again.
      list = list.map((m) => (m.id === op.id ? { ...m, status: m.status === 'open' ? 'off' : 'open', at: m.status === 'open' ? m.at : now() } : m))
    }
    return setState({ discuss: list })
  }

  function answered(items) {
    const byId = new Map()
    for (const it of items) {
      if (typeof it === 'string') byId.set(it, null)
      else if (it && typeof it.id === 'string') byId.set(it.id, typeof it.answer === 'string' ? it.answer : null)
    }
    return state.discuss.map((m) => (byId.has(m.id) && m.status === 'open' ? { ...m, status: 'answered', answer: byId.get(m.id), answeredAt: now() } : m))
  }

  async function readDelivery() {
    let watching = false
    try {
      const pid = Number((await readFile(join(dir, `${id}.watcher.pid`), 'utf8')).trim())
      if (Number.isInteger(pid) && pid > 0) {
        try {
          process.kill(pid, 0)
          watching = true
        } catch (e) {
          watching = e.code === 'EPERM'
        }
      }
    } catch {}
    const delivered = (await readFile(join(dir, `${id}.watched`), 'utf8').catch(() => '')).split('\n').filter(Boolean)
    return { watching, delivered }
  }
  let lastDelivery = ''
  async function checkDelivery() {
    const d = await readDelivery()
    const sig = JSON.stringify(d)
    if (sig !== lastDelivery) {
      lastDelivery = sig
      onDelivery?.(d)
    }
  }
  const writeOutcome = (o) => writeFile(p.outcome, JSON.stringify({ ...o, at: now() })).catch(() => {})

  // Answers to asides, written by the extension inside Claude Code (R16);
  // the app is the state file's only writer, so it folds them in.
  async function checkAsides() {
    let answers
    try {
      answers = JSON.parse(await readFile(join(dir, `${id}.asides.json`), 'utf8'))
    } catch {
      return
    }
    await stateLoaded
    let changed = false
    const asides = state.asides.map((a) => {
      const got = answers?.[a.id]
      if (!got || a.answeredAt) return a
      changed = true
      return { ...a, answer: typeof got.answer === 'string' ? got.answer : null, error: typeof got.error === 'string' ? got.error : null, answeredAt: now() }
    })
    if (changed) await setState({ asides })
  }

  async function checkRequest() {
    let text
    try {
      text = await readFile(p.request, 'utf8')
    } catch {
      return
    }
    let req
    try {
      req = JSON.parse(text)
    } catch (err) {
      // A request that is not JSON is reported and removed (R7.4).
      const error = `The request is not valid JSON: ${err.message}`
      await unlink(p.request).catch(() => {})
      await writeOutcome({ requestId: null, ok: false, error })
      return
    }
    // Boards are Koinographa's: a request's board keys are no longer carried
    // out, and a request holding only those is answered with a refusal. The
    // Desk's keys ("discussed", "holding", "notes") are still applied.
    // A key counts only where it asks for something: not "reviewed": false, nor an empty list.
    const refused = BOARD_KEYS.filter((k) => (k === 'reviewed' ? req?.[k] === true : Array.isArray(req?.[k]) ? req[k].length > 0 : req?.[k] != null && req[k] !== false))
    await unlink(p.request).catch(() => {})
    // "holding" confirms a requested hold; it cannot start one.
    const holding = req?.holding === true && state.hold === 'requested'
    const pinned = Array.isArray(req?.notes) ? req.notes.map((n) => ({ on: noteTarget(n?.on), text: n?.text })).filter((n) => n.on && typeof n.text === 'string' && n.text.trim()) : null
    if (Array.isArray(req?.discussed) || holding || pinned) {
      await stateLoaded
      await setState({
        ...(Array.isArray(req.discussed) ? { discuss: answered(req.discussed) } : {}),
        ...(holding ? { hold: 'holding' } : {}),
        ...(pinned ? { notes: [...state.notes, ...pinned.map((n, i) => ({ id: `n${Date.now().toString(36)}${i}`, on: n.on, text: n.text, at: now(), status: 'open' }))] } : {}),
      })
    }
    const discussedN = Array.isArray(req?.discussed) ? req.discussed.length : 0
    const applied = discussedN > 0 || holding || (pinned?.length ?? 0) > 0
    const note = `Boards are now Koinographa's: garnet-scoping no longer carries out ${refused.join(', ')}. Use Koinographa's board tools.`
    // Where a Desk key was applied, the outcome is a success with the refusal among its problems, so that
    // an older session's tool does not report a partly carried out call as refused and send it again.
    await writeOutcome({
      requestId: req?.requestId ?? null,
      ok: !refused.length || applied,
      ...(refused.length && !applied ? { error: note } : {}),
      ...(refused.length && applied ? { problems: [note] } : {}),
      discussed: discussedN,
      pinned: pinned ? pinned.length : 0,
      notesRefused: Array.isArray(req?.notes) ? req.notes.length - (pinned?.length ?? 0) : 0,
      holding,
      holdIgnored: req?.holding === true && !holding,
    })
  }

  let timer = null
  let watcher = null
  mkdir(dir, { recursive: true }).then(() => {
    if (closed) return
    try {
      watcher = watch(dir, (_event, name) => {
        if (!name || !name.startsWith(id)) return
        clearTimeout(timer)
        timer = setTimeout(() => {
          checkDelivery()
          checkAsides()
          checkRequest()
        }, 150)
      })
    } catch {}
    checkRequest()
  })
  // File events can be missed, so a waiting request is also looked for every
  // two seconds.
  const poll = setInterval(() => {
    checkRequest()
    checkDelivery()
    checkAsides()
  }, POLL_MS)

  return {
    paths: p,
    // Receipts (R15): whether a watcher is running for the session, and the
    // signals it has delivered, as the watcher itself records them.
    delivery: () => readDelivery(),
    setState,
    discuss,
    state: async () => (await stateLoaded, state),
    close() {
      closed = true
      clearInterval(poll)
      watcher?.close()
      clearTimeout(timer)
    },
  }
}
