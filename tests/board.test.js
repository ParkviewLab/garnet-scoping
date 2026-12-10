// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rendition, openBoard, cleanState, NO_STATE } from '../src/main/board.js'

// Waits until cond() holds, or fails after ms.
async function until(cond, ms = 5000) {
  const end = Date.now() + ms
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 25))
  }
}
describe('the rendition', () => {
  it('states the Desk’s signals and nothing of a board', () => {
    const state = { ...NO_STATE, hold: 'requested' }
    const text = rendition({ title: 'Demo', requestPath: '/boards/s.request.json', state })
    expect(text).toContain('# Board: Demo')
    expect(text).toContain('/boards/s.request.json')
    expect(text).toMatch(/^Hold: requested/m)
    expect(text).toContain('## Asides')
    expect(text).toContain('## Notes')
    expect(text).not.toContain('The board itself is not described here')
    for (const gone of ['## Shapes', '## Connections', '## Free text', '## Images', '## Questions', '## Other']) expect(text).not.toContain(gone)
  })
})

describe('notes from the agent (R14)', () => {
  it('reads where a note is pinned', async () => {
    const { noteTarget } = await import('../src/main/board.js')
    expect(noteTarget('plan:Write tests')).toEqual({ panel: 'plan', key: 'plan:Write tests' })
    expect(noteTarget('file:/tmp/a.png')).toEqual({ panel: 'foryou', key: 'file:/tmp/a.png' })
    expect(noteTarget('shape:abc')).toBeNull() // boards are Koinographa's
    expect(noteTarget('last-message')).toEqual({ panel: 'lastword', key: 'lastword' })
    expect(noteTarget('somewhere')).toBeNull()
  })
  it('keeps a pinned note and the person’s answer', () => {
    const s = cleanState({ notes: [{ id: 'n1', on: { panel: 'plan', key: 'plan:A' }, text: 'Assumed:  by date', status: 'corrected', reply: 'by name', answeredAt: 'T' }, { id: 'n2', on: { panel: 'nowhere' } }] })
    expect(s.notes).toEqual([{ id: 'n1', on: { panel: 'plan', key: 'plan:A' }, text: 'Assumed: by date', at: null, status: 'corrected', reply: 'by name', answeredAt: 'T' }])
  })
})

