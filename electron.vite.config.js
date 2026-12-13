// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

// Every process is bundled with its dependencies (only Electron and Node's
// built-ins stay external), so the package needs no node_modules at run time.
// The renderer has three pages: the session list, the session window and Settings.

export default defineConfig({
  main: { build: { externalizeDeps: false } },
  // Two preloads: the app's windows', and the Agent Set-up window's (P5),
  // which exposes less.
  preload: { build: { externalizeDeps: false, rollupOptions: { input: { index: resolve('src/preload/index.js'), agentSetup: resolve('src/preload/agentSetup.js') } } } },
  renderer: {
    build: {
      rollupOptions: {
        input: { index: resolve('src/renderer/index.html'), session: resolve('src/renderer/session.html'), settings: resolve('src/renderer/settings.html') },
      },
    },
  },
})
