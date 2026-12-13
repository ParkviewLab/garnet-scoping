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

const { installPlugin, currentState, performInstall, checkPlugin, agentSetupSwitch } = await import('../src/main/agentSetup.js')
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

describe('the --agent-setup switch (P5)', () => {
  let home, config, log, claude, folder, saved
  const settle = async ({ installed, marketplace, off } = {}) => {
    await mkdir(join(config, 'plugins'), { recursive: true })
    if (installed) await writeFile(join(config, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { [PLUGIN_ID]: [{ scope: 'user', version: installed }] } }))
    if (marketplace) await writeFile(join(config, 'plugins', 'known_marketplaces.json'), JSON.stringify({ 'garnet-scoping': { source: { source: 'directory', path: marketplace } } }))
    if (off) await writeFile(join(config, 'settings.json'), JSON.stringify({ enabledPlugins: { [PLUGIN_ID]: false } }))
  }
  const ran = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean)
  // A stand-in claude that records what Claude Code would after `install`
  // and `update`: the plugin at the app's version, from the folder.
  const working = () =>
    writeFile(
      claude,
      `#!/bin/sh\necho "$@" >> "${log}"\n[ "$3" = add ] && { [ -f "$4/.claude-plugin/marketplace.json" ] || exit 3; }\ncase "$2" in install|update) mkdir -p "${config}/plugins"; printf '%s' '{"plugins":{"${PLUGIN_ID}":[{"scope":"user","version":"${version}"}]}}' > "${config}/plugins/installed_plugins.json"; printf '%s' '{"garnet-scoping":{"source":{"source":"directory","path":"${folder}"}}}' > "${config}/plugins/known_marketplaces.json";; esac\n`,
    )
  // findClaude also looks in /opt/homebrew/bin and /usr/local/bin whatever
  // PATH says, so the switch is given a finder that sees only the temporary home.
  const find = async () => ((await stat(claude).catch(() => null)) ? claude : null)
  const result = async () => {
    const { line, code } = await agentSetupSwitch({ find })
    expect(line).not.toContain('\n')
    return { ...JSON.parse(line), code }
  }

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'garnet-switch-'))
    config = join(home, '.claude')
    log = join(home, 'claude.log')
    fake.userData = join(home, 'data')
    folder = join(fake.userData, 'claude-plugin')
    await mkdir(config, { recursive: true })
    await mkdir(join(home, '.local', 'bin'), { recursive: true })
    claude = join(home, '.local', 'bin', 'claude')
    await writeFile(claude, `#!/bin/sh\necho "$@" >> "${log}"\n`)
    await chmod(claude, 0o755)
    saved = { HOME: process.env.HOME, PATH: process.env.PATH, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR }
    process.env.HOME = home
    process.env.PATH = '/usr/bin:/bin'
    process.env.CLAUDE_CONFIG_DIR = config
  })
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v)
  })

  it('installs a missing plugin, writing its folder first, and exits 0', async () => {
    await working()
    const r = await result()
    expect(r).toEqual({
      app: 'garnet-scoping',
      appVersion: version,
      pluginBefore: null,
      pluginAfter: version,
      state: 'missing',
      disabled: false,
      marketplace: 'absent',
      action: 'install',
      commands: [
        { args: `plugin marketplace add ${folder}`, ok: true },
        { args: 'plugin install garnet-scoping@garnet-scoping', ok: true },
      ],
      ok: true,
      code: 0,
    })
    expect((await stat(join(folder, '.claude-plugin', 'marketplace.json'))).isFile()).toBe(true)
  })

  it('updates an older plugin from the folder', async () => {
    await working()
    await settle({ installed: '0.0.1', marketplace: folder })
    const r = await result()
    expect(r).toMatchObject({ pluginBefore: '0.0.1', pluginAfter: version, state: 'version', marketplace: 'same', action: 'update', ok: true, code: 0 })
    expect(await ran()).toEqual(['plugin marketplace update garnet-scoping', 'plugin update garnet-scoping@garnet-scoping'])
  })

  it('moves a plugin that is turned off and keeps it off', async () => {
    await working()
    await settle({ installed: '0.0.1', marketplace: '/old/place', off: true })
    const r = await result()
    expect(r).toMatchObject({ state: 'version', disabled: true, marketplace: 'elsewhere', action: 'update', ok: true, code: 0 })
    expect(r.commands.map((c) => c.args)).toEqual(['plugin marketplace remove garnet-scoping', `plugin marketplace add ${folder}`, 'plugin install garnet-scoping@garnet-scoping', 'plugin disable garnet-scoping@garnet-scoping'])
  })

  it('runs nothing and exits 0 where the plugin is current, even without claude, and with earlier pieces left', async () => {
    await rm(claude)
    await settle({ installed: version, marketplace: folder })
    await mkdir(join(config, 'mods', 'garnet-board'), { recursive: true })
    const r = await result()
    expect(r).toMatchObject({ pluginBefore: version, pluginAfter: version, state: 'ok', marketplace: 'same', action: null, commands: [], ok: true, code: 0 })
    expect(r.error).toBeUndefined()
  })

  it('leaves a newer plugin from anywhere, and exits 0', async () => {
    await settle({ installed: '999.0.0', marketplace: '/old/place' })
    const r = await result()
    expect(r).toMatchObject({ state: 'newer', marketplace: 'elsewhere', action: null, commands: [], ok: true, code: 0 })
    expect(await ran()).toEqual([])
  })

  it('exits 1 where the plugin\'s folder cannot be written, running nothing', async () => {
    await working()
    await writeFile(fake.userData, 'not a folder')
    const r = await result()
    expect(r).toMatchObject({ commands: [], ok: false, code: 1 })
    expect(r.error).toMatch(/could not be written/)
    expect(await ran()).toEqual([])
  })

  it('reinstalls a plugin at the app\'s version whose marketplace Claude Code no longer lists', async () => {
    await working()
    await settle({ installed: version })
    const r = await result()
    expect(r).toMatchObject({ state: 'ok', marketplace: 'absent', action: 'update', ok: true, code: 0 })
    expect(await ran()).toEqual([`plugin marketplace add ${folder}`, 'plugin update garnet-scoping@garnet-scoping'])
  })

  it('exits 1 with an error where claude is not found', async () => {
    await rm(claude)
    const r = await result()
    expect(r).toMatchObject({ state: 'missing', action: 'install', commands: [], ok: false, error: "Claude Code's claude command was not found", code: 1 })
  })

  it('exits 1 at the first command that fails, giving its error', async () => {
    await writeFile(claude, `#!/bin/sh\necho "$@" >> "${log}"\necho "Marketplace not reachable" >&2\nexit 1\n`)
    const r = await result()
    expect(r.commands).toEqual([{ args: `plugin marketplace add ${folder}`, ok: false, error: 'Marketplace not reachable' }])
    expect(r).toMatchObject({ ok: false, code: 1 })
    expect(r.error).toContain('Marketplace not reachable')
    expect(await ran()).toHaveLength(1)
  })

  it('exits 1 where the commands succeed but the plugin is still not current', async () => {
    const r = await result() // the stand-in records nothing
    expect(r.commands.every((c) => c.ok)).toBe(true)
    expect(r).toMatchObject({ pluginAfter: null, ok: false, code: 1 })
    expect(r.error).toMatch(/not current/)
  })
})
