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
  it('registers no tool in the hooks module', () => {
    const text = read('register.ts')
    expect(text).not.toMatch(/tool\.register|tool\.call|name: .board_/)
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
