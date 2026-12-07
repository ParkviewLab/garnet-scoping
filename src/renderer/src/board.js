// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board (R7): an Excalidraw editor over the session's board file. The
// person edits it here; the agent's requests (shapes to add, relabel or
// remove) and outside edits arrive from the main process and are merged in,
// element by element. Loaded only when the Board tab is first shown.

import React from 'react'
import { createRoot } from 'react-dom/client'
import { Excalidraw, convertToExcalidrawElements, restoreElements, getSceneVersion } from '@excalidraw/excalidraw'
import { armGeometry, asLine, tipOf } from './questions.js'
import '@excalidraw/excalidraw/index.css'

const SHAPES = new Set(['rectangle', 'ellipse', 'diamond'])
const SIZE = { width: 180, height: 80 }
const DIAMOND = { width: 220, height: 130 }
const GRID = { columns: 3, dx: 300, dy: 200 }
const SAVE_MS = 400

// The board's look: text in Helvetica, the system's own face, and shapes and
// connections drawn with straight, sharp lines.
const NORMAL_FONT = 2 // Helvetica, in the file format's font numbering
// Midnight-blue ground and cream-yellow ink, which replaces the default black.
export const GROUND = '#0b1226'
const INK = '#f7f0d2'
// Black, and the earlier, deeper yellow, are replaced by the board's ink.
const DEFAULT_INKS = new Set(['#1e1e1e', '#000000', '#f2e2a0'])
const PLAIN = { roughness: 0, roundness: null }
const HAND_FONTS = new Set([1, 5, 6, 7, 8]) // the format's hand-drawn and display faces
const PLAIN_APP_STATE = { currentItemStrokeColor: INK, currentItemRoughness: 0, currentItemFontFamily: NORMAL_FONT, currentItemRoundness: 'sharp', currentItemArrowType: 'sharp' }

// Gives elements drawn in the hand-drawn style the plain one: a board saved
// before the plain style is converted once, when it is first opened.
export function toPlain(els) {
  return els.map((e) => {
    const changes = {}
    if (e.roughness) changes.roughness = 0
    if (e.roundness && e.type !== 'ellipse') changes.roundness = null
    if (e.type === 'text' && HAND_FONTS.has(e.fontFamily)) changes.fontFamily = NORMAL_FONT
    return Object.keys(changes).length ? bump(e, changes) : e
  })
}

// The board has one look: straight lines, Helvetica and yellow ink. A rough
// line, another face or black ink (from a board saved earlier, a paste, or an
// edit made outside) is brought to it.
const offStyle = (e) => e.roughness || DEFAULT_INKS.has(e.strokeColor) || (e.type === 'text' && e.fontFamily !== NORMAL_FONT)
const straighten = (els) =>
  els.map((e) => (offStyle(e) ? bump(e, { roughness: 0, ...(DEFAULT_INKS.has(e.strokeColor) ? { strokeColor: INK } : {}), ...(e.type === 'text' ? { fontFamily: NORMAL_FONT } : {}) }) : e))

let elements = []
// The images' data, by file id, as loaded; the editor keeps it from then on.
let initialFiles = {}
let api = null
let savedVersion = -1
let saveTimer = null
let statusEl = null

const live = () => elements.filter((e) => !e.isDeleted)
const bump = (e, changes) => ({ ...e, ...changes, version: (e.version ?? 1) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() })

function setStatus(text, isError = false) {
  if (!statusEl) return
  statusEl.textContent = text
  statusEl.classList.toggle('error', isError)
}

function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const v = getSceneVersion(elements)
    if (v === savedVersion) return
    savedVersion = v
    window.garnet.board.save({ elements, files: api?.getFiles() ?? initialFiles }).catch((err) => {
      savedVersion = -1
      setStatus(`The board could not be saved: ${err.message}`, true)
    })
  }, SAVE_MS)
}

function replaceScene(next) {
  elements = next
  if (api) api.updateScene({ elements })
  scheduleSave()
}

