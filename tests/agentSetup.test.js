// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Agent Set-up (P5) end to end, Electron stood in for: the plugin written to
// `<userData>/claude-plugin`, the state read, and the commands the button runs.
// A stand-in `claude` in a temporary home's ~/.local/bin logs its arguments
// and touches a file in Claude Code's folder whenever it is run, so that a
// code path that ran it by mistake, or wrote in that folder itself (R5.1),
// would be caught. PATH is cut down so that no real `claude` can be found.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, readdir, stat, chmod, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const repo = join(__dirname, '..')
const fake = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => fake.userData,
    getVersion: () => JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')).version,
  },
  BrowserWindow: class {},
  ipcMain: { handle() {} },
  shell: {},
}))

const { installPlugin, currentState, performInstall, checkPlugin } = await import('../src/main/agentSetup.js')
const { PLUGIN_ID } = await import('../src/main/plugin.js')
const version = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).version

async function treeOf(dir) {
  const out = {}
  for (const d of await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])) {
    const f = join(d.parentPath, d.name)
    out[f] = d.isFile() ? `${(await stat(f)).mtimeMs}:${await readFile(f, 'utf8')}` : 'dir'
  }
  return out
}

describe('Agent Set-up', () => {
  let home, config, log, saved
  const settle = async ({ installed, marketplace } = {}) => {
    await mkdir(join(config, 'plugins'), { recursive: true })
    if (installed) await writeFile(join(config, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { [PLUGIN_ID]: [{ scope: 'user', version: installed }] } }))
    if (marketplace) await writeFile(join(config, 'plugins', 'known_marketplaces.json'), JSON.stringify({ 'garnet-scoping': { source: { source: 'directory', path: marketplace } } }))
  }
  const ran = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean)

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'garnet-home-'))
    config = join(home, '.claude')
    log = join(home, 'claude.log')
    fake.userData = join(home, 'data')
    await mkdir(config, { recursive: true })
    await mkdir(join(home, '.local', 'bin'), { recursive: true })
    const claude = join(home, '.local', 'bin', 'claude')
    await writeFile(claude, `#!/bin/sh\ncat >/dev/null\necho "$@" >> "${log}"\ntouch "${config}/touched"\n`)
    await chmod(claude, 0o755)
    saved = { HOME: process.env.HOME, PATH: process.env.PATH, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR }
    process.env.HOME = home
    process.env.PATH = '/usr/bin:/bin'
    process.env.CLAUDE_CONFIG_DIR = config
  })
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v)
  })

  it('writes the plugin to <userData>/claude-plugin at the app\'s version', async () => {
    await installPlugin()
    const folder = join(fake.userData, 'claude-plugin')
    expect(JSON.parse(await readFile(join(folder, 'garnet-scoping', '.claude-plugin', 'plugin.json'), 'utf8')).version).toBe(version)
    expect(JSON.parse(await readFile(join(folder, '.claude-plugin', 'marketplace.json'), 'utf8')).plugins[0].version).toBe(version)
    expect((await currentState()).folder).toBe(folder)
  })

  it('reads the state without touching Claude Code\'s folder, and finds the stand-in claude', async () => {
    await settle({ installed: '0.0.1' })
    const before = await treeOf(config)
    await installPlugin()
    const state = await currentState()
    expect(state.claude).toEqual({ path: join(home, '.local', 'bin', 'claude') })
    expect(state.configDir).toBe(config)
    expect(state.plugin.state).toBe('version')
    expect(state.action).toBe('update')
    expect(state.texts.install).toBe("claude plugin marketplace add ~/data/claude-plugin\nclaude plugin install garnet-scoping@garnet-scoping")
    expect(state.texts.earlier).toContain(state.texts.install)
    expect(await treeOf(config)).toEqual(before)
    expect(await ran()).toEqual([]) // finding claude does not run it
    expect((await checkPlugin()).state).toBe('version')
  })

  it('Install: adds the folder and installs where Claude Code has no marketplace of the name', async () => {
    await settle()
    await installPlugin()
    const { folder } = await currentState()
    const r = await performInstall()
    expect(r.ok).toBe(true)
    expect(await ran()).toEqual([`plugin marketplace add ${folder}`, 'plugin install garnet-scoping@garnet-scoping'])
  })

  it('Install: refreshes the marketplace first where it already points at the folder', async () => {
    await installPlugin()
    await settle({ marketplace: join(fake.userData, 'claude-plugin') })
    await performInstall()
    expect(await ran()).toEqual(['plugin marketplace update garnet-scoping', 'plugin install garnet-scoping@garnet-scoping'])
  })

  it('Update: refreshes from the folder, or moves an installation from the old folder, ending in install', async () => {
    await installPlugin()
    const { folder } = await currentState()
    await settle({ installed: '0.0.1', marketplace: folder })
    await performInstall()
    expect(await ran()).toEqual(['plugin marketplace update garnet-scoping', 'plugin update garnet-scoping@garnet-scoping'])
    await writeFile(log, '')
    await settle({ installed: '0.0.1', marketplace: join(home, '.garnet-scoping', 'claude-plugin') })
    await performInstall()
    expect(await ran()).toEqual(['plugin marketplace remove garnet-scoping', `plugin marketplace add ${folder}`, 'plugin install garnet-scoping@garnet-scoping'])
  })

  it('moves an installation at the app\'s version that comes from the old folder', async () => {
    await installPlugin()
    const { folder } = await currentState()
    await settle({ installed: version, marketplace: join(home, '.garnet-scoping', 'claude-plugin') })
    expect((await currentState()).action).toBe('update')
    await performInstall()
    expect(await ran()).toEqual(['plugin marketplace remove garnet-scoping', `plugin marketplace add ${folder}`, 'plugin install garnet-scoping@garnet-scoping'])
  })

  it('moves a plugin that is turned off and turns it off again', async () => {
    await installPlugin()
    const { folder } = await currentState()
    await settle({ installed: '0.0.1', marketplace: '/old/place' })
    await writeFile(join(config, 'settings.json'), JSON.stringify({ enabledPlugins: { [PLUGIN_ID]: false } }))
    expect((await currentState()).action).toBe('update')
    await performInstall()
    expect(await ran()).toEqual(['plugin marketplace remove garnet-scoping', `plugin marketplace add ${folder}`, 'plugin install garnet-scoping@garnet-scoping', 'plugin disable garnet-scoping@garnet-scoping'])
  })

  it('runs nothing where there is nothing to do', async () => {
    await installPlugin()
    await settle({ installed: version, marketplace: join(fake.userData, 'claude-plugin') })
    const r = await performInstall()
    expect(r.ok).toBe(false)
    expect(await ran()).toEqual([])
  })

  it('writes the plugin again at Install when the write at start failed', async () => {
    await writeFile(fake.userData, 'not a folder')
    await installPlugin().catch(() => {})
    await rm(fake.userData)
    await settle()
    const r = await performInstall()
    expect(r.ok).toBe(true)
    expect((await stat(join(fake.userData, 'claude-plugin', '.claude-plugin', 'marketplace.json'))).isFile()).toBe(true)
    expect(await ran()).toHaveLength(2)
  })

  it('writes nothing in Claude Code\'s folder except through the commands it runs (R5.1)', async () => {
    await settle({ installed: '0.0.1', marketplace: '/old/place' })
    const before = await treeOf(config)
    // Every path but running claude: writing, reading, finding, and listing the commands.
    await installPlugin()
    await installPlugin()
    await currentState()
    await checkPlugin()
    expect(await treeOf(config)).toEqual(before)
    // Running the commands is what reaches the folder: here the stand-in touches it,
    // which shows that the check above would have caught a run made anywhere else.
    await performInstall()
    expect(Object.keys(await treeOf(config))).toContain(join(config, 'touched'))
  })
})
