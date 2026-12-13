// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { agentSetupPage } from '../src/main/agentSetupPage.js'

describe('the Agent Set-up page', () => {
  const html = agentSetupPage()
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1]
  it('allows no network and no outside script', () => {
    expect(html).toContain("default-src 'none'")
  })
  it('puts data on the page by textContent only, never as markup', () => {
    expect(script).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/)
  })
  it('has every element its script fills, and a Copy button for each block', () => {
    const ids = [...script.matchAll(/\$\('(\w+)'\)/g)].map((m) => m[1])
    for (const id of ['install', 'update', 'move', 'earlier', 'mcp', 'command']) {
      ids.push(id)
      expect(html).toContain(`data-copy="${id}"`)
    }
    for (const id of new Set(ids)) expect(html).toContain(`id="${id}"`)
  })
  it('has a script that parses, with a line for every state of the plugin', () => {
    expect(() => new Function(script)).not.toThrow()
    for (const s of ['missing', 'version', 'newer', 'ok']) expect(script).toContain(`${s}:`)
    expect(script).toContain('s.plugin.disabled ? OFF')
  })
})
