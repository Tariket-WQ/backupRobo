/**
 * mini-radar.js - Overlays separados para entidades y logs inyectados.
 * Estilo alinhado ao tema dark do launcher (Tailwind/shadcn) — mesmo vocabulário que game-navigation-overlay.js.
 */

const { ipcRenderer } = require('electron')

var FONT_UI = 'system-ui, "Segoe UI", Roboto, sans-serif'
var FONT_MONO = 'ui-monospace, Consolas, "Courier New", monospace'

var C = {
  border: 'hsl(132 22% 96% / 0.14)',
  card: 'hsl(136 22% 11% / 0.55)',
  chrome: 'hsl(136 22% 9% / 0.58)',
  subBar: 'hsl(136 20% 8% / 0.5)',
  muted: 'hsl(132 8% 58%)',
  fg: 'hsl(132 12% 94%)',
  emerald: 'hsl(132 12% 88%)',
  ok: 'hsl(132 75% 62%)',
  err: 'hsl(0 56% 58%)',
  rowLine: 'hsl(132 25% 98% / 0.09)',
  shadow: '0 12px 32px rgba(0,0,0,0.28)',
  glassBlur: 'blur(16px) saturate(1.25)',
}

/** Mesma aparência do shadcn ScrollArea (thumb bg-border, w-2.5). Injeta no <head> da página do jogo. */
var miniRadarScrollbarCssDone = false
function ensureMiniRadarScrollbarStyles() {
  if (miniRadarScrollbarCssDone || typeof document === 'undefined') return
  if (document.getElementById('zp-mini-radar-scrollbar-style')) {
    miniRadarScrollbarCssDone = true
    return
  }
  var style = document.createElement('style')
  style.id = 'zp-mini-radar-scrollbar-style'
  style.textContent = [
    '/* zp mini-radar: mirror src/components/ui/scroll-area.tsx (vertical bar ~10px, thumb = theme border) */',
    '.zp-mini-radar-scroll{scrollbar-width:thin;scrollbar-color:hsl(136 14% 38% / 0.5) transparent;}',
    '.zp-mini-radar-scroll::-webkit-scrollbar{width:10px;height:10px;}',
    '.zp-mini-radar-scroll::-webkit-scrollbar-track{background:transparent;}',
    '.zp-mini-radar-scroll::-webkit-scrollbar-thumb{',
    'background-color:hsl(132 22% 96% / 0.22);',
    'border-radius:9999px;',
    'border:2px solid transparent;',
    'background-clip:content-box;',
    '}',
    '.zp-mini-radar-scroll::-webkit-scrollbar-thumb:hover{background-color:hsl(132 22% 96% / 0.32);}',
    '.zp-mini-radar-scroll::-webkit-scrollbar-corner{background:transparent;}',
  ].join('')
  document.head.appendChild(style)
  miniRadarScrollbarCssDone = true
}

const RADAR_KEYS = new Set(['entity_snapshot'])

var ENTITY_PANEL_HEIGHT_PX = 360
var LOG_PANEL_HEIGHT_PX = 420

var entityPanelOpen = true
var logPanelOpen = true
var entityPanelWidth = 320
var logPanelWidth = 360
var contactRows = null
var commandRows = null
var entityWrapper = null
var logWrapper = null
var entityToggleBtn = null
var logToggleBtn = null
var entityBody = null
var logBody = null
var contactsById = new Map()
var commandEntries = []
var maxCommandEntries = 24

function parseEntitySnapshotPayload(payload) {
  var parsed = payload

  if (typeof payload === 'string') {
    var trimmed = payload.trim()
    var jsonStart = trimmed.indexOf('{')
    if (jsonStart < 0) return []

    try {
      parsed = JSON.parse(trimmed.slice(jsonStart))
    } catch (_) {
      return []
    }
  }

  if (!parsed || parsed.type !== 'entity_snapshot' || !Array.isArray(parsed.entities)) {
    return []
  }

  return parsed.entities
    .map(function (entity) {
      if (!entity || entity.objectId == null) return null
      return {
        name: entity.displayName || '',
        id: String(entity.objectId),
      }
    })
    .filter(Boolean)
}

