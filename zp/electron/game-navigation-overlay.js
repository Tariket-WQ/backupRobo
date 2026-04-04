const { ipcRenderer } = require('electron')

var rootEl = null
var statusEl = null
var metaEl = null
var commandEl = null
var planEl = null
var targetInput = null
var whirlwindsCheckbox = null
var hydrosCheckbox = null
var keepAliveTimer = null
var bodyEl = null
var toggleEl = null
var overlayOpen = true

function buildRoot() {
  var wrapper = document.createElement('section')
  wrapper.id = 'zp-game-navigation'
  wrapper.style.cssText = [
    'position:fixed',
    'top:54px',
    'right:8px',
    'z-index:999998',
    'width:min(360px, calc(100vw - 16px))',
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
  headLeft.innerHTML = '<div style="color:#8fcf97;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;">Navigation</div><div style="color:#eef5fb;font-size:20px;font-weight:bold;">Route Executor</div>'

  var headRight = document.createElement('div')
  headRight.style.cssText = 'display:grid;gap:6px;justify-items:end;'

  toggleEl = document.createElement('button')
  toggleEl.type = 'button'
  toggleEl.textContent = '\u25bc NAV'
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
  statusEl.textContent = 'idle'

  headRight.appendChild(toggleEl)
  headRight.appendChild(statusEl)
  head.appendChild(headLeft)
  head.appendChild(headRight)

  bodyEl = document.createElement('div')
  bodyEl.style.cssText = 'display:block;'

  var form = document.createElement('form')
  form.style.cssText = 'display:grid;gap:10px;margin-top:12px;'
  form.addEventListener('submit', function (event) {
    event.preventDefault()
    startNavigation()
  })

  targetInput = document.createElement('input')
  targetInput.type = 'text'
  targetInput.placeholder = 'Target mapId (1-32)'
  targetInput.value = '31'
  targetInput.style.cssText = [
    'min-height:36px',
    'padding:8px 10px',
    'border:1px solid rgba(59,89,110,0.95)',
    'background:rgba(18,31,42,0.94)',
    'color:#e5eef6',
    'outline:none',
  ].join(';')
  targetInput.addEventListener('input', function () {
    targetInput.value = targetInput.value.replace(/[^\d]/g, '')
  })

  var actions = document.createElement('div')
  actions.style.cssText = 'display:flex;gap:8px;'

  var startBtn = document.createElement('button')
  startBtn.type = 'submit'
  startBtn.textContent = 'Start nav'
  startBtn.style.cssText = buttonStyle('#21594b', '#397b68')

  var stopBtn = document.createElement('button')
  stopBtn.type = 'button'
  stopBtn.textContent = 'Stop nav'
  stopBtn.style.cssText = buttonStyle('#223847', '#526a7d')
  stopBtn.addEventListener('click', function () {
    ipcRenderer.invoke('navigation:stop').catch(function () {})
  })

  actions.appendChild(startBtn)
  actions.appendChild(stopBtn)

  var modeRow = document.createElement('label')
  modeRow.style.cssText = [
    'display:flex',
    'align-items:center',
    'gap:8px',
    'color:#cfe0ee',
    'font-size:12px',
    'margin-top:2px',
    'cursor:pointer',
  ].join(';')

  whirlwindsCheckbox = document.createElement('input')
  whirlwindsCheckbox.type = 'checkbox'
  whirlwindsCheckbox.checked = true
  whirlwindsCheckbox.style.cssText = 'margin:0;accent-color:#3fb68b;'
  whirlwindsCheckbox.addEventListener('change', function () {
    if (hydrosCheckbox && !whirlwindsCheckbox.checked) {
      hydrosCheckbox.checked = false
      hydrosCheckbox.disabled = true
    } else if (hydrosCheckbox) {
      hydrosCheckbox.disabled = false
    }
  })

  var modeText = document.createElement('span')
  modeText.textContent = 'Use whirlwinds'

  modeRow.appendChild(whirlwindsCheckbox)
  modeRow.appendChild(modeText)

  var hydrosRow = document.createElement('label')
  hydrosRow.style.cssText = modeRow.style.cssText

  hydrosCheckbox = document.createElement('input')
  hydrosCheckbox.type = 'checkbox'
  hydrosCheckbox.checked = false
  hydrosCheckbox.style.cssText = 'margin:0;accent-color:#3fb68b;'

  var hydrosText = document.createElement('span')
  hydrosText.textContent = 'Save hydros'

  hydrosRow.appendChild(hydrosCheckbox)
  hydrosRow.appendChild(hydrosText)

  form.appendChild(targetInput)
  form.appendChild(actions)
  form.appendChild(modeRow)
  form.appendChild(hydrosRow)

  metaEl = document.createElement('div')
  metaEl.style.cssText = [
    'display:flex',
    'flex-wrap:wrap',
    'gap:10px',
    'margin-top:12px',
    'color:#8fb0ca',
    'font-size:11px',
    'text-transform:uppercase',
    'letter-spacing:0.04em',
  ].join(';')
  metaEl.textContent = 'Target: -'

  commandEl = document.createElement('code')
  commandEl.style.cssText = codeStyle()
  commandEl.textContent = 'Waiting for first navigation command...'

  planEl = document.createElement('code')
  planEl.style.cssText = codeStyle()
  planEl.textContent = 'Set a target map to start route execution.'

  bodyEl.appendChild(form)
  bodyEl.appendChild(metaEl)
  bodyEl.appendChild(commandEl)
  bodyEl.appendChild(planEl)

  card.appendChild(head)
  card.appendChild(bodyEl)
  wrapper.appendChild(card)

  return wrapper
}

function buttonStyle(background, borderColor) {
  return [
    'flex:1',
    'min-height:36px',
    'padding:8px 10px',
    'border:1px solid ' + borderColor,
    'background:' + background,
    'color:#e5eef6',
    'cursor:pointer',
    'font-family:inherit',
  ].join(';')
}

function codeStyle() {
  return [
    'display:block',
    'margin-top:10px',
    'padding:10px 12px',
    'border:1px solid rgba(255,255,255,0.06)',
    'background:rgba(12,20,29,0.95)',
    'color:#e6eef5',
    'font-family:Consolas,"Courier New",monospace',
    'font-size:11px',
    'white-space:pre-wrap',
    'word-break:break-word',
    'max-height:120px',
    'overflow:auto',
  ].join(';')
}

function stringify(value, fallback) {
  if (value == null) return fallback || ''
  try {
    return typeof value === 'string' ? value : JSON.stringify(value)
  } catch (_) {
    return String(value)
  }
}

function applyState(nextState) {
  if (!nextState) return

  if (statusEl) {
    var currentMapId = nextState.lastPlan && nextState.lastPlan.state_update
      ? nextState.lastPlan.state_update.currentMapId
      : null
    statusEl.innerHTML = '<span>' + escapeHtml(nextState.enabled ? 'running' : 'idle') + '</span><span>map ' + escapeHtml(currentMapId == null ? '?' : String(currentMapId)) + '</span>'
  }

  if (metaEl) {
    var planState = nextState.lastPlan && nextState.lastPlan.state_update
      ? nextState.lastPlan.state_update
      : null
    var targetInfo = nextState.lastCommandResult && nextState.lastCommandResult.target
      ? nextState.lastCommandResult.target
      : null
    var target = nextState.targetMapId == null ? '-' : String(nextState.targetMapId)
    var nextMap = planState && planState.nextMapId != null ? String(planState.nextMapId) : '-'
    var nextAction = planState && planState.nextAction ? String(planState.nextAction) : '-'
    var referencePoint = targetInfo && targetInfo.referencePointKey ? String(targetInfo.referencePointKey) : '-'
    var routeMode = nextState.useWhirlwinds ? 'Whirlwinds' : 'Normal'
    var hydroMode = nextState.useHydros ? 'Hydros' : 'Direct'
    metaEl.innerHTML = '<span>Target: ' + escapeHtml(target) + '</span><span>Next map: ' + escapeHtml(nextMap) + '</span><span>Action: ' + escapeHtml(nextAction) + '</span><span>Ref: ' + escapeHtml(referencePoint) + '</span><span>Mode: ' + escapeHtml(routeMode) + '</span><span>Hydros: ' + escapeHtml(hydroMode) + '</span>'
  }

  if (commandEl) {
    if (nextState.lastCommandResult) {
      var lines = []
      if (nextState.lastCommandResult.target && nextState.lastCommandResult.target.referencePointKey) {
        lines.push('referencePoint: ' + nextState.lastCommandResult.target.referencePointKey)
      }
      lines.push(stringify(nextState.lastCommandResult))
      commandEl.textContent = lines.join('\n')
    } else {
      commandEl.textContent = 'Waiting for first navigation command...'
    }
  }

  if (planEl) {
    planEl.textContent = nextState.lastPlan && nextState.lastPlan.state_update
      ? stringify(nextState.lastPlan.state_update)
      : 'Set a target map to start route execution.'
  }

  if (targetInput && nextState.targetMapId != null && document.activeElement !== targetInput) {
    targetInput.value = String(nextState.targetMapId)
  }
  if (whirlwindsCheckbox) {
    whirlwindsCheckbox.checked = nextState.useWhirlwinds !== false
  }
  if (hydrosCheckbox) {
    hydrosCheckbox.checked = nextState.useHydros === true
    hydrosCheckbox.disabled = nextState.useWhirlwinds === false
  }
}

function setOpen(nextOpen) {
  overlayOpen = !!nextOpen
  if (rootEl) {
    rootEl.style.display = overlayOpen ? 'block' : 'none'
  }
  if (toggleEl) {
    toggleEl.textContent = overlayOpen ? '\u25bc NAV' : '\u25b2 NAV'
  }
}

function startNavigation() {
  var targetMapId = Number(targetInput && targetInput.value)
  if (!Number.isInteger(targetMapId) || targetMapId < 1 || targetMapId > 32) {
    if (commandEl) commandEl.textContent = 'targetMapId must be between 1 and 32'
    return
  }

  var useWhirlwinds = !!(whirlwindsCheckbox && whirlwindsCheckbox.checked)
  var useHydros = useWhirlwinds && !!(hydrosCheckbox && hydrosCheckbox.checked)

  ipcRenderer.invoke('navigation:start', {
    targetMapId: targetMapId,
    useWhirlwinds: useWhirlwinds,
    useHydros: useHydros,
  })
    .then(function (nextState) {
      applyState(nextState)
    })
    .catch(function (error) {
      if (commandEl) commandEl.textContent = error.message
    })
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
    if (!document.body || document.getElementById('zp-game-navigation')) return
    document.body.appendChild(rootEl)
  }

  try {
    ipcRenderer.on('navigation:state', function (_, nextState) {
      applyState(nextState)
    })
  } catch (_) {}

  try {
    window.addEventListener('zp:navigation-toggle', function () {
      setOpen(!overlayOpen)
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
  ipcRenderer.invoke('navigation:state').then(applyState).catch(function () {})
}

module.exports = { init }
