// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Agent Set-up window (Help, Agent Set-up…; P5): whether Claude Code and
// the garnet-scoping plugin are there, an Install or Update button that runs
// Claude Code's own plugin commands, the commands as text, the text that has
// Claude remove the installation that came before the plugin, and the
// channel's configuration and the terminal command that loads it. The logic
// is in plugin.js; this file joins it to Electron.

import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { mkdir, cp, writeFile } from 'node:fs/promises'
import { writeMarketplace, pluginStatus, marketplaceStatus, findClaude, commandPlan, commandTexts, actionFor, runCommands, claudeConfigDir, isCurrent, MARKET } from './plugin.js'
import { agentSetupPage } from './agentSetupPage.js'

// The channel's scripts are copied to the app's own folder at start, so that
// Claude Code finds them at one path whatever the install: an AppImage runs
// from a mount whose path changes on every launch. Its configuration is
// written there too.
export const CHANNEL_DIR = join(homedir(), '.garnet-scoping', 'channel')
const MCP_PATH = join(homedir(), '.garnet-scoping', 'channel.mcp.json')
export async function installChannel() {
  const from = join(resources(), 'channel')
  await mkdir(CHANNEL_DIR, { recursive: true })
  await cp(from, CHANNEL_DIR, { recursive: true, force: true })
  await writeFile(MCP_PATH, channelConfig() + '\n')
}

// The plugin's folder: `<userData>/claude-plugin`, the one folder every lab
// app keeps its plugin in (P5).
export const marketFolder = () => join(app.getPath('userData'), 'claude-plugin')
const configDir = () => claudeConfigDir(process.env, homedir())

// The plugin's marketplace, written at each start at the app's own version
// (P5). Install writes it again if that failed.
let written = Promise.resolve()
export function installPlugin() {
  written = writeMarketplace(join(resources(), 'setup', 'garnet-scoping'), app.getVersion(), marketFolder())
  written.catch((err) => console.error('garnet-scoping: the Claude Code plugin was not written:', err))
  return written
}

// The plugin's state for the session windows' notice.
export const checkPlugin = () => pluginStatus(app.getVersion(), configDir())

// The app's shipped files: Resources in the packaged app, the repository in
// development.
const resources = () => (app.isPackaged ? process.resourcesPath : join(__dirname, '../..'))

function channelConfig() {
  // The binary that runs the channel: the AppImage itself when the app runs
  // from one; otherwise the app's executable (in development, where the
  // installed app would be: the macOS bundle, or the Ubuntu package under /opt).
  const installed = process.platform === 'darwin' ? '/Applications/garnet-scoping.app/Contents/MacOS/garnet-scoping' : '/opt/garnet-scoping/garnet-scoping'
  const binary = process.env.APPIMAGE || (app.isPackaged ? process.execPath : installed)
  const channelScript = join(CHANNEL_DIR, 'garnet-channel.mjs')
  return JSON.stringify({ mcpServers: { garnet: { command: binary, args: [channelScript], env: { ELECTRON_RUN_AS_NODE: '1' } } } }, null, 2)
}

// The text that has Claude remove the installation before the plugin; its
// first step installs the plugin by `install`, the commands for a first install.
export function earlierText(install) {
  return `Please remove the earlier installation of garnet-scoping from my Claude Code set-up; the garnet-scoping plugin (garnet-scoping@garnet-scoping) replaces it. Read each file before changing it.

1. If \`claude plugin list\` does not show garnet-scoping@garnet-scoping enabled, run these first:
${install}
2. In ~/.claude/settings.json, remove every hook whose command runs ~/.claude/hooks/garnet-rewake.sh or ~/.claude/hooks/garnet-session-start.sh, keeping every other hook.
3. Delete ~/.claude/hooks/garnet-watch.sh, ~/.claude/hooks/garnet-rewake.sh and ~/.claude/hooks/garnet-session-start.sh.
4. Delete the folder ~/.claude/mods/garnet-board.
5. In ~/.claude/CLAUDE.md, remove the section headed "## garnet-scoping signals", up to the next heading of the same or a higher level; the plugin now gives each session these rules.
The plugin's hooks take effect in sessions started from then on.`
}

