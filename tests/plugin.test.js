// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { writeMarketplace, pluginStatus, marketplaceStatus, claudeConfigDir, findClaude, commandPlan, commandTexts, actionFor, runCommands, isCurrent, PLUGIN_ID } from '../src/main/plugin.js'
import { stat } from 'node:fs/promises'

const shipped = join(__dirname, '..', 'setup', 'garnet-scoping')
const tmp = () => mkdtemp(join(tmpdir(), 'garnet-plugin-'))

describe('writeMarketplace', () => {
  it('writes the plugin at the app version and a marketplace naming it', async () => {
    const to = await tmp()
    await writeMarketplace(shipped, '9.8.7', to)
    expect(JSON.parse(await readFile(join(to, 'garnet-scoping', '.claude-plugin', 'plugin.json'), 'utf8')).version).toBe('9.8.7')
    const m = JSON.parse(await readFile(join(to, '.claude-plugin', 'marketplace.json'), 'utf8'))
    expect(m).toMatchObject({ name: 'garnet-scoping', plugins: [{ name: 'garnet-scoping', source: './garnet-scoping' }] })
    expect(await readFile(join(to, 'garnet-scoping', 'rules.md'), 'utf8')).toBe(await readFile(join(shipped, 'rules.md'), 'utf8'))
  })
  it('removes a file no longer shipped and leaves no temporary files', async () => {
    const to = await tmp()
    await mkdir(join(to, 'garnet-scoping', 'hooks'), { recursive: true })
    await writeFile(join(to, 'garnet-scoping', 'hooks', 'old.sh'), 'x')
    await writeMarketplace(shipped, '1.0.0', to)
    const left = await readdir(join(to, 'garnet-scoping', 'hooks'))
    expect(left).not.toContain('old.sh')
    expect(left.some((f) => f.includes('.tmp-'))).toBe(false)
  })
  it('leaves another process\'s file in the making alone', async () => {
    const to = await tmp()
    await mkdir(join(to, 'garnet-scoping', 'hooks'), { recursive: true })
    await writeFile(join(to, 'garnet-scoping', 'hooks', 'garnet-rewake.sh.tmp-99999'), 'x')
    await writeMarketplace(shipped, '1.0.0', to)
    expect(await readdir(join(to, 'garnet-scoping', 'hooks'))).toContain('garnet-rewake.sh.tmp-99999')
  })
  it('removes a temporary file left over from a write that stopped', async () => {
    const to = await tmp()
    const left = join(to, 'garnet-scoping', 'hooks', 'garnet-rewake.sh.tmp-99998')
    await mkdir(dirname(left), { recursive: true })
    await writeFile(left, 'x')
    const { utimes } = await import('node:fs/promises')
    await utimes(left, new Date(Date.now() - 120000), new Date(Date.now() - 120000))
    await writeMarketplace(shipped, '1.0.0', to)
    expect(await readdir(dirname(left))).not.toContain('garnet-rewake.sh.tmp-99998')
  })
  it('keeps each shipped file\'s mode, so that the hook scripts stay executable', async () => {
    const to = await tmp()
    await writeMarketplace(shipped, '1.0.0', to)
    const script = join(to, 'garnet-scoping', 'hooks', 'garnet-rewake.sh')
    expect((await stat(script)).mode & 0o777).toBe((await stat(join(shipped, 'hooks', 'garnet-rewake.sh'))).mode & 0o777)
    const { chmod } = await import('node:fs/promises')
    await chmod(script, 0o600)
    await writeMarketplace(shipped, '1.0.0', to)
    expect((await stat(script)).mode & 0o111).not.toBe(0)
  })
  it('rewrites nothing on a second write, and removes the folders it leaves empty', async () => {
    const to = await tmp()
    await mkdir(join(to, 'garnet-scoping', 'gone', 'deeper'), { recursive: true })
    await writeFile(join(to, 'garnet-scoping', 'gone', 'deeper', 'x'), 'x')
    await writeMarketplace(shipped, '1.0.0', to)
    expect(await readdir(join(to, 'garnet-scoping'))).not.toContain('gone')
    const rules = join(to, 'garnet-scoping', 'rules.md')
    const before = (await stat(rules)).mtimeMs
    await new Promise((r) => setTimeout(r, 20))
    await writeMarketplace(shipped, '1.0.0', to)
    expect((await stat(rules)).mtimeMs).toBe(before)
  })
})

async function claudeDir({ installed, settings, files = {} } = {}) {
  const d = await tmp()
  await mkdir(join(d, 'plugins'), { recursive: true })
  if (installed) await writeFile(join(d, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { [PLUGIN_ID]: [{ scope: 'user', version: installed }] } }))
  if (settings) await writeFile(join(d, 'settings.json'), JSON.stringify(settings))
  for (const [f, text] of Object.entries(files)) {
    await mkdir(join(d, f, '..'), { recursive: true })
    await writeFile(join(d, f), text)
  }
  return d
}

