/**
 * mini-radar.js - Overlays separados para entidades y logs inyectados.
 */

const { ipcRenderer } = require('electron')

const RADAR_KEYS = new Set(['entity_snapshot'])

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

function getRelationColor(entity) {
  if (!entity || typeof entity !== 'object') return '#e7eef5'

  if (entity.isHostile === true || Number(entity.relationState) === 2) return '#f87171'
  if (entity.isNeutral === true || Number(entity.relationState) === 1) return '#facc15'
  if (entity.isFriendly === true || Number(entity.relationState) === 0) return '#4ade80'

  return '#e7eef5'
}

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
        relationState: typeof entity.relationState === 'number' ? entity.relationState : null,
        isHostile: entity.isHostile === true,
        isNeutral: entity.isNeutral === true,
        isFriendly: entity.isFriendly === true,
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
    contactRows.innerHTML = '<div style="padding:12px 14px;color:#8fa6b8;font-size:12px;">No entities yet</div>'
    return
  }

  contactRows.innerHTML = entries.map(function (entry) {
    var safeName = escapeHtml((entry.name || '(no name)') + ' (' + entry.id + ')')
    var color = getRelationColor(entry)
    return [
      '<div style="padding:9px 14px;border-top:1px solid rgba(255,255,255,0.05);font-size:12px;line-height:1.2;">',
      '<div style="color:', color, ';overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;">', safeName, '</div>',
      '</div>',
    ].join('')
  }).join('')
}

function renderCommandList() {
  if (!commandRows) return

  if (commandEntries.length === 0) {
    commandRows.innerHTML = '<div style="padding:10px 12px;color:#8fa6b8;font-size:11px;">Waiting for injected commands...</div>'
    return
  }

  commandRows.innerHTML = commandEntries.map(function (entry) {
    var meta = escapeHtml(entry.ts + '  ' + entry.method)
    var args = escapeHtml(entry.argsText || '[]')
    var result = escapeHtml(entry.resultText || '')
    var color = entry.ok ? '#86efac' : '#fca5a5'

    return [
      '<div style="padding:8px 12px;border-top:1px solid rgba(255,255,255,0.05);font-size:11px;line-height:1.35;">',
      '<div style="color:#dbe7f3;font-weight:bold;">', meta, '</div>',
      '<div style="color:#8fa6b8;white-space:pre-wrap;word-break:break-word;">', args, '</div>',
      '<div style="color:', color, ';white-space:pre-wrap;word-break:break-word;">', result, '</div>',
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
  var wrapper = document.createElement('div')
  entityWrapper = wrapper
  wrapper.id = 'zp-entities-panel'
  wrapper.style.cssText = [
    'position:fixed',
    'bottom:8px',
    'right:8px',
    'z-index:999999',
    'font-family:JetBrains Mono,Consolas,monospace',
    'user-select:none',
    'width:' + entityPanelWidth + 'px',
    'min-width:260px',
    'height:360px',
    'resize:horizontal',
    'overflow:auto',
  ].join(';')

  var toggleBtn = document.createElement('div')
  entityToggleBtn = toggleBtn
  toggleBtn.textContent = '\u25BC RADAR'
  updateToggleStyle(toggleBtn, entityPanelOpen)
  makeDraggable(wrapper, toggleBtn)

  var body = document.createElement('div')
  entityBody = body
  body.style.cssText = [
    'display:block',
    'height:100%',
    'background:rgba(7,16,27,0.96)',
    'border:1px solid rgba(255,255,255,0.1)',
    'border-top:none',
    'border-radius:0 0 4px 4px',
    'overflow:auto',
    'box-shadow:0 10px 30px rgba(0,0,0,0.35)',
  ].join(';')

  var listHead = document.createElement('div')
  listHead.style.cssText = [
    'padding:10px 14px',
    'background:rgba(24,40,56,0.95)',
    'color:#86efac',
    'font-size:11px',
    'font-weight:bold',
    'letter-spacing:0.08em',
    'text-transform:uppercase',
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
  var wrapper = document.createElement('div')
  logWrapper = wrapper
  wrapper.id = 'zp-command-panel'
  wrapper.style.cssText = [
    'position:fixed',
    'bottom:8px',
    'right:' + (entityPanelWidth + 28) + 'px',
    'z-index:999999',
    'font-family:JetBrains Mono,Consolas,monospace',
    'user-select:none',
    'width:' + logPanelWidth + 'px',
    'min-width:300px',
    'height:420px',
    'resize:horizontal',
    'overflow:auto',
  ].join(';')

  var toggleBtn = document.createElement('div')
  logToggleBtn = toggleBtn
  toggleBtn.textContent = '\u25BC LOGS'
  updateToggleStyle(toggleBtn, logPanelOpen)
  makeDraggable(wrapper, toggleBtn)

  var body = document.createElement('div')
  logBody = body
  body.style.cssText = [
    'display:block',
    'height:100%',
    'background:rgba(6,12,20,0.96)',
    'border:1px solid rgba(255,255,255,0.1)',
    'border-top:none',
    'border-radius:0 0 4px 4px',
    'overflow:auto',
    'box-shadow:0 10px 30px rgba(0,0,0,0.35)',
  ].join(';')

  var commandHead = document.createElement('div')
  commandHead.style.cssText = [
    'padding:10px 12px',
    'background:rgba(18,28,40,0.95)',
    'color:#fca5a5',
    'font-size:11px',
    'font-weight:bold',
    'letter-spacing:0.08em',
    'text-transform:uppercase',
  ].join(';')
  commandHead.innerHTML = '<div>Injected Commands</div>'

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
    'display:block',
    'width:100%',
    'background:#000',
    'color:#ef4444',
    'font-size:10px',
    'font-weight:bold',
    'padding:6px 12px',
    'cursor:grab',
    'letter-spacing:1px',
    'touch-action:none',
    'border:1px solid rgba(255,255,255,0.1)',
    isOpen ? 'border-bottom:none' : '',
    isOpen ? 'border-radius:4px 4px 0 0' : 'border-radius:4px',
    'text-align:right',
    'box-sizing:border-box',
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
    entityBody.style.display = entityPanelOpen ? 'block' : 'none'
  }
  if (entityToggleBtn) {
    entityToggleBtn.textContent = entityPanelOpen ? '\u25BC RADAR' : '\u25B2 RADAR'
    updateToggleStyle(entityToggleBtn, entityPanelOpen)
  }
}

function setLogPanelOpen(nextOpen) {
  logPanelOpen = !!nextOpen
  if (logBody) {
    logBody.style.display = logPanelOpen ? 'block' : 'none'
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