// `find` stands in for findClaude in tests.
export async function currentState({ find = findClaude } = {}) {
  const folder = marketFolder()
  const dir = configDir()
  const texts = commandTexts(folder, homedir())
  const plugin = await pluginStatus(app.getVersion(), dir)
  const marketplace = await marketplaceStatus(folder, dir)
  const path = await find({ home: homedir() })
  return {
    folder,
    configDir: dir,
    texts: { ...texts, earlier: earlierText(texts.install), mcp: channelConfig(), command: `claude --mcp-config ${MCP_PATH.replace(homedir(), '~')} --dangerously-load-development-channels server:garnet` },
    mcpPath: MCP_PATH,
    plugin,
    marketplace,
    action: actionFor(plugin.installed, marketplace.state),
    claude: path ? { path } : null,
  }
}

let win = null
let running = false

// Runs the commands for the button; the state is read again afterwards.
export async function performInstall() {
  const before = await currentState()
  if (!before.action || !before.claude) return { ok: false, output: 'Nothing to run.\n', state: before }
  try {
    await written
  } catch {
    try {
      await installPlugin()
    } catch (err) {
      return { ok: false, output: `The plugin could not be written to ${before.folder}: ${err.message}\n`, state: before }
    }
  }
  const result = await runCommands(before.claude.path, commandPlan(before.action, before.folder, before.marketplace.state, { disabled: before.plugin.disabled }))
  return { ...result, state: await currentState() }
}

// The `--agent-setup` switch (P5): what the button does, without a window.
// The plugin's folder is written, the state read, and the button's commands
// run, or none where the plugin is current. Returns the one line to print and
// the exit code: 0 when every step succeeded and the plugin is current
// afterwards, 1 otherwise.
// Uses only the app's folder and version, the file system and `claude`, so
// that it can start before Electron is ready and needs nothing an open
// instance of the app holds. `find` stands in for findClaude in tests.
export async function agentSetupSwitch({ find = findClaude } = {}) {
  const result = switchResult()
  let error = null
  try {
    await installPlugin()
  } catch (err) {
    error = `The plugin could not be written to ${marketFolder()}: ${err.message.split('\n')[0]}`
  }
  const before = await currentState({ find })
  Object.assign(result, { pluginBefore: before.plugin.installedVersion, pluginAfter: before.plugin.installedVersion, state: before.plugin.installed, disabled: before.plugin.disabled, marketplace: before.marketplace.state, action: before.action })
  if (!error && before.action) {
    if (!before.claude) error = "Claude Code's claude command was not found"
    else {
      const run = await runCommands(before.claude.path, commandPlan(before.action, before.folder, before.marketplace.state, { disabled: before.plugin.disabled }))
      result.commands = run.commands
      if (!run.ok) error = `claude ${run.commands.at(-1).args} failed: ${run.commands.at(-1).error}`
    }
  }
  const after = before.action && result.commands.length ? await currentState({ find }) : before
  result.pluginAfter = after.plugin.installedVersion
  result.ok = !error && isCurrent(after.plugin.installed, after.marketplace.state)
  if (!result.ok) result.error = error ?? `The plugin is not current: ${after.plugin.installed}, marketplace ${after.marketplace.state}`
  return { line: JSON.stringify(result), code: result.ok ? 0 : 1 }
}

// The switch's line with nothing yet known; also the line printed when the
// switch fails unexpectedly.
export const switchResult = (error) => ({ app: MARKET, appVersion: app.getVersion(), pluginBefore: null, pluginAfter: null, state: null, disabled: false, marketplace: null, action: null, commands: [], ok: false, ...(error ? { error } : {}) })

const fromWindow = (e) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) throw new Error('not from the Agent Set-up window')
}

export function registerAgentIpc() {
  ipcMain.handle('agent:state', (e) => {
    fromWindow(e)
    return currentState()
  })
  ipcMain.handle('agent:run', async (e) => {
    fromWindow(e)
    if (running) throw new Error('already running')
    running = true
    try {
      return await performInstall()
    } finally {
      running = false
    }
  })
}

export function openAgentSetup() {
  if (win && !win.isDestroyed()) return win.focus()
  win = new BrowserWindow({
    width: 760,
    height: 720,
    minWidth: 480,
    title: 'Agent Set-up',
    backgroundColor: '#1e1f22',
    webPreferences: { contextIsolation: true, sandbox: true, preload: join(__dirname, '../preload/agentSetup.js') },
  })
  win.setMenuBarVisibility(false)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(agentSetupPage()))
  win.on('closed', () => (win = null))
}
