// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The page of the Agent Set-up window (P5): Claude Code and the plugin's
// state, the Install or Update button, what the commands printed, the
// commands as text, the text that removes the earlier installation, and the
// channel. The page is drawn from data with textContent, never interpolated
// into markup. It asks main for the state and runs the commands through
// `window.agentSetup`, which the window's preload provides.

const STYLE = `
  :root{--bg:#1e1f22;--panel:#17181a;--fg:#dcddde;--muted:#8b8e94;--line:#2a2c30;--accent:#d0607a}
  *{box-sizing:border-box}
  html,body{margin:0;background:var(--bg);color:var(--fg);font:13px/1.55 system-ui,sans-serif}
  main{padding:18px 24px 26px}
  h1{margin:0 0 4px;font-size:16px}
  h2{margin:22px 0 6px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
  p{margin:0 0 8px;max-width:46em}
  .muted{color:var(--muted)}
  code,pre{font-family:ui-monospace,Menlo,monospace}
  pre{margin:0;padding:10px 12px;background:var(--panel);border:1px solid var(--line);border-radius:6px;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.5;-webkit-user-select:text;user-select:text}
  .block{position:relative;margin-bottom:8px}
  .block button{position:absolute;top:6px;right:6px}
  button{font:inherit;font-size:12px;color:var(--fg);background:#26282c;border:1px solid var(--line);border-radius:5px;padding:2px 10px;cursor:pointer}
  button:hover:not(:disabled){border-color:var(--accent)}
  button:disabled{opacity:.5;cursor:default}
  #go{margin-top:4px;padding:4px 16px}
  #out{margin-top:10px}
  [hidden]{display:none!important}`

const SCRIPT = `
const api = window.agentSetup
const $ = (id) => document.getElementById(id)
let busy = false

const PLUGIN_LINES = {
  missing: () => 'Not installed.',
  version: (s) => 'Installed at version ' + s.plugin.installedVersion + '; this garnet-scoping is version ' + s.plugin.version + '. Update to bring it level.',
  newer: (s) => 'Installed at version ' + s.plugin.installedVersion + ', which is newer than this app (version ' + s.plugin.version + '). Nothing to update here.',
  ok: (s) => 'Installed, version ' + s.plugin.installedVersion + ', the version of this garnet-scoping.',
}
const OFF = ' It is turned off: turn it on in Claude Code (the Plugins page of the Claude app, or /plugin in a session); Install and Update keep it off.'

function render(s) {
  $('claude').textContent = s.claude
    ? 'Found: ' + s.claude.path
    : 'Not found. Install Claude Code, then reopen this window; the commands below can be run once it is installed.'
  let line = PLUGIN_LINES[s.plugin.installed](s) + (s.plugin.disabled ? OFF : '')
  if (s.marketplace.state === 'elsewhere' && s.plugin.state !== 'missing') line += ' It comes from another folder' + (s.marketplace.path ? ' (' + s.marketplace.path + ')' : '') + (s.action ? '; ' + (s.action === 'update' ? 'Update' : 'Install') + ' moves it to this app\\'s copy.' : '.')
  if (s.plugin.earlier.length) line += ' The earlier installation is still there (' + s.plugin.earlier.join(', ') + '), which runs a second watcher: see below for the text that removes it.'
  $('plugin').textContent = line
  $('config').textContent = "Read from Claude Code's folder " + s.configDir + '.'
  const go = $('go')
  go.hidden = !(s.action && s.claude)
  go.textContent = s.action === 'update' ? 'Update' : 'Install'
  go.disabled = busy
  for (const id of ['install', 'update', 'move', 'earlier', 'mcp', 'command']) $(id).textContent = s.texts[id]
  $('folder').textContent = s.folder
  $('mcpPath').textContent = s.mcpPath
}

async function refresh() {
  try {
    render(await api.state())
  } catch (e) {
    $('plugin').textContent = 'Could not read the state: ' + e.message
  }
}

$('go').addEventListener('click', async () => {
  busy = true
  $('go').disabled = true
  $('out').hidden = false
  $('out').textContent = 'Running…'
  try {
    const r = await api.run()
    $('out').textContent = (r.output || '(no output)') + (r.ok ? '' : '\\nNothing further was run.')
    render(r.state)
  } catch (e) {
    $('out').textContent = 'Could not run: ' + e.message
    await refresh()
  }
  busy = false
  $('go').disabled = false
})

document.addEventListener('click', (e) => {
  const id = e.target.dataset && e.target.dataset.copy
  if (!id) return
  const r = document.createRange()
  r.selectNodeContents($(id))
  const s = getSelection()
  s.removeAllRanges()
  s.addRange(r)
  document.execCommand('copy')
  s.removeAllRanges()
  e.target.textContent = 'Copied'
  setTimeout(() => (e.target.textContent = 'Copy'), 1200)
})
addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close() })
// The state is read again whenever the window comes to the front, so that a
// change made in Claude Code is shown without reopening it.
addEventListener('focus', () => { if (!busy) refresh() })
refresh()`

export function agentSetupPage() {
  return `<!doctype html><meta charset="utf-8"><title>Agent Set-up</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>${STYLE}</style><main>
<h1>Agent Set-up</h1>
<p>garnet-scoping shows each session; its plugin for Claude Code brings the watcher and the rules that let your signals (Discuss on a row, Hold, Away) reach Claude even when you send no message. garnet-scoping changes nothing in Claude Code's own folder; Install and Update run Claude Code's own plugin commands.</p>
<h2>Claude Code</h2>
<p id="claude">Looking…</p>
<h2>The garnet-scoping plugin</h2>
<p id="plugin">Looking…</p>
<p id="config" class="muted"></p>
<button id="go" hidden>Install</button>
<pre id="out" hidden></pre>
<p class="muted">The plugin takes effect in sessions started afterwards, and is listed on the Claude app's Plugins page.</p>
<h2>The commands, to run by hand</h2>
<p>garnet-scoping keeps its copy of the plugin, at its own version, in <code id="folder"></code>. Install it once:</p>
<div class="block"><pre id="install"></pre><button data-copy="install">Copy</button></div>
<p>After each update of garnet-scoping, update it:</p>
<div class="block"><pre id="update"></pre><button data-copy="update">Copy</button></div>
<p>If Claude Code has the marketplace <code>garnet-scoping</code> from another folder (as every installation before this version has, from <code>~/.garnet-scoping/claude-plugin</code>), move it with these instead; the button does this itself:</p>
<div class="block"><pre id="move"></pre><button data-copy="move">Copy</button></div>
<h2>If you set up garnet-scoping before the plugin</h2>
<p>Versions up to 0.12 installed the watcher's hooks, the rules in your <code>~/.claude/CLAUDE.md</code> and the garnet-board extension one by one. Left beside the plugin they run a second watcher. Paste this into any Claude Code session to have Claude remove them:</p>
<div class="block"><pre id="earlier"></pre><button data-copy="earlier">Copy</button></div>
<h2>The channel, for terminal sessions (optional)</h2>
<p>A channel delivers the signals at once, without the watcher. Claude Code supports channels only in the terminal for now, as a research preview; the desktop app does not load them yet. The app writes this configuration to <code id="mcpPath"></code>:</p>
<div class="block"><pre id="mcp"></pre><button data-copy="mcp">Copy</button></div>
<p>Start a terminal session with the channel by running this, and confirm the prompt about development channels:</p>
<div class="block"><pre id="command"></pre><button data-copy="command">Copy</button></div>
</main>
<script>${SCRIPT}</script>`
}