describe('pluginStatus', () => {
  it('is ok when this version is installed and nothing earlier is left', async () => {
    expect(await pluginStatus('1.2.0', await claudeDir({ installed: '1.2.0', settings: {} }))).toMatchObject({ state: 'ok', ok: true, earlier: [] })
  })
  it('says missing, disabled, or another version', async () => {
    expect((await pluginStatus('1.2.0', await claudeDir())).state).toBe('missing')
    expect(await pluginStatus('1.2.0', await claudeDir({ installed: '1.1.0', settings: { enabledPlugins: { [PLUGIN_ID]: false } } }))).toMatchObject({ state: 'disabled', installed: 'version', disabled: true })
    expect(await pluginStatus('1.2.0', await claudeDir({ installed: '1.1.0' }))).toMatchObject({ state: 'version', installedVersion: '1.1.0', ok: false })
  })
  it('says newer, and raises no notice, when installed at a later version than the app\'s', async () => {
    expect(await pluginStatus('1.2.0', await claudeDir({ installed: '1.10.0' }))).toMatchObject({ state: 'newer', ok: true })
  })
  it('counts only an install for the user: one for a project alone is missing', async () => {
    const d = await tmp()
    await mkdir(join(d, 'plugins'), { recursive: true })
    await writeFile(join(d, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { [PLUGIN_ID]: [{ scope: 'project', version: '1.2.0' }] } }))
    expect((await pluginStatus('1.2.0', d)).state).toBe('missing')
  })
  it('finds each piece of the earlier installation', async () => {
    const d = await claudeDir({
      installed: '1.2.0',
      settings: { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'bash ~/.claude/hooks/garnet-rewake.sh' }] }] } },
      files: { 'hooks/garnet-watch.sh': '#', 'mods/garnet-board/hooks/hooks.json': '{}', 'CLAUDE.md': '# Mine\n\n## garnet-scoping signals\n\ntext\n' },
    })
    const r = await pluginStatus('1.2.0', d)
    expect(r.ok).toBe(false)
    expect(r.earlier).toHaveLength(4)
  })
})

describe('marketplaceStatus', () => {
  const known = async (entry) => {
    const d = await tmp()
    await mkdir(join(d, 'plugins'), { recursive: true })
    if (entry) await writeFile(join(d, 'plugins', 'known_marketplaces.json'), JSON.stringify({ 'garnet-scoping': entry }))
    return d
  }
  it('is absent, same or elsewhere', async () => {
    expect((await marketplaceStatus('/a/claude-plugin', await known())).state).toBe('absent')
    expect((await marketplaceStatus('/a/claude-plugin', await known({ source: { source: 'directory', path: '/a/x/../claude-plugin/' } }))).state).toBe('same')
    expect(await marketplaceStatus('/a/claude-plugin', await known({ source: { source: 'directory', path: '/home/u/.garnet-scoping/claude-plugin' } }))).toEqual({ state: 'elsewhere', path: '/home/u/.garnet-scoping/claude-plugin' })
    expect((await marketplaceStatus('/a/claude-plugin', await known({ source: { source: 'github', repo: 'x/y' } }))).state).toBe('elsewhere')
  })
})

describe('claudeConfigDir', () => {
  it('is CLAUDE_CONFIG_DIR where set, else .claude in the home folder', () => {
    expect(claudeConfigDir({ CLAUDE_CONFIG_DIR: '/c' }, '/h')).toBe('/c')
    expect(claudeConfigDir({}, '/h')).toBe('/h/.claude')
  })
})

describe('findClaude', () => {
  const at = (...found) => (p) => Promise.resolve(found.includes(p))
  it('finds claude on the PATH, then where Claude Code installs itself', async () => {
    expect(await findClaude({ env: { PATH: '/x:/y' }, home: '/h', exists: at('/y/claude', '/h/.local/bin/claude') })).toBe('/y/claude')
    expect(await findClaude({ env: { PATH: '/usr/bin' }, home: '/h', exists: at('/h/.local/bin/claude') })).toBe('/h/.local/bin/claude')
    expect(await findClaude({ env: {}, home: '/h', exists: at('/opt/homebrew/bin/claude') })).toBe('/opt/homebrew/bin/claude')
    expect(await findClaude({ env: {}, home: '/h', exists: at() })).toBeNull()
  })
})

