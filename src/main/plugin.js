// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The garnet-scoping plugin for Claude Code (P5). At each start the app writes
// a local plugin marketplace to a folder of its own in its data folder,
// `<userData>/claude-plugin`, holding the plugin at the app's own version.
// Agent Set-up finds the `claude` command, reads what Claude Code has
// installed, and runs Claude Code's own plugin commands when the person
// presses Install or Update. The app never writes in the Claude configuration
// directory (R5.1): `pluginStatus` and `marketplaceStatus` only read it, and
// the commands are Claude Code's to carry out.
//
// No Electron import: the app's folders and version are passed in, so the
// module is tested as plain Node.

import { readFile, writeFile, readdir, mkdir, rename, rm, rmdir, stat, chmod } from 'node:fs/promises'
import { join, dirname, relative, delimiter, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { compareVersions } from './transcript/session.js'

export const MARKET = 'garnet-scoping'
export const PLUGIN = 'garnet-scoping'
export const PLUGIN_ID = `${PLUGIN}@${MARKET}`

async function filesUnder(dir) {
  const out = []
  for (const d of await readdir(dir, { withFileTypes: true, recursive: true }))
    if (d.isFile()) out.push(relative(dir, join(d.parentPath, d.name)))
  return out
}

// Writes a file by a temporary name moved over the old one, so that nothing
// reads it half written, with the permission bits `mode` (a shipped script
// stays executable). A file that already holds these bytes keeps them, its
// mode corrected if it differs.
async function put(file, data, mode = 0o644) {
  data = Buffer.from(data)
  const old = await readFile(file).catch(() => null)
  if (old && Buffer.compare(old, data) === 0) {
    if (((await stat(file)).mode & 0o777) !== mode) await chmod(file, mode)
    return
  }
  const tmp = `${file}.tmp-${process.pid}`
  // Another process writing the same folder (the open app beside a run of
  // --agent-setup) may remove an empty folder between the two steps; then
  // they are tried once more.
  for (let tries = 2; ; tries--) {
    try {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(tmp, data, { mode })
      await chmod(tmp, mode)
      await rename(tmp, file)
      return
    } catch (err) {
      if (err.code !== 'ENOENT' || tries <= 1) throw err
    }
  }
}

// Removes the folders under `dir` that hold nothing, deepest first; `dir` itself stays.
async function pruneEmpty(dir) {
  for (const d of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory()) continue
    const sub = join(dir, d.name)
    await pruneEmpty(sub)
    if ((await readdir(sub).catch(() => [1])).length === 0) await rmdir(sub).catch(() => {})
  }
}

// Writes the marketplace to `to` from the shipped plugin folder `from`, the
// plugin given `version`. Files no longer shipped are removed from the
// plugin's folder, which is the app's own.
export async function writeMarketplace(from, version, to) {
  const plugin = join(to, PLUGIN)
  const shipped = await filesUnder(from)
  for (const f of shipped) {
    let data = await readFile(join(from, f))
    if (f === join('.claude-plugin', 'plugin.json')) data = JSON.stringify({ ...JSON.parse(data), version }, null, 2) + '\n'
    await put(join(plugin, f), data, (await stat(join(from, f))).mode & 0o777)
  }
  // Another process's file in the making (put's temporary name, under a
  // minute old) is left; one older is left over from a write that stopped.
  for (const f of await filesUnder(plugin).catch(() => [])) {
    if (shipped.includes(f)) continue
    if (/\.tmp-\d+$/.test(f) && Date.now() - ((await stat(join(plugin, f)).catch(() => null))?.mtimeMs ?? 0) < 60000) continue
    await rm(join(plugin, f), { force: true })
  }
  await pruneEmpty(plugin)
  const market = { name: MARKET, owner: { name: 'garnet-scoping' }, plugins: [{ name: PLUGIN, source: `./${PLUGIN}`, description: 'garnet-scoping inside Claude Code: the signal watcher, the Desk tool and the rules', version }] }
  await put(join(to, '.claude-plugin', 'marketplace.json'), JSON.stringify(market, null, 2) + '\n')
}

const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

// Claude Code's configuration folder: CLAUDE_CONFIG_DIR where it is set, as
// Claude Code reads it, else .claude in the home folder.
export const claudeConfigDir = (env, home) => env.CLAUDE_CONFIG_DIR || join(home, '.claude')