// ---- the person's signals (R7.6) ----
let boardState = { editing: false, review: false }

function showState(s) {
  boardState = s
  queueMicrotask(() => placeAnswers(s))
}

function setState(next) {
  showState({ ...boardState, ...next })
  window.garnet.board.setState(next).then(showState, (err) => setStatus(`The board's state could not be saved: ${err.message}`, true))
}

// The point on a shape's box edge on the line from its centre towards `to`.
function edgePoint(e, to) {
  const cx = e.x + e.width / 2
  const cy = e.y + e.height / 2
  const dx = to.x - cx
  const dy = to.y - cy
  if (!dx && !dy) return { x: cx, y: cy }
  const s = Math.min(Math.abs(e.width / 2 / (dx || 1e-9)), Math.abs(e.height / 2 / (dy || 1e-9)))
  return { x: cx + dx * s, y: cy + dy * s }
}
const centre = (e) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 })

// Applies one request from the agent (R7.4); returns what it did.
export function applyRequest(req, { fit = true } = {}) {
  const done = { added: 0, relabelled: 0, removed: 0, problems: [] }
  for (const x of Array.isArray(req.removeExchange) ? req.removeExchange : []) done.removed += removeExchange(String(x), { byAgent: true })
  let els = [...elements]
  const find = (id) => els.find((e) => e.id === id && !e.isDeleted)

  // Where shapes without a position go: a grid to the right of the board.
  const box = live().reduce((b, e) => ({ maxX: Math.max(b.maxX, e.x + e.width), minY: Math.min(b.minY, e.y) }), { maxX: 0, minY: Infinity })
  const originX = live().length ? box.maxX + 160 : 0
  const originY = Number.isFinite(box.minY) ? box.minY : 0
  let slot = 0
  const nextSlot = () => {
    const at = { x: originX + (slot % GRID.columns) * GRID.dx, y: originY + Math.floor(slot / GRID.columns) * GRID.dy }
    slot += 1
    return at
  }

  const adds = Array.isArray(req.add) ? req.add : []
  const shapes = adds.filter((a) => a && (SHAPES.has(a.kind) || a.kind === 'text' || a.kind === 'image'))
  const skeleton = []
  for (const a of shapes) {
    if (a.id && find(a.id)) {
      done.problems.push(`id "${a.id}" is already on the board`)
      continue
    }
    const placed = Number.isFinite(a.x) && Number.isFinite(a.y) ? { x: a.x, y: a.y } : nextSlot()
    const { x, y } = placed
    const size = a.kind === 'diamond' ? DIAMOND : SIZE
    if (a.kind === 'image') {
      if (a.error || !a.dataURL) {
        done.problems.push(`image ${a.id ?? a.path ?? ''}: ${a.error ?? 'no image data'}`)
        continue
      }
      const fileId = `img${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`
      api?.addFiles([{ id: fileId, dataURL: a.dataURL, mimeType: a.mimeType, created: Date.now() }])
      skeleton.push({ type: 'image', ...(a.id ? { id: String(a.id) } : {}), x, y, width: a.width, height: a.height, fileId })
    } else if (a.kind === 'text') skeleton.push({ type: 'text', ...(a.id ? { id: String(a.id) } : {}), x, y, text: String(a.text ?? ''), fontFamily: NORMAL_FONT })
    else skeleton.push({ type: a.kind, ...PLAIN, ...(a.id ? { id: String(a.id) } : {}), x, y, width: a.width ?? size.width, height: a.height ?? size.height, ...(a.text ? { label: { text: String(a.text), fontFamily: NORMAL_FONT } } : {}) })
  }
  if (skeleton.length) {
    const made = convertToExcalidrawElements(skeleton, { regenerateIds: false })
    els = els.concat(made)
    done.added += skeleton.length
  }

  // Connections, bound to the shapes they join.
  for (const a of adds.filter((x) => x && (x.kind === 'arrow' || x.kind === 'line'))) {
    const from = find(String(a.from))
    const to = find(String(a.to))
    if (!from || !to) {
      done.problems.push(`connection ${a.from} → ${a.to}: ${!from ? a.from : a.to} is not on the board`)
      continue
    }
    const p = edgePoint(from, centre(to))
    const q = edgePoint(to, centre(from))
    const [arrow, ...label] = convertToExcalidrawElements(
      [{ type: a.kind, ...PLAIN, x: p.x, y: p.y, width: q.x - p.x, height: q.y - p.y, points: [[0, 0], [q.x - p.x, q.y - p.y]], ...(a.text ? { label: { text: String(a.text), fontFamily: NORMAL_FONT } } : {}), ...(a.kind === 'arrow' ? { endArrowhead: 'arrow' } : {}) }],
      { regenerateIds: true },
    )
    const bound = { ...arrow, startBinding: { elementId: from.id, focus: 0, gap: 4 }, endBinding: { elementId: to.id, focus: 0, gap: 4 } }
    els = els.map((e) => (e.id === from.id || e.id === to.id ? bump(e, { boundElements: [...(e.boundElements ?? []), { id: arrow.id, type: 'arrow' }] }) : e))
    els.push(bound, ...label)
    done.added += 1
  }

  for (const r of Array.isArray(req.relabel) ? req.relabel : []) {
    const shape = find(String(r.id))
    const textId = shape?.boundElements?.find((b) => b.type === 'text')?.id
    if (!shape || !textId) {
      done.problems.push(`relabel ${r.id}: no labelled shape with that id`)
      continue
    }
    els = els.map((e) => (e.id === textId ? bump(e, { text: String(r.text ?? ''), originalText: String(r.text ?? '') }) : e))
    done.relabelled += 1
  }

  for (const id of Array.isArray(req.remove) ? req.remove.map(String) : []) {
    const target = find(id)
    if (!target) {
      done.problems.push(`remove ${id}: not on the board`)
      continue
    }
    // The element, its label, and any connection bound to it.
    const gone = new Set([id, ...(target.boundElements ?? []).map((b) => b.id)])
    for (const e of els) if (e.startBinding?.elementId === id || e.endBinding?.elementId === id) gone.add(e.id)
    for (const e of els) if (e.containerId && gone.has(e.containerId)) gone.add(e.id)
    els = els.map((e) => (gone.has(e.id) && !e.isDeleted ? bump(e, { isDeleted: true }) : e))
    done.removed += 1
  }

  replaceScene(restoreElements(straighten(els), null, { refreshDimensions: true }))
  if (api && done.added && fit) api.scrollToContent(undefined, { fitToContent: true, animate: true })
  return done
}

