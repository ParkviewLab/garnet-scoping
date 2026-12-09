// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HOOKS = new URL('../setup/garnet-scoping/hooks/', import.meta.url)
const read = (f) => readFileSync(new URL(f, HOOKS), 'utf8')

describe('the board is no longer offered by the plugin', () => {
  it('registers one tool, desk_answer, and none of the board tools', () => {
    const text = read('register.ts')
    expect([...text.matchAll(/name: '([a-z_]+)'/g)].map((m) => m[1])).toEqual(['desk_answer'])
    expect(text).not.toMatch(/name: 'board_/)
  })
  it('has rules that name Koinographa’s tools and carry none of garnet-scoping’s board paragraphs', () => {
    const rules = readFileSync(new URL('../rules.md', HOOKS), 'utf8')
    expect(rules).toContain('Koinographa')
    expect(rules).not.toMatch(/Review\*\*|Questions on the board|Images for the person|"reviewed"|removeExchange/)
  })
  it('does not report a standing Review or an old question from the watcher', () => {
    const script = read('garnet-watch.sh')
    const snippet = script.match(/-e '([\s\S]*?)' "\$state"/)[1]
    const dir = mkdtempSync(join(tmpdir(), 'garnet-watch-'))
    try {
      const state = join(dir, 's.state.json')
      writeFileSync(state, JSON.stringify({ review: true, reviewAt: 'T', questions: [{ id: 'q1', status: 'open' }], discuss: [], hold: 'off', notes: [], away: {} }))
      expect(execFileSync(process.execPath, ['-e', snippet, state], { encoding: 'utf8' }).trim()).toBe('')
      writeFileSync(state, JSON.stringify({ review: true, questions: [], discuss: [{ id: 'd1', panel: 'plan', text: 'x', status: 'open', at: 'T' }], hold: 'off', notes: [], away: {} }))
      const out = execFileSync(process.execPath, ['-e', snippet, state], { encoding: 'utf8' })
      expect(out).toContain('discuss d1')
      expect(out).not.toMatch(/review/i)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the release of a hold', () => {
  function signalsOf(state) {
    const snippet = read('garnet-watch.sh').match(/-e '([\s\S]*?)' "\$state"/)[1]
    const dir = mkdtempSync(join(tmpdir(), 'garnet-watch-'))
    try {
      const file = join(dir, 's.state.json')
      writeFileSync(file, JSON.stringify({ discuss: [], notes: [], away: {}, ...state }))
      return execFileSync(process.execPath, ['-e', snippet, file], { encoding: 'utf8' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  it('is a signal of its own, keyed by the time of release, so that the watcher wakes the session', () => {
    const out = signalsOf({ hold: 'off', releasedAt: '2026-12-08T10:00:00Z' })
    expect(out).toMatch(/^release 2026-12-08T10:00:00Z\tThe hold is released/m)
  })
  it('is not reported while a hold stands, or when none was ever released', () => {
    expect(signalsOf({ hold: 'requested', holdAt: 'T', releasedAt: '2026-12-08T10:00:00Z' })).not.toContain('release')
    expect(signalsOf({ hold: 'holding', holdAt: 'T' })).not.toContain('release')
    expect(signalsOf({ hold: 'off' }).trim()).toBe('')
  })
})

describe('what the agent is told to do', () => {
  it('names desk_answer, and offers the request file only as the fallback, in the rules, the channel and the start notice', () => {
    const rules = readFileSync(new URL('../rules.md', HOOKS), 'utf8')
    expect(rules).toContain('desk_answer')
    expect(rules).toMatch(/only where it is not offered/)
    expect(rules).toMatch(/release/i)
    const channel = readFileSync(new URL('../../../channel/garnet-channel.mjs', HOOKS), 'utf8')
    expect(channel).toContain('desk_answer')
    expect(channel).not.toMatch(/sending requests to/)
  })
})

describe('desk_answer', () => {
  async function setup(outcome) {
    const { register } = await import('../setup/garnet-scoping/hooks/register.ts')
    const handlers = {}
    const tools = []
    const written = []
    const $ = {
      process: { run: async () => ({ stdout: '/boards' }) },
      clock: { every() {}, sleep: async () => {} },
      session: { id: async () => 'sess' },
      tool: { register: async (t) => tools.push(t) },
      fs: {
        write: async (path, text) => written.push([path, JSON.parse(text)]),
        read: async () => JSON.stringify({ requestId: written.at(-1)?.[1].requestId, ...outcome }),
      },
    }
    register((name, a, b) => {
      if (name === 'tool.call') handlers[a.tool] = b
      else if (name === 'session.start') handlers.start = a
    })
    await handlers.start($, {}, async () => {})
    return { call: async (e) => (await handlers['mcp__garnet-scoping__desk_answer']($, e)).result, tools, written }
  }
  it('is registered with the Desk’s keys only', async () => {
    const { tools } = await setup({})
    expect(tools.map((t) => t.name)).toEqual(['desk_answer'])
    expect(Object.keys(tools[0].inputSchema.properties)).toEqual(['discussed', 'holding', 'notes'])
  })
  it('writes discussed, holding and notes to the request file and reports the outcome', async () => {
    const { call, written } = await setup({ ok: true, discussed: 1, pinned: 1, holding: true })
    const r = await call({ discussed: [{ id: 'd1', answer: 'ok' }], holding: true, notes: [{ on: 'plan:A', text: 'Assumed: x' }] })
    expect(written[0][0]).toBe('/boards/sess.request.json')
    expect(Object.keys(written[0][1]).sort()).toEqual(['discussed', 'holding', 'notes', 'requestId'])
    expect(r).toBe('Done: recorded 1 Discuss answer, pinned 1 note, confirmed the hold.')
  })
  it('refuses each board key and a note on a shape, naming Koinographa, and sends nothing', async () => {
    const { call, written } = await setup({})
    for (const e of [{ answers: [{ id: 'q', text: 'x' }] }, { reviewed: true }, { removeExchange: ['x1'] }, { add: [{ kind: 'rectangle' }] }, { relabel: [{ id: 'a', text: 'b' }] }, { remove: ['a'] }, { notes: [{ on: 'shape:a', text: 'x' }] }]) {
      const r = await call({ discussed: [{ id: 'd1', answer: 'ok' }], ...e })
      expect(r).toMatch(/^Refused: .*Koinographa/)
      expect(r).toContain('Nothing was sent')
    }
    expect(written).toEqual([])
  })
  it('does not count a key that asks for nothing', async () => {
    const { call, written } = await setup({ ok: true, discussed: 1 })
    await call({ discussed: [{ id: 'd1', answer: 'ok' }], reviewed: false, add: [] })
    expect(written).toHaveLength(1)
  })
})
