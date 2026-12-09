// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The hooks module of the garnet-scoping plugin (P5), which Claude Code loads.
// It answers the person's asides (R16) and offers one tool, desk_answer, for
// the Desk's signals alone: Discuss, Hold and notes. A tool call is not
// refused as a write outside the session's folder, as the request file can
// be. The board tools (board_read, board_change, board_answer) are not
// registered here: boards are Koinographa's, and its plugin serves them.
// desk_answer writes the same request file the agent can write by hand (R7.4)
// and answers at once with what became of the call.

import type { Register } from 'claude-code'

const WAIT_MS = 4000
const ASIDE_MS = 1500
const asked = new Set() // asides this session has already sent to a copy
// The boards folder, as garnet-scoping keeps it: GARNET_SCOPING_BOARDS, or
// ~/.garnet-scoping/boards.
let base = ''

// What the app made of a request, in words for the agent.
function describe(o: any) {
  if (!o) return 'Sent. garnet-scoping has not answered within four seconds: it may not be running. The request stays on disk and is applied when the app reads it.'
  const parts = []
  if (o.discussed) parts.push(`recorded ${o.discussed} Discuss answer${o.discussed === 1 ? '' : 's'}`)
  if (o.pinned) parts.push(`pinned ${o.pinned} note${o.pinned === 1 ? '' : 's'}`)
  if (o.notesRefused) parts.push(`refused ${o.notesRefused} note${o.notesRefused === 1 ? '' : 's'} (unknown item: use plan:, file: or last-message)`)
  if (o.holding) parts.push('confirmed the hold')
  if (o.holdIgnored) parts.push('ignored "holding": no hold was requested')
  const did = parts.length ? `Done: ${parts.join(', ')}.` : 'Nothing changed.'
  if (o.error) return `Refused: ${o.error}`
  return o.problems?.length ? `${did} Problems: ${o.problems.join('; ')}.` : did
}

async function send($: any, id: string, request: Record<string, unknown>) {
  const requestId = `r${Date.now().toString(36)}`
  await $.fs.write(`${base}/${id}.request.json`, JSON.stringify({ ...request, requestId }))
  for (let waited = 0; waited < WAIT_MS; waited += 200) {
    await $.clock.sleep(200)
    try {
      const o = JSON.parse(String(await $.fs.read(`${base}/${id}.outcome.json`)))
      if (o.requestId === requestId) return describe(o)
    } catch {}
  }
  return describe(null)
}

// The keys of a board request, which this tool does not take.
const BOARD_KEYS = ['add', 'relabel', 'remove', 'removeExchange', 'answers', 'reviewed']
const KOINO = "Boards are Koinographa's: use its board_read, board_change and board_answer; garnet-scoping's desk_answer takes only discussed, holding and notes."

// Answers the person's asides (R16): each one by a single completion over
// this session's own transcript, with no tools, so that the agent itself is
// not interrupted; the answer goes to <session>.asides.json for the app.
async function answerAsides($: any) {
  if (!base) return
  const id = await $.session.id()
  let state: any
  try {
    state = JSON.parse(String(await $.fs.read(`${base}/${id}.state.json`)))
  } catch {
    return
  }
  const waiting = (state.asides ?? []).filter((a: any) => !a.answeredAt && !asked.has(a.id))
  for (const a of waiting) {
    asked.add(a.id)
    const prompt = `An aside from the person, who is watching your work in garnet-scoping. They ask about this item of your work: "${a.text}". Their question: "${a.question}". Answer in at most four plain sentences, from what you have done so far in this session. You cannot act or check anything now; say so if the answer needs checking.`
    let reply: any
    try {
      reply = await $.model.fork({ prompt, effort: 'low' })
    } catch (err) {
      reply = { isAnswered: false, reason: String(err) }
    }
    let answers: any = {}
    try {
      answers = JSON.parse(String(await $.fs.read(`${base}/${id}.asides.json`)))
    } catch {}
    answers[a.id] = reply?.isAnswered ? { answer: String(reply.text) } : { error: `No answer: ${reply?.reason ?? 'unknown'}` }
    await $.fs.write(`${base}/${id}.asides.json`, JSON.stringify(answers))
  }
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    const r = await $.process.run(['/bin/sh', '-c', 'printf %s "${GARNET_SCOPING_BOARDS:-$HOME/.garnet-scoping/boards}"']).catch(() => null)
    base = String(r?.stdout ?? '')
    $.clock.every(ASIDE_MS, () => answerAsides($))
    await $.tool.register({
      name: 'desk_answer',
      description: "Answers the person's signals from the garnet-scoping Desk: discussed (a one-line answer to each Discuss mark by its id), holding (stopped at a requested hold), notes (one-line notes pinned to a plan step, a file or your last message, instead of stopping to ask). It takes no board key: boards are Koinographa's.",
      inputSchema: {
        type: 'object',
        properties: {
          discussed: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, answer: { type: 'string' } } } },
          holding: { type: 'boolean' },
          notes: { type: 'array', description: 'One-line notes to pin to an item instead of stopping to ask: { on: "plan:<step text>" | "file:<path>" | "last-message", text: "Assumed: …" }. Carry on without waiting; the answer comes as a signal.', items: { type: 'object', properties: { on: { type: 'string' }, text: { type: 'string' } } } },
        },
      },
      isDeferred: false,
    })
    return next(e)
  })
  on('tool.call', { tool: 'mcp__garnet-scoping__desk_answer' }, async ($, e: any) => {
    const board = BOARD_KEYS.filter((k) => (k === 'reviewed' ? e[k] === true : Array.isArray(e[k]) ? e[k].length > 0 : e[k] != null && e[k] !== false))
    const onShape = (Array.isArray(e.notes) ? e.notes : []).some((n: any) => String(n?.on ?? '').startsWith('shape:'))
    if (board.length || onShape) return { result: `Refused: ${board.length ? `${board.join(', ')}. ` : 'a note on a shape. '}${KOINO} Nothing was sent.` }
    const { discussed, holding, notes } = e
    return { result: await send($, await $.session.id(), { ...(discussed ? { discussed } : {}), ...(holding ? { holding: true } : {}), ...(notes ? { notes } : {}) }) }
  })
}