describe('the commands', () => {
  const F = '/f/claude-plugin'
  it('install: add where absent, refresh where the same, move where elsewhere', () => {
    expect(commandPlan('install', F, 'absent')).toEqual([['plugin', 'marketplace', 'add', F], ['plugin', 'install', PLUGIN_ID]])
    expect(commandPlan('install', F, 'same')).toEqual([['plugin', 'marketplace', 'update', 'garnet-scoping'], ['plugin', 'install', PLUGIN_ID]])
    expect(commandPlan('install', F, 'elsewhere')).toEqual([['plugin', 'marketplace', 'remove', 'garnet-scoping'], ['plugin', 'marketplace', 'add', F], ['plugin', 'install', PLUGIN_ID]])
  })
  it('a move keeps a plugin that was turned off turned off', () => {
    expect(commandPlan('update', F, 'elsewhere', { disabled: true }).at(-1)).toEqual(['plugin', 'disable', PLUGIN_ID])
    expect(commandPlan('update', F, 'same', { disabled: true }).at(-1)).toEqual(['plugin', 'update', PLUGIN_ID])
  })
  it('update: a marketplace moved from elsewhere ends in install, since its removal uninstalled the plugin', () => {
    expect(commandPlan('update', F, 'same').at(-1)).toEqual(['plugin', 'update', PLUGIN_ID])
    expect(commandPlan('update', F, 'elsewhere').at(-1)).toEqual(['plugin', 'install', PLUGIN_ID])
  })
  it('are listed as text from the home folder, quoting the space of Application Support', () => {
    const t = commandTexts('/Users/a/Library/Application Support/garnet-scoping/claude-plugin', '/Users/a')
    expect(t.install).toBe("claude plugin marketplace add ~/'Library/Application Support/garnet-scoping/claude-plugin'\nclaude plugin install garnet-scoping@garnet-scoping")
    expect(t.update).toBe('claude plugin marketplace update garnet-scoping\nclaude plugin update garnet-scoping@garnet-scoping')
    expect(t.move.split('\n')).toHaveLength(3)
    expect(commandTexts('/home/a/.config/garnet-scoping/claude-plugin', '/home/a').install.split('\n')[0]).toBe('claude plugin marketplace add ~/.config/garnet-scoping/claude-plugin')
    expect(commandTexts("/o/it's", '/home/a').install.split('\n')[0]).toBe("claude plugin marketplace add '/o/it'\\''s'")
  })
  it('are chosen by the state: install when missing, update when older or from elsewhere, else nothing', () => {
    expect(actionFor('missing', 'elsewhere')).toBe('install')
    expect(actionFor('version', 'same')).toBe('update')
    expect(actionFor('ok', 'elsewhere')).toBe('update')
    expect(actionFor('ok', 'same')).toBeNull()
    expect(actionFor('ok', 'absent')).toBe('update')
    expect(actionFor('disabled', 'elsewhere')).toBeNull()
    expect(actionFor('newer', 'elsewhere')).toBeNull()
  })
})

describe('runCommands', () => {
  it('runs each command in turn and stops at the first that fails', async () => {
    const calls = []
    const runCommand = async (file, args, opts) => {
      calls.push({ file, args, opts })
      return args[1] === 'install' ? { err: new Error('boom\nmore'), stdout: '', stderr: 'no' } : { err: null, stdout: 'ok', stderr: '' }
    }
    const r = await runCommands('/x/bin/claude', [['plugin', 'marketplace', 'add', '/f'], ['plugin', 'install', PLUGIN_ID], ['never']], { runCommand, env: { PATH: '/usr/bin' } })
    expect(r.ok).toBe(false)
    expect(calls).toHaveLength(2)
    expect(calls[0].opts.env.PATH.split(':')[0]).toBe('/x/bin')
    expect(r.output).toBe('$ claude plugin marketplace add /f\nok\n$ claude plugin install garnet-scoping@garnet-scoping\nno\nFailed: boom\n')
    expect(r.commands).toEqual([
      { args: 'plugin marketplace add /f', ok: true },
      { args: 'plugin install garnet-scoping@garnet-scoping', ok: false, error: 'no' },
    ])
  })
  it('gives the error message where the command printed no error output', async () => {
    const r = await runCommands('/x/claude', [['x']], { runCommand: async () => ({ err: new Error('spawn ENOENT\nmore'), stdout: '', stderr: '  \n' }), env: {} })
    expect(r.commands).toEqual([{ args: 'x', ok: false, error: 'spawn ENOENT' }])
  })
  it('closes the command\'s standard input, so that a prompt cannot hang it', async () => {
    const d = await tmp()
    const script = join(d, 'claude')
    await writeFile(script, '#!/bin/sh\nread line\necho "read: $line"\n')
    const { chmod } = await import('node:fs/promises')
    await chmod(script, 0o755)
    const r = await runCommands(script, [['x']])
    expect(r.ok).toBe(true)
    expect(r.output).toContain('read: ')
  })
})

describe('isCurrent', () => {
  it('is current at the app\'s version from this folder, or newer from anywhere', () => {
    expect(isCurrent('ok', 'same')).toBe(true)
    expect(isCurrent('newer', 'elsewhere')).toBe(true)
    expect(isCurrent('newer', 'absent')).toBe(true)
    expect(isCurrent('ok', 'elsewhere')).toBe(false)
    expect(isCurrent('version', 'same')).toBe(false)
    expect(isCurrent('missing', 'absent')).toBe(false)
  })
})