function renderContactList() {
  if (!contactRows) return

  var entries = Array.from(contactsById.values()).sort(function (a, b) {
    return (a.name || '').localeCompare(b.name || '')
  })

  if (entries.length === 0) {
    contactRows.innerHTML =
      '<div style="padding:14px 16px;color:' +
      C.muted +
      ';font-family:' +
      FONT_UI +
      ';font-size:12px;line-height:1.45;">No entities yet</div>'
    return
  }

  contactRows.innerHTML = entries.map(function (entry) {
    var safeName = escapeHtml((entry.name || '(no name)') + ' (' + entry.id + ')')
    return [
      '<div style="padding:10px 16px;border-top:1px solid ',
      C.rowLine,
      ';font-family:',
      FONT_MONO,
      ';font-size:12px;line-height:1.3;">',
      '<div style="color:',
      C.fg,
      ';overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">',
      safeName,
      '</div>',
      '</div>',
    ].join('')
  }).join('')
}

function renderCommandList() {
  if (!commandRows) return

  if (commandEntries.length === 0) {
    commandRows.innerHTML =
      '<div style="padding:14px 16px;color:' +
      C.muted +
      ';font-family:' +
      FONT_UI +
      ';font-size:12px;line-height:1.45;">Waiting for injected commands…</div>'
    return
  }

  commandRows.innerHTML = commandEntries.map(function (entry) {
    var meta = escapeHtml(entry.ts + '  ' + entry.method)
    var args = escapeHtml(entry.argsText || '[]')
    var result = escapeHtml(entry.resultText || '')
    var color = entry.ok ? C.ok : C.err

    return [
      '<div style="padding:10px 16px;border-top:1px solid ',
      C.rowLine,
      ';font-family:',
      FONT_MONO,
      ';font-size:11px;line-height:1.4;">',
      '<div style="color:',
      C.fg,
      ';font-weight:600;">',
      meta,
      '</div>',
      '<div style="color:',
      C.muted,
      ';white-space:pre-wrap;word-break:break-word;margin-top:4px;">',
      args,
      '</div>',
      '<div style="color:',
      color,
      ';white-space:pre-wrap;word-break:break-word;margin-top:4px;">',
      result,
      '</div>',
      '</div>',
    ].join('')
  }).join('')
}

function applyRadarLog(key, payload) {
  if (!RADAR_KEYS.has(key)) return

  if (key === 'entity_snapshot') {
    var snapshotEntities = parseEntitySnapshotPayload(payload)
    contactsById = new Map()
    for (var i = 0; i < snapshotEntities.length; i++) {
      contactsById.set(snapshotEntities[i].id, snapshotEntities[i])
    }
    renderContactList()
  }
}

function addCommandEntry(payload) {
  if (!payload || !payload.method) return

  commandEntries.unshift({
    ts: payload.tsLabel || new Date().toLocaleTimeString(),
    method: String(payload.method),
    argsText: stringifyShort(payload.args),
    resultText: stringifyShort(payload.result),
    ok: !payload.error,
  })

  if (commandEntries.length > maxCommandEntries) {
    commandEntries = commandEntries.slice(0, maxCommandEntries)
  }

  renderCommandList()
}

function hookLauncherBridge() {
  if (!window.__launcher || typeof window.__launcher.send !== 'function') return
  if (window.__launcher.__miniRadarHooked) return

  var originalSend = window.__launcher.send
  window.__launcher.send = function (key, data) {
    try {
      applyRadarLog(key, data)
    } catch (_) {}
    return originalSend.apply(this, arguments)
  }
  window.__launcher.__miniRadarHooked = true
}

function hookMainEvents() {
  if (hookMainEvents._installed) return
  hookMainEvents._installed = true

  try {
    ipcRenderer.on('radar:overlay-log', function (_, payload) {
      if (!payload || !payload.key) return
      applyRadarLog(payload.key, payload.data)
    })

    ipcRenderer.on('command:overlay-log', function (_, payload) {
      addCommandEntry(payload)
    })
  } catch (_) {}
}