// Outside edits to the board file: merged by element, the higher version winning (R7.5).
function mergeExternal(incoming) {
  const out = new Map(elements.map((e) => [e.id, e]))
  for (const e of incoming) {
    const have = out.get(e.id)
    if (!have || (e.version ?? 0) > (have.version ?? 0)) out.set(e.id, e)
  }
  replaceScene(restoreElements(straighten([...out.values()]), null))
}

// Tells the editor its container has changed size or place.
export function refreshBoard() {
  api?.refresh()
}

// ---- questions on the board (R13) ----
const AC = { fill: '#faeeda', ink: '#633806', line: '#ba7517' } // the agent's
const tag = (e) => e?.customData?.garnet ?? null
let holderEl = null
let overlayEl = null // the board's panel, which holds the menu and the typing balloon above the editor
let menuEl = null

// Restyles elements by id, as the app's own change.
function patch(ids, fn) {
  replaceScene(elements.map((e) => (ids.has(e.id) ? bump(e, fn(e)) : e)))
}

function toScene(cx, cy) {
  const s = api.getAppState()
  const r = holderEl.getBoundingClientRect()
  return { x: (cx - r.left) / s.zoom.value - s.scrollX, y: (cy - r.top) / s.zoom.value - s.scrollY }
}
// For the manual's lessons (R18): where on screen the last element of a role
// (question, answer, image) is drawn, at its centre; null where there is none.
window.garnetBoardLocate = (role) => {
  const e = live().findLast((x) => (role === 'image' ? x.type === 'image' : tag(x)?.role === role))
  if (!e) return null
  const c = toClient({ x: e.x + (e.width ?? 0) / 2, y: e.y + (e.height ?? 0) / 2 })
  return { x: c.x, y: c.y }
}