describe('the Desk state on disk', () => {
  let dir
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'garnet-board-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('no longer carries out a request that changes or answers a board, and says why', async () => {
    const b = openBoard('s2', { dir })
    await b.setState({ hold: 'requested' })
    await new Promise((r) => setTimeout(r, 50))
    await writeFile(b.paths.request, JSON.stringify({ requestId: 'q1', add: [{ id: 'z', kind: 'rectangle', text: 'Z' }], reviewed: true, answers: [{ id: 'q', text: 'x' }] }))
    await until(async () => (await readFile(b.paths.outcome, 'utf8').catch(() => '')).includes('q1'))
    const o = JSON.parse(await readFile(b.paths.outcome, 'utf8'))
    expect(o).toMatchObject({ requestId: 'q1', ok: false })
    expect(o.error).toMatch(/Koinographa.*add, reviewed, answers|Koinographa.*add.*reviewed/)
    // The request is removed, nothing is applied, and the standing Hold is untouched (read from disk).
    await expect(readFile(b.paths.request)).rejects.toThrow()
    expect(JSON.parse(await readFile(b.paths.state, 'utf8')).hold).toBe('requested')
    b.close()
  })

  it('still applies the Desk’s keys of a request, beside refused board keys', async () => {
    const states = []
    const b = openBoard('s5', { dir, onState: (st) => states.push(st) })
    await b.discuss({ op: 'mark', mark: { panel: 'plan', key: 'plan:0', text: 'One', note: null } })
    const [m] = (await b.state()).discuss
    await writeFile(b.paths.request, JSON.stringify({ requestId: 'q2', discussed: [{ id: m.id, answer: 'ok' }], notes: [{ on: 'shape:a', text: 'no' }, { on: 'plan:0', text: 'Assumed: x' }], remove: ['a'] }))
    await until(async () => (await readFile(b.paths.outcome, 'utf8').catch(() => '')).includes('q2'))
    const o = JSON.parse(await readFile(b.paths.outcome, 'utf8'))
    expect(o).toMatchObject({ ok: true, discussed: 1, pinned: 1, notesRefused: 1 })
    expect(o.error).toBeUndefined()
    expect(o.problems[0]).toMatch(/Koinographa.*remove/)
    const st = await b.state()
    expect(st.discuss[0].status).toBe('answered')
    expect(st.notes.map((n) => n.on.panel)).toEqual(['plan'])
    b.close()
  })

  it('asks for nothing with "reviewed": false or an empty list, and confirms a hold beside board keys', async () => {
    const b = openBoard('s11', { dir })
    await b.setState({ hold: 'requested' })
    await writeFile(b.paths.request, JSON.stringify({ requestId: 'q3', reviewed: false, add: [], holding: true, answers: [{ id: 'q', text: 'x' }] }))
    await until(async () => (await readFile(b.paths.outcome, 'utf8').catch(() => '')).includes('q3'))
    const o = JSON.parse(await readFile(b.paths.outcome, 'utf8'))
    expect(o).toMatchObject({ ok: true, holding: true })
    expect(o.problems).toHaveLength(1)
    expect(o.problems[0]).toContain('answers')
    expect(o.problems[0]).not.toMatch(/reviewed|add/)
    expect((await b.state()).hold).toBe('holding')
    await writeFile(b.paths.request, JSON.stringify({ requestId: 'q4', reviewed: false, add: [], discussed: [] }))
    await until(async () => (await readFile(b.paths.outcome, 'utf8').catch(() => '')).includes('q4'))
    const n = JSON.parse(await readFile(b.paths.outcome, 'utf8'))
    expect(n.ok).toBe(true)
    expect(n.error).toBeUndefined()
    expect(n.problems).toBeUndefined()
    b.close()
  })

  it('reports a request that is not valid JSON', async () => {
    const b = openBoard('s3', { dir })
    await writeFile(b.paths.request, '{ not json')
    await until(async () => (await readFile(b.paths.outcome, 'utf8').catch(() => '')).includes('not valid JSON'))
    // It is removed, and its outcome says why (R7.4).
    await expect(readFile(b.paths.request)).rejects.toThrow()
    expect(JSON.parse(await readFile(b.paths.outcome, 'utf8')).error).toMatch(/not valid JSON/)
    b.close()
  })

  it('keeps the person’s signals on disk and states them at the head of the rendition', async () => {
    const states = []
    const b = openBoard('s4', { dir, onState: (st) => states.push(st) })
    await b.setState({ hold: 'requested' })
    const text = await readFile(b.paths.rendition, 'utf8')
    expect(text).toMatch(/^Hold: requested at /m)
    // Answers are made with desk_answer, not by writing the request file by hand.
    expect(text).toContain('desk_answer')
    expect(text).toMatch(/Only where desk_answer is not offered, write the same keys as JSON to .*\.request\.json/)
    expect(text).not.toMatch(/write a request to/)
    // The rendition no longer carries Editing, Review or Questions lines, nor how to change a board.
    expect(text).not.toMatch(/^(Editing|Review|Questions):/m)
    expect(text).not.toMatch(/"relabel"|"removeExchange"|"reviewed"|"answers"/)
    expect(states.at(-1).hold).toBe('requested')
    b.close()
    // A reopened session keeps its state.
    const again = openBoard('s4', { dir })
    expect((await again.state()).hold).toBe('requested')
    again.close()
  })

  it('cleans a state read from disk', () => {
    expect(cleanState({ editing: 'yes', review: true, reviewAt: 5, questions: [{ id: 'q' }], x: 1 })).toEqual({ discuss: [], hold: 'off', holdAt: null, releasedAt: null, notes: [], asides: [], away: { on: false, until: null, at: null, backAt: null } })
    expect(cleanState(null)).toEqual({ discuss: [], hold: 'off', holdAt: null, releasedAt: null, notes: [], asides: [], away: { on: false, until: null, at: null, backAt: null } })
    const marks = cleanState({ discuss: [{ id: 'd1', panel: 'plan', key: 'plan:0', text: 'One', status: 'open', answer: 'x' }, { id: 'd2', panel: 'elsewhere', key: 'k' }, null] }).discuss
    expect(marks).toEqual([{ id: 'd1', panel: 'plan', key: 'plan:0', text: 'One', note: null, at: null, status: 'open', answer: null, answeredAt: null }])
  })

  it('keeps marks to discuss, and the agent answers them by request', async () => {
    const states = []
    const b = openBoard('s7', { dir, onState: (st) => states.push(st) })
    await b.discuss({ op: 'mark', mark: { panel: 'now', key: 'action:t1', text: 'Run the tests', note: 'why did this fail?' } })
    await b.discuss({ op: 'mark', mark: { panel: 'plan', key: 'plan:1', text: 'Two', note: null } })
    // Marking the same row again replaces its open mark.
    await b.discuss({ op: 'mark', mark: { panel: 'plan', key: 'plan:1', text: 'Two', note: 'skip it?' } })
    let st = await b.state()
    expect(st.discuss.map((m) => [m.key, m.note, m.status])).toEqual([['action:t1', 'why did this fail?', 'open'], ['plan:1', 'skip it?', 'open']])
    expect(await readFile(b.paths.rendition, 'utf8')).toMatch(/^Discuss: 2 open/m)
    const [first, second] = st.discuss
    await writeFile(b.paths.request, JSON.stringify({ discussed: [{ id: first.id, answer: 'A flaky watcher; fixed.' }] }))
    await until(() => states.at(-1)?.discuss.some((m) => m.status === 'answered'))
    st = await b.state()
    expect(st.discuss.find((m) => m.id === first.id)).toMatchObject({ status: 'answered', answer: 'A flaky watcher; fixed.' })
    expect(await readFile(b.paths.rendition, 'utf8')).toMatch(/^Discuss: 1 open/m)
    // The flag toggles: off, then requested again; an answered one is requested again.
    await b.discuss({ op: 'toggle', id: second.id })
    expect((await b.state()).discuss.find((m) => m.id === second.id).status).toBe('off')
    expect(await readFile(b.paths.rendition, 'utf8')).toMatch(/^Discuss: nothing open$/m)
    await b.discuss({ op: 'toggle', id: second.id })
    expect((await b.state()).discuss.find((m) => m.id === second.id).status).toBe('open')
    await b.discuss({ op: 'toggle', id: first.id })
    expect((await b.state()).discuss.find((m) => m.id === first.id).status).toBe('open')
    await b.discuss({ op: 'remove', id: second.id })
    expect((await b.state()).discuss.map((m) => m.id)).toEqual([first.id])
    b.close()
  })

  it('holds: the person asks, the agent confirms, the person releases', async () => {
    const states = []
    const b = openBoard('s8', { dir, onState: (st) => states.push(st) })
    // "holding" cannot start a hold.
    await writeFile(b.paths.request, JSON.stringify({ holding: true }))
    await new Promise((r) => setTimeout(r, 300))
    expect((await b.state()).hold).toBe('off')
    await b.setState({ hold: 'requested' })
    let text = await readFile(b.paths.rendition, 'utf8')
    expect(text).toMatch(/^Hold: requested at .*finish the step you are in/m)
    await writeFile(b.paths.request, JSON.stringify({ holding: true }))
    await until(() => states.at(-1)?.hold === 'holding')
    expect(await readFile(b.paths.rendition, 'utf8')).toMatch(/^Hold: holding/m)
    await b.setState({ hold: 'off' })
    const st = await b.state()
    expect([st.hold, st.holdAt]).toEqual(['off', null])
    // The release is recorded and stated, so that a session learns the hold has ended.
    expect(st.releasedAt).toMatch(/^\d{4}-.*Z$/)
    expect(await readFile(b.paths.rendition, 'utf8')).toMatch(/^Hold: no \(released at .*the hold has ended/m)
    // A new hold clears the release; a hold never held has none.
    await b.setState({ hold: 'requested' })
    expect((await b.state()).releasedAt).toBe(null)
    expect(await readFile(b.paths.rendition, 'utf8')).toMatch(/^Hold: requested/m)
    b.close()
  })
})