function createEntitiesOverlay() {
  ensureMiniRadarScrollbarStyles()
  var wrapper = document.createElement('div')
  entityWrapper = wrapper
  wrapper.id = 'zp-entities-panel'
  wrapper.style.cssText = [
    'position:fixed',
    'bottom:8px',
    'right:8px',
    'z-index:999999',
    'font-family:' + FONT_UI,
    '-webkit-font-smoothing:antialiased',
    'user-select:none',
    'display:flex',
    'flex-direction:column',
    'box-sizing:border-box',
    'width:' + entityPanelWidth + 'px',
    'min-width:260px',
    'height:' + ENTITY_PANEL_HEIGHT_PX + 'px',
    'resize:horizontal',
    'overflow:hidden',
  ].join(';')

  var toggleBtn = document.createElement('div')
  entityToggleBtn = toggleBtn
  toggleBtn.textContent = '\u25BC RADAR'
  updateToggleStyle(toggleBtn, entityPanelOpen)
  makeDraggable(wrapper, toggleBtn)

  var body = document.createElement('div')
  entityBody = body
  body.className = 'zp-mini-radar-scroll'
  body.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'flex:1',
    'min-height:0',
    'min-width:0',
    'background:' + C.card,
    'border:1px solid ' + C.border,
    'border-top:none',
    'border-radius:0 0 12px 12px',
    'overflow:auto',
    '-webkit-backdrop-filter:' + C.glassBlur,
    'backdrop-filter:' + C.glassBlur,
    'box-shadow:' + C.shadow,
  ].join(';')

  var listHead = document.createElement('div')
  listHead.style.cssText = [
    'padding:8px 16px',
    'background:' + C.subBar,
    'color:' + C.emerald,
    'font-size:10px',
    'font-weight:600',
    'letter-spacing:0.1em',
    'text-transform:uppercase',
    'border-bottom:1px solid ' + C.rowLine,
  ].join(';')
  listHead.innerHTML = '<div>Name (ID)</div>'

  contactRows = document.createElement('div')
  renderContactList()

  toggleBtn.onclick = function () {
    if (toggleBtn.__dragMoved) {
      toggleBtn.__dragMoved = false
      return
    }
    setEntityPanelOpen(!entityPanelOpen)
  }

  body.appendChild(listHead)
  body.appendChild(contactRows)
  wrapper.appendChild(toggleBtn)
  wrapper.appendChild(body)
  document.body.appendChild(wrapper)
}

function createCommandOverlay() {
  ensureMiniRadarScrollbarStyles()
  var wrapper = document.createElement('div')
  logWrapper = wrapper
  wrapper.id = 'zp-command-panel'
  wrapper.style.cssText = [
    'position:fixed',
    'bottom:8px',
    'right:' + (entityPanelWidth + 28) + 'px',
    'z-index:999999',
    'font-family:' + FONT_UI,
    '-webkit-font-smoothing:antialiased',
    'user-select:none',
    'display:flex',
    'flex-direction:column',
    'box-sizing:border-box',
    'width:' + logPanelWidth + 'px',
    'min-width:300px',
    'height:' + LOG_PANEL_HEIGHT_PX + 'px',
    'resize:horizontal',
    'overflow:hidden',
  ].join(';')

  var toggleBtn = document.createElement('div')
  logToggleBtn = toggleBtn
  toggleBtn.textContent = '\u25BC LOGS'
  updateToggleStyle(toggleBtn, logPanelOpen)
  makeDraggable(wrapper, toggleBtn)

  var body = document.createElement('div')
  logBody = body
  body.className = 'zp-mini-radar-scroll'
  body.style.cssText = [
    'display:flex',
    'flex-direction:column',
    'flex:1',
    'min-height:0',
    'min-width:0',
    'background:' + C.card,
    'border:1px solid ' + C.border,
    'border-top:none',
    'border-radius:0 0 12px 12px',
    'overflow:auto',
    '-webkit-backdrop-filter:' + C.glassBlur,
    'backdrop-filter:' + C.glassBlur,
    'box-shadow:' + C.shadow,
  ].join(';')

  var commandHead = document.createElement('div')
  commandHead.style.cssText = [
    'padding:8px 16px',
    'background:' + C.subBar,
    'color:' + C.muted,
    'font-size:10px',
    'font-weight:600',
    'letter-spacing:0.1em',
    'text-transform:uppercase',
    'border-bottom:1px solid ' + C.rowLine,
  ].join(';')
  commandHead.innerHTML = '<div>Injected commands</div>'

  commandRows = document.createElement('div')
  renderCommandList()

  toggleBtn.onclick = function () {
    if (toggleBtn.__dragMoved) {
      toggleBtn.__dragMoved = false
      return
    }
    setLogPanelOpen(!logPanelOpen)
  }

  body.appendChild(commandHead)
  body.appendChild(commandRows)
  wrapper.appendChild(toggleBtn)
  wrapper.appendChild(body)
  document.body.appendChild(wrapper)
}

function updateToggleStyle(btn, isOpen) {
  btn.style.cssText = [
    'position:relative',
    'display:flex',
    'align-items:center',
    'justify-content:flex-end',
    'gap:8px',
    'flex-shrink:0',
    'width:100%',
    'box-sizing:border-box',
    'background:' + C.chrome,
    'color:' + C.fg,
    'font-family:' + FONT_UI,
    'font-size:11px',
    'font-weight:600',
    'letter-spacing:0.06em',
    'text-transform:uppercase',
    'padding:10px 14px',
    'cursor:grab',
    'touch-action:none',
    'pointer-events:auto',
    '-webkit-backdrop-filter:' + C.glassBlur,
    'backdrop-filter:' + C.glassBlur,
    'border:1px solid ' + C.border,
    isOpen ? 'border-bottom:none' : '',
    isOpen ? 'border-radius:12px 12px 0 0' : 'border-radius:12px',
    'box-shadow:' + (isOpen ? 'none' : C.shadow),
  ].filter(Boolean).join(';')
}