function toClient(p) {
  const s = api.getAppState()
  const r = holderEl.getBoundingClientRect()
  return { x: (p.x + s.scrollX) * s.zoom.value + r.left, y: (p.y + s.scrollY) * s.zoom.value + r.top }
}

// The smallest shape under a point, not counting arms.
function hit(p) {
  let best = null
  for (const e of live()) {
    if (tag(e)?.role === 'arm' || tag(e)?.role === 'tip' || e.containerId) continue
    if (p.x >= e.x && p.x <= e.x + e.width && p.y >= e.y && p.y <= e.y + e.height && (!best || e.width * e.height < best.width * best.height)) best = e
  }
  return best
}

// Keeps every balloon's arm on what it points at (R13.4).
let armsQueued = false
function queueArms() {
  if (armsQueued) return
  armsQueued = true
  requestAnimationFrame(() => {
    armsQueued = false
    updateArms()
  })
}
const HANDLE = 12 // the tip's handle, a small dot the person drags
const placed = new Map() // handle id -> where the app last put it
function updateArms() {
  const byId = new Map(live().map((e) => [e.id, e]))
  // A question or answer the person deleted takes its whole exchange with it
  // (R13.5).
  const orphans = new Set()
  for (const e of live()) {
    const g = tag(e)
    if (g?.role === 'arm' && !byId.has(g.of)) orphans.add(g.exchange)
    if (g?.role === 'link' && !(byId.has(e.startBinding?.elementId) && byId.has(e.endBinding?.elementId))) orphans.add(g.exchange)
  }
  if (orphans.size) {
    for (const x of orphans) removeExchange(x)
    return
  }
  const changes = new Map()
  const retarget = new Map()
  for (const b of live()) {
    const g = tag(b)
    if (g?.role !== 'question') continue
    const handle = byId.get(`${b.id}-tip`)
    let tip = g.tip
    // The person dragged the tip's handle: the arm points where they left it,
    // at the shape under it, if any.
    const last = handle && placed.get(handle.id)
    if (handle && last && (Math.abs(handle.x - last.x) > 0.5 || Math.abs(handle.y - last.y) > 0.5)) {
      const p = { x: handle.x + HANDLE / 2, y: handle.y + HANDLE / 2 }
      let under = null
      for (const e of live()) {
        if (tag(e)?.exchange === g.exchange && !tag(e)?.follows || e.containerId || e.id === handle.id) continue
        if (p.x >= e.x && p.x <= e.x + e.width && p.y >= e.y && p.y <= e.y + e.height && (!under || e.width * e.height < under.width * under.height)) under = e
      }
      tip = under ? { target: under.id, fx: (p.x - under.x) / (under.width || 1), fy: (p.y - under.y) / (under.height || 1) } : { x: p.x, y: p.y }
      retarget.set(b.id, tip)
      placed.set(handle.id, { x: handle.x, y: handle.y })
    }
    const target = tip.target ? byId.get(tip.target) : null
    const at = tipOf(tip, target, b)
    const geo = armGeometry(b, at)
    for (const [suffix, pts] of [['wedge', geo?.wedge], ['sides', geo?.sides]]) {
      const arm = byId.get(`${b.id}-${suffix}`)
      if (!arm) continue
      const want = pts ? asLine(pts) : { x: b.x, y: b.y, points: [[0, 0], [0, 0]], width: 0, height: 0 }
      const same = Math.abs(arm.x - want.x) < 0.5 && Math.abs(arm.y - want.y) < 0.5 && JSON.stringify(arm.points.map((q) => q.map(Math.round))) === JSON.stringify(want.points.map((q) => q.map(Math.round)))
      if (!same) changes.set(arm.id, want)
    }
    if (handle && !retarget.has(b.id)) {
      const want = { x: at.x - HANDLE / 2, y: at.y - HANDLE / 2 }
      if (Math.abs(handle.x - want.x) > 0.5 || Math.abs(handle.y - want.y) > 0.5) changes.set(handle.id, want)
      placed.set(handle.id, want)
    }
  }
  for (const [bid, tip] of retarget) {
    const b = byId.get(bid)
    changes.set(bid, { customData: { garnet: { ...tag(b), tip } } })
  }
  if (changes.size) patch(new Set(changes.keys()), (e) => changes.get(e.id))
  if (retarget.size) queueArms()
}