// What Claude Code has installed for the user, against this app's `version`
// (P5). Reads only. `state` is 'missing' (no user-scope install; one for a
// project alone does not count), 'disabled' (turned off in settings.json),
// 'version' (an older version, or one not comparable), 'newer' (newer than
// the app's) or 'ok'. `installed` is the same without 'disabled', and
// `disabled` says whether it is turned off, so that a plugin that is off is
// still updated, and kept off. `earlier` lists what is left of the
// installation before the plugin, which would run a second watcher.
export async function pluginStatus(version, claudeDir) {
  const installed = await readJson(join(claudeDir, 'plugins', 'installed_plugins.json'))
  const entries = installed?.plugins?.[PLUGIN_ID]
  const entry = Array.isArray(entries) ? entries.find((e) => e?.scope === 'user') : null
  const settings = await readJson(join(claudeDir, 'settings.json'))
  let installedState = 'ok'
  if (!entry) installedState = 'missing'
  else if (entry.version !== version) installedState = compareVersions(entry.version, version) > 0 ? 'newer' : 'version'
  const disabled = !!entry && settings?.enabledPlugins?.[PLUGIN_ID] === false
  const state = disabled ? 'disabled' : installedState

  const earlier = []
  const hooks = JSON.stringify(settings?.hooks ?? {})
  if (/\.claude\/hooks\/garnet-(rewake|session-start|watch)\.sh/.test(hooks)) earlier.push('the garnet hooks in ~/.claude/settings.json')
  for (const f of ['garnet-watch.sh', 'garnet-rewake.sh', 'garnet-session-start.sh'])
    if (await readFile(join(claudeDir, 'hooks', f)).then(() => true, () => false)) {
      earlier.push('the scripts in ~/.claude/hooks')
      break
    }
  if (await readdir(join(claudeDir, 'mods', 'garnet-board')).then(() => true, () => false)) earlier.push('~/.claude/mods/garnet-board')
  const md = await readFile(join(claudeDir, 'CLAUDE.md'), 'utf8').catch(() => '')
  if (/^## garnet-scoping signals\s*$/m.test(md)) earlier.push('the "garnet-scoping signals" section in ~/.claude/CLAUDE.md')
  return { state, installed: installedState, disabled, installedVersion: entry?.version ?? null, version, earlier, ok: (state === 'ok' || state === 'newer') && !earlier.length }
}

// Where Claude Code has the marketplace `garnet-scoping` from, read from
// known_marketplaces.json: 'absent' (not configured), 'same' (the folder
// `folder`) or 'elsewhere' (another folder, or not a folder at all). Reads only.
export async function marketplaceStatus(folder, claudeDir) {
  const known = await readJson(join(claudeDir, 'plugins', 'known_marketplaces.json'))
  const entry = known?.[MARKET]
  if (!entry) return { state: 'absent', path: null }
  const path = typeof entry.source?.path === 'string' ? entry.source.path : null
  return { state: path && resolve(path) === resolve(folder) ? 'same' : 'elsewhere', path }
}

const isFile = (p) => stat(p).then((s) => s.isFile(), () => false)

// Runs a program without a shell, its standard input closed at once so that a
// prompt reads end-of-file and cannot hang it.
const run = (file, args, opts = {}) =>
  new Promise((done) => {
    const child = execFile(file, args, { timeout: 15000, ...opts }, (err, stdout, stderr) => done({ err, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }))
    child.stdin?.on('error', () => {})
    child.stdin?.end()
  })

// Finds Claude Code's `claude` command. A GUI app's PATH is often minimal (on
// macOS it lacks the folders a shell adds), so the places Claude Code installs
// itself to are checked too. Returns the path, or null.
export async function findClaude({ env = process.env, home, exists = isFile } = {}) {
  const dirs = [...(env.PATH ?? '').split(delimiter).filter(Boolean), join(home, '.local', 'bin'), join(home, '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin']
  for (const dir of dirs) if (await exists(join(dir, 'claude'))) return join(dir, 'claude')
  return null
}

// A word for a terminal: bare where it holds nothing a shell treats specially,
// else in single quotes.
const quote = (s) => (/^[\w@%+=:,./~-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

// Claude Code's own commands, as argument lists for `claude`.
const ARGS = {
  add: (folder) => ['plugin', 'marketplace', 'add', folder],
  remove: ['plugin', 'marketplace', 'remove', MARKET],
  refresh: ['plugin', 'marketplace', 'update', MARKET],
  install: ['plugin', 'install', PLUGIN_ID],
  update: ['plugin', 'update', PLUGIN_ID],
  disable: ['plugin', 'disable', PLUGIN_ID],
}

// The commands for an `action` ('install' or 'update') given where Claude Code
// has the marketplace from (`marketplace`, from marketplaceStatus): the folder
// is added where Claude Code has no marketplace of the name, the marketplace
// is refreshed where it already points at the folder, and one that points
// elsewhere is removed and added again, so that the plugin always comes from
// the app's own folder. `disabled` keeps a plugin that is turned off turned off.
export function commandPlan(action, folder, marketplace, { disabled = false } = {}) {
  const step = action === 'update' ? ARGS.update : ARGS.install
  if (marketplace === 'same') return [ARGS.refresh, step]
  // Removing a marketplace uninstalls its plugins, so after a remove the
  // plugin is installed afresh, whatever the action; the fresh install is
  // turned on, so one that was off is turned off again.
  if (marketplace === 'elsewhere') return [ARGS.remove, ARGS.add(folder), ARGS.install, ...(disabled ? [ARGS.disable] : [])]
  return [ARGS.add(folder), step]
}

// The commands as text for a terminal, the folder written from the home
// folder (`~`) where it lies under it, and quoted where it needs it: the
// first install, the update after an app update, and the move of a
// marketplace that Claude Code has from another folder.
export function commandTexts(folder, home) {
  const shown = home && folder.startsWith(home + '/') ? folder.slice(home.length + 1) : null
  const word = (a) => (a === folder && shown !== null ? (/^[\w@%+=:,./-]+$/.test(shown) ? `~/${shown}` : `~/'${shown.replace(/'/g, `'\\''`)}'`) : quote(a))
  const text = (list) => list.map((args) => ['claude', ...args.map(word)].join(' ')).join('\n')
  return {
    install: text(commandPlan('install', folder, 'absent')),
    update: text(commandPlan('update', folder, 'same')),
    move: text(commandPlan('install', folder, 'elsewhere')),
  }
}

// What the Install or Update button does for a state: the plugin is installed
// when it is missing and updated when it is older; an installation at the
// right version that comes from another folder, or from a marketplace Claude
// Code no longer lists, is moved to this one, so that
// later updates come from the app's own copy. Otherwise there is nothing to
// run: one newer than the app's is left. `state` is pluginStatus's
// `installed`: a plugin that is turned off is updated too, and stays off.
export const actionFor = (state, marketplace) =>
  state === 'missing' ? 'install' : state === 'version' || (state === 'ok' && marketplace !== 'same') ? 'update' : null

// Runs `claude` with each argument list in turn, without a shell, stopping at
// the first that fails. `output` is what they printed, each under its command;
// `commands` gives each command run, its arguments as one string, whether it
// succeeded, and for the one that failed the first line of its error output.
export async function runCommands(claude, lists, { runCommand = run, env = process.env } = {}) {
  // A `claude` that is a script finds its interpreter on PATH, which a GUI app's lacks.
  const path = [dirname(claude), env.PATH, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(delimiter)
  let output = ''
  const commands = []
  for (const args of lists) {
    const { err, stdout, stderr } = await runCommand(claude, args, { env: { ...env, PATH: path }, timeout: 120000, maxBuffer: 4 * 1024 * 1024 })
    output += `$ claude ${args.join(' ')}\n${stdout}${stderr}`
    if (!output.endsWith('\n')) output += '\n'
    if (err) {
      const error = stderr.split('\n').map((l) => l.trim()).find(Boolean) || err.message.split('\n')[0]
      commands.push({ args: args.join(' '), ok: false, error })
      return { ok: false, output: output + `Failed: ${err.message.split('\n')[0]}\n`, commands }
    }
    commands.push({ args: args.join(' '), ok: true })
  }
  return { ok: true, output, commands }
}

// Whether the plugin is current, as the `--agent-setup` switch reports it
// (P5): installed for the user at the app's version from this folder, or at a
// newer version from any folder, turned on or off. Pieces of the installation
// before the plugin do not count against it.
export const isCurrent = (installed, marketplace) => installed === 'newer' || (installed === 'ok' && marketplace === 'same')
