const { ipcRenderer } = require('electron')

var rootEl = null
var statusEl = null
var listEl = null
var toggleEl = null
var refreshBtn = null
var keepAliveTimer = null
var pollTimer = null
var overlayOpen = false
var latestState = {
  active: false,
  invasions: [],
  updatedAt: null,
}

function buildRoot() {
  var wrapper = document.createElement('section')
  wrapper.id = 'zp-game-invasions'
  wrapper.style.cssText = [
    'position:fixed',
    'top:54px',
    'left:8px',
    'z-index:999997',
    'width:min(380px, calc(100vw - 16px))',
    'font-family:JetBrains Mono,Consolas,monospace',
    'user-select:none',
  ].join(';')

  var card = document.createElement('div')
  card.style.cssText = [
    'border:1px solid rgba(104,138,162,0.55)',
    'background:rgba(10,18,27,0.94)',
    'box-shadow:0 16px 34px rgba(0,0,0,0.38)',
    'backdrop-filter:blur(10px)',
    'padding:12px',
  ].join(';')

  var head = document.createElement('div')
  head.style.cssText = [
    'display:flex',
    'justify-content:space-between',
    'align-items:flex-start',
    'gap:12px',
  ].join(';')

  var headLeft = document.createElement('div')
  headLeft.innerHTML = '<div style="color:#93c5fd;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;">Invasions</div><div style="color:#eef5fb;font-size:20px;font-weight:bold;">Island Observer</div>'

  var headRight = document.createElement('div')
  headRight.style.cssText = 'display:grid;gap:6px;justify-items:end;'

  toggleEl = document.createElement('button')
  toggleEl.type = 'button'
  toggleEl.textContent = '\u25bc INV'
  toggleEl.style.cssText = [
    'min-height:22px',
    'padding:2px 10px',
    'border:1px solid rgba(255,255,255,0.12)',
    'background:#000',
    'color:#ef4444',
    'font-size:10px',
    'font-weight:bold',
    'cursor:pointer',
    'letter-spacing:1px',
    'font-family:inherit',
  ].join(';')
  toggleEl.addEventListener('click', function () {
    setOpen(!overlayOpen)
  })

  statusEl = document.createElement('div')
  statusEl.style.cssText = [
    'display:grid',
    'gap:4px',
    'text-align:right',
    'color:#9fb4c2',
    'font-size:11px',
    'text-transform:uppercase',
    'letter-spacing:0.05em',
  ].join(';')
  statusEl.textContent = 'inactive'

  headRight.appendChild(toggleEl)
  headRight.appendChild(statusEl)
  head.appendChild(headLeft)
  head.appendChild(headRight)

  var actions = document.createElement('div')
  actions.style.cssText = 'display:flex;gap:8px;margin-top:12px;'

  refreshBtn = document.createElement('button')
  refreshBtn.type = 'button'
  refreshBtn.textContent = 'Refresh'
  refreshBtn.style.cssText = buttonStyle('#21445a', '#3b6a84')
  refreshBtn.addEventListener('click', function () {
    requestRefresh()
  })

  actions.appendChild(refreshBtn)

  listEl = document.createElement('div')
  listEl.style.cssText = [
    'display:grid',
    'gap:10px',
    'margin-top:12px',
  ].join(';')

  card.appendChild(head)
  card.appendChild(actions)
  card.appendChild(listEl)
  wrapper.appendChild(card)

  return wrapper
}

function buttonStyle(background, borderColor) {
  return [
    'min-height:34px',
    'padding:8px 10px',
    'border:1px solid ' + borderColor,
    'background:' + background,
    'color:#e5eef6',
    'cursor:pointer',
    'font-family:inherit',
  ].join(';')
}

function render() {
  if (!statusEl || !listEl) return

  var state = latestState || { active: false, invasions: [] }
  var updatedAtLabel = state.updatedAt ? new Date(state.updatedAt).toLocaleTimeString() : '--'
  statusEl.innerHTML = '<span>' + escapeHtml(state.active ? 'active' : 'inactive') + '</span><span>' + escapeHtml(updatedAtLabel) + '</span>'

  var invasions = Array.isArray(state.invasions) ? state.invasions : []
  if (invasions.length === 0) {
    listEl.innerHTML = '<div style="padding:12px;border:1px solid rgba(255,255,255,0.06);background:rgba(12,20,29,0.95);color:#8fa6b8;font-size:12px;">No invasion data yet. Press Refresh.</div>'
    return
  }

  listEl.innerHTML = ''
  for (var i = 0; i < invasions.length; i++) {
    listEl.appendChild(buildInvasionCard(invasions[i], state.active))
  }
}