function hideMenu() {
  if (menuEl) menuEl.hidden = true
}
function showMenu(ev, items) {
  menuEl.replaceChildren(
    ...items.map(([label, fn]) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      // Named for the manual's lessons (R18), as in session.js.
      b.dataset.ui = `board-menu-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
      b.addEventListener('click', () => {
        hideMenu()
        fn()
      })
      return b
    }),
  )
  const r = overlayEl.getBoundingClientRect()
  menuEl.style.left = `${ev.clientX - r.left}px`
  menuEl.style.top = `${ev.clientY - r.top}px`
  menuEl.hidden = false
}

// The right-click menu: Remove this exchange on any piece of an exchange
// already on the board (no question is added any more); "More…" opens the editor's own menu.
function onContextMenu(ev) {
  if (ev.garnetPass || !api) return
  ev.preventDefault()
  ev.stopPropagation()
  const p = toScene(ev.clientX, ev.clientY)
  const target = hit(p)
  const g = tag(target)
  const items = []
  if (g?.exchange) items.push(['Remove this exchange', () => removeExchange(g.exchange)])
  items.push([
    'More…',
    () => {
      const again = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ev.clientX, clientY: ev.clientY, button: 2 })
      again.garnetPass = true
      ev.target.dispatchEvent(again)
    },
  ])
  showMenu(ev, items)
}

// Places the agent's answers as notes joined to their questions (R13.3).
function placeAnswers(state) {
  if (!api) return
  for (const q of state.questions ?? []) {
    if (q.status !== 'answered' || !q.answer) continue
    if (live().some((e) => tag(e)?.role === 'answer' && tag(e).qid === q.id)) continue
    const b = live().find((e) => tag(e)?.role === 'question' && tag(e).qid === q.id)
    if (!b) continue
    const nid = `a-${q.id}`
    applyRequest({ add: [{ id: nid, kind: 'rectangle', text: `Claude: ${q.answer}`, x: b.x + 40, y: b.y + b.height + 40, width: 260, height: 70 }, { kind: 'line', from: b.id, to: nid }] }, { fit: false })
    const link = live().find((e) => e.type === 'line' && e.startBinding?.elementId === b.id && e.endBinding?.elementId === nid)
    const note = live().find((e) => e.id === nid)
    const textId = (note?.boundElements ?? []).find((x) => x.type === 'text')?.id
    patch(new Set([nid, link?.id, textId].filter(Boolean)), (e) =>
      e.id === nid
        ? { strokeColor: AC.line, backgroundColor: AC.fill, fillStyle: 'solid', strokeWidth: 2, customData: { garnet: { role: 'answer', qid: q.id, exchange: q.exchange } } }
        : e.id === textId
          ? { strokeColor: AC.ink, customData: { garnet: { role: 'answer-text', exchange: q.exchange } } }
          : { strokeColor: AC.line, strokeWidth: 2, customData: { garnet: { role: 'link', exchange: q.exchange } } },
    )
  }
}

// Removes every balloon, answer and link of an exchange at once (R13.5).
function removeExchange(exchange, { byAgent = false } = {}) {
  const gone = new Set(live().filter((e) => tag(e)?.exchange === exchange).map((e) => e.id))
  for (const e of live()) if (e.containerId && gone.has(e.containerId)) gone.add(e.id)
  if (!gone.size) return 0
  replaceScene(elements.map((e) => (gone.has(e.id) ? bump(e, { isDeleted: true }) : e)))
  setState({ questions: (boardState.questions ?? []).filter((q) => q.exchange !== exchange) })
  if (!byAgent) setStatus('Exchange removed.')
  return gone.size
}

export async function mountBoard(container) {
  const info = await window.garnet.board.open()
  // The header: the Fit control, the line pointing to Koinographa, and the path of this board's rendition.
  const head = document.createElement('div')
  head.className = 'board-head'
  const paths = document.createElement('span')
  paths.className = 'board-paths mono'
  paths.textContent = info.inheritedFrom ? `Continued from session ${info.inheritedFrom.slice(0, 8)} · ${info.paths.rendition}` : `${info.paths.rendition}`
  paths.title = 'This board’s rendition, as it was last written.'
  statusEl = document.createElement('span')
  statusEl.className = 'board-status'
  // Fit: zooms and scrolls so that the whole drawing is in view.
  const fit = document.createElement('button')
  fit.type = 'button'
  fit.className = 'board-fit'
  fit.dataset.ui = 'board-fit'
  fit.textContent = 'Fit'
  fit.title = 'Zoom to fit the whole board (Shift+1)'
  fit.addEventListener('click', () => api?.scrollToContent(undefined, { fitToContent: true, animate: true }))
  const signals = document.createElement('span')
  signals.className = 'board-signals'
  signals.append(fit)
  const koino = document.createElement('span')
  koino.className = 'board-koinographa muted'
  koino.dataset.ui = 'board-koinographa'
  koino.textContent = 'Boards are now Koinographa’s. This board is kept here as it was; agents no longer read or change it, and nothing on it is sent to them.'
  koino.title = koino.textContent
  head.append(signals, koino, paths, statusEl)
  showState(info.state ?? boardState)
  window.garnet.board.onState(showState)
  const holder = document.createElement('div')
  holder.className = 'board-canvas'
  holder.dataset.ui = 'board-canvas'
  holderEl = holder
  overlayEl = container
  container.style.position = 'relative'
  menuEl = document.createElement('div')
  menuEl.className = 'board-menu'
  menuEl.hidden = true
  holder.addEventListener('contextmenu', onContextMenu, true)
  container.addEventListener('pointerdown', (e) => !menuEl.contains(e.target) && hideMenu(), true)
  container.replaceChildren(head, holder, menuEl)

  elements = info.scene?.elements ? restoreElements(info.scene.elements, null) : []
  initialFiles = info.scene?.files ?? {}
  const convert = info.scene && (info.scene.style !== 'plain' || elements.some(offStyle))
  // A change of face changes the text's measured size, so it is remeasured.
  if (convert) elements = restoreElements(straighten(toPlain(elements)), null, { refreshDimensions: true })
  savedVersion = convert ? -1 : getSceneVersion(elements)

  window.garnet.board.onExternal((incoming) => mergeExternal(incoming))

  createRoot(holder).render(
    React.createElement(Excalidraw, {
      excalidrawAPI: (a) => {
        const first = !api
        api = a
        if (first) {
          window.garnet.board.ready()
          queueMicrotask(() => placeAnswers(boardState))
          // Arms left by an exchange deleted before this version are cleared.
          queueArms()
        }
        if (first && convert) scheduleSave()
      },
      initialData: { elements, files: initialFiles, appState: { theme: 'dark', viewBackgroundColor: GROUND, ...PLAIN_APP_STATE }, scrollToContent: true },
      theme: 'dark',
      onChange: (els) => {
        elements = els
        // Pasted elements may come in another style; they are given the board's.
        if (els.some((e) => !e.isDeleted && offStyle(e))) queueMicrotask(() => replaceScene(restoreElements(straighten(elements), null, { refreshDimensions: true })))
        queueArms()
        scheduleSave()
      },
      // The board's own controls: no style choices beyond colour, stroke and edges.
      UIOptions: { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, toggleTheme: false }, tools: { image: true } },
    }),
  )
}
