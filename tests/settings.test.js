// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clean, loadSettings, saveSettings, DEFAULTS } from '../src/main/settings.js'

describe('the settings', () => {
  it('drops unknown keys, among them the board side kept by earlier versions', () => {
    expect(clean({ boardSide: 'top', other: 1 })).toEqual(DEFAULTS)
  })
  it('falls back to the default for a damaged file or none, and does not write a stored board side again', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'garnet-settings-'))
    expect(loadSettings(join(dir, 'none.json'))).toEqual(DEFAULTS)
    await writeFile(join(dir, 'bad.json'), '{ not json')
    expect(loadSettings(join(dir, 'bad.json'))).toEqual(DEFAULTS)
    await saveSettings(join(dir, 'sub', 's.json'), { boardSide: 'bottom' })
    expect(loadSettings(join(dir, 'sub', 's.json'))).toEqual(DEFAULTS)
    expect(JSON.parse(await readFile(join(dir, 'sub', 's.json'), 'utf8'))).toEqual(DEFAULTS)
    await rm(dir, { recursive: true, force: true })
  })
  it('keeps every speech feature off until turned on, and a valid voice only (R22.2, R22.4)', () => {
    expect(DEFAULTS.speech).toEqual({ waiting: false, finished: false, readAloud: false, voice: null })
    expect(clean({ speech: { waiting: true, finished: 'yes', voice: 'bf_emma' } }).speech).toEqual({ waiting: true, finished: false, readAloud: false, voice: 'bf_emma' })
    expect(clean({ speech: { voice: '../x' } }).speech.voice).toBeNull()
  })
})