function buildInvasionCard(entry, active) {
  var card = document.createElement('div')
  card.style.cssText = [
    'border:1px solid rgba(255,255,255,0.08)',
    'background:rgba(12,20,29,0.95)',
    'padding:10px 12px',
  ].join(';')

  var titleRow = document.createElement('div')
  titleRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:10px;'

  var title = document.createElement('div')
  var stateLabel = String(entry.guildIslandStateLabel || 'UNKNOWN')
  var isUnderAttack = stateLabel === 'STATUS_UNDER_ATTACK' || stateLabel === 'STATUS_ATTACKED_BY_GUILD'
  var isClosed = stateLabel === 'STATUS_ATTACK_LOCK'
  var isOpen = stateLabel === 'STATUS_NONE'
  var displayLabel = isUnderAttack
    ? 'UNDER ATTACK'
    : (isClosed ? 'STATUS CLOSED' : (isOpen ? 'OPEN' : stateLabel))
  var stateStyle = (isUnderAttack || isClosed)
    ? 'color:#ef4444;font-size:11px;font-weight:bold;text-transform:uppercase;'
    : (isOpen
      ? 'color:#22c55e;font-size:11px;font-weight:bold;text-transform:uppercase;'
    : 'color:#8fb0ca;font-size:11px;text-transform:uppercase;'
    )

  title.innerHTML = '<div style="color:#eef5fb;font-weight:bold;font-size:14px;">' +
    escapeHtml(entry.islandName || ('Difficult ' + String(entry.difficultId || '-'))) +
    '</div><div style="' + stateStyle + '">' +
    escapeHtml(displayLabel) +
    '</div>'

  var goBtn = document.createElement('button')
  goBtn.type = 'button'
  goBtn.textContent = 'Go'
  goBtn.style.cssText = buttonStyle('#21594b', '#397b68')
  goBtn.disabled = !Number.isInteger(Number(entry.entranceHarbour || entry.islandEntranceHarbour))
  goBtn.addEventListener('click', function () {
    navigateToInvasion(entry)
  })

  titleRow.appendChild(title)
  titleRow.appendChild(goBtn)

  var body = document.createElement('div')
  body.style.cssText = 'display:grid;gap:4px;margin-top:10px;color:#c7d5e0;font-size:11px;'
  body.innerHTML = [
    '<div>secondsLeft: ' + escapeHtml(String(entry.stateSecondsLeft ?? '-')) + '</div>',
    '<div>theme: ' + escapeHtml(String(entry.theme ?? '-')) + '</div>',
  ].join('')

  card.appendChild(titleRow)
  card.appendChild(body)
  return card
}

function requestRefresh() {
  if (refreshBtn) refreshBtn.disabled = true
  ipcRenderer.invoke('invasions:refresh')
    .then(function (state) {
      latestState = state || latestState
      render()
    })
    .catch(function () {})
    .finally(function () {
      if (refreshBtn) refreshBtn.disabled = false
    })
}

function requestStateOnly() {
  ipcRenderer.invoke('invasions:get-state')
    .then(function (state) {
      latestState = state || latestState
      render()
    })
    .catch(function () {})
}

function startPolling() {
  stopPolling()
  requestStateOnly()
  pollTimer = setInterval(function () {
    requestStateOnly()
  }, 3000)
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function navigateToInvasion(entry) {
  var targetMapId = Number(entry && (entry.entranceHarbour ?? entry.islandEntranceHarbour))
  if (!Number.isInteger(targetMapId)) return

  ipcRenderer.invoke('navigation:start', {
    targetMapId: targetMapId,
    finalTargetType: 'harbour',
    useWhirlwinds: true,
    useHydros: false,
  }).catch(function () {})
}

function applyState(nextState) {
  latestState = nextState || latestState
  render()
}

function setOpen(nextOpen) {
  overlayOpen = !!nextOpen
  if (rootEl) {
    rootEl.style.display = overlayOpen ? 'block' : 'none'
  }
  if (toggleEl) {
    toggleEl.textContent = overlayOpen ? '\u25bc INV' : '\u25b2 INV'
  }
  if (overlayOpen) {
    startPolling()
  } else {
    stopPolling()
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

function init() {
  if (!rootEl) {
    rootEl = buildRoot()
  }

  function attach() {
    if (!document.body || document.getElementById('zp-game-invasions')) return
    document.body.appendChild(rootEl)
  }

  try {
    ipcRenderer.on('invasions:state', function (_, nextState) {
      applyState(nextState)
    })
  } catch (_) {}

  try {
    window.addEventListener('zp:invasions-toggle', function () {
      setOpen(!overlayOpen)
      if (overlayOpen && (!latestState.invasions || latestState.invasions.length === 0)) {
        requestRefresh()
      }
    })
  } catch (_) {}

  function bootAttach() {
    attach()
    if (keepAliveTimer) clearInterval(keepAliveTimer)
    keepAliveTimer = setInterval(function () {
      attach()
    }, 1500)
  }

  if (document.readyState === 'complete') {
    bootAttach()
  } else {
    window.addEventListener('load', function () {
      setTimeout(function () {
        bootAttach()
      }, 2000)
    })
  }

  setOpen(overlayOpen)
  ipcRenderer.invoke('invasions:get-state').then(applyState).catch(function () {})
}

module.exports = { init }