function makeDraggable(panelEl, handleEl) {
  if (!panelEl || !handleEl) return

  var dragState = null
  var moved = false

  handleEl.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return

    var rect = panelEl.getBoundingClientRect()
    panelEl.style.left = rect.left + 'px'
    panelEl.style.top = rect.top + 'px'
    panelEl.style.right = 'auto'
    panelEl.style.bottom = 'auto'

    dragState = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY,
    }
    moved = false

    try {
      handleEl.setPointerCapture(event.pointerId)
    } catch (_) {}
    event.preventDefault()
  })

  handleEl.addEventListener('pointermove', function (event) {
    if (!dragState) return
    if (!moved) {
      var dx = Math.abs(event.clientX - dragState.startX)
      var dy = Math.abs(event.clientY - dragState.startY)
      if (dx < 4 && dy < 4) return
      moved = true
      handleEl.__dragMoved = true
    }
    panelEl.style.left = Math.max(0, event.clientX - dragState.offsetX) + 'px'
    panelEl.style.top = Math.max(0, event.clientY - dragState.offsetY) + 'px'
  })

  function stopDrag(event) {
    if (!dragState) return
    dragState = null
    try {
      handleEl.releasePointerCapture(event.pointerId)
    } catch (_) {}
  }

  handleEl.addEventListener('pointerup', stopDrag)
  handleEl.addEventListener('pointercancel', stopDrag)

  handleEl.addEventListener('click', function (event) {
    if (moved) {
      event.preventDefault()
      event.stopPropagation()
    }
  }, true)
}

function setEntityPanelOpen(nextOpen) {
  entityPanelOpen = !!nextOpen
  if (entityBody) {
    entityBody.style.display = entityPanelOpen ? 'flex' : 'none'
  }
  if (entityWrapper) {
    entityWrapper.style.height = entityPanelOpen ? ENTITY_PANEL_HEIGHT_PX + 'px' : 'auto'
    entityWrapper.style.pointerEvents = entityPanelOpen ? 'auto' : 'none'
  }
  if (entityToggleBtn) {
    entityToggleBtn.textContent = entityPanelOpen ? '\u25BC RADAR' : '\u25B2 RADAR'
    updateToggleStyle(entityToggleBtn, entityPanelOpen)
  }
}

function setLogPanelOpen(nextOpen) {
  logPanelOpen = !!nextOpen
  if (logBody) {
    logBody.style.display = logPanelOpen ? 'flex' : 'none'
  }
  if (logWrapper) {
    logWrapper.style.height = logPanelOpen ? LOG_PANEL_HEIGHT_PX + 'px' : 'auto'
    logWrapper.style.pointerEvents = logPanelOpen ? 'auto' : 'none'
  }
  if (logToggleBtn) {
    logToggleBtn.textContent = logPanelOpen ? '\u25BC LOGS' : '\u25B2 LOGS'
    updateToggleStyle(logToggleBtn, logPanelOpen)
  }
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function stringifyShort(value) {
  if (value == null) return ''
  try {
    var text = typeof value === 'string' ? value : JSON.stringify(value)
    return text.length > 400 ? text.slice(0, 397) + '...' : text
  } catch (_) {
    return String(value)
  }
}

function init() {
  hookLauncherBridge()
  hookMainEvents()

  try {
    window.addEventListener('zp:entities-toggle', function () {
      setEntityPanelOpen(!entityPanelOpen)
    })
    window.addEventListener('zp:logs-toggle', function () {
      setLogPanelOpen(!logPanelOpen)
    })
  } catch (_) {}

  function boot() {
    if (!document.getElementById('zp-entities-panel')) createEntitiesOverlay()
    if (!document.getElementById('zp-command-panel')) createCommandOverlay()
    setEntityPanelOpen(entityPanelOpen)
    setLogPanelOpen(logPanelOpen)
  }

  if (document.readyState === 'complete') {
    boot()
  } else {
    window.addEventListener('load', function () {
      setTimeout(function () {
        hookLauncherBridge()
        hookMainEvents()
        boot()
      }, 2000)
    })
  }
}

module.exports = { init }
