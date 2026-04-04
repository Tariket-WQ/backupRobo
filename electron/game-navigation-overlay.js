const { ipcRenderer } = require('electron')

/** In-page overlay (BrowserView). Styled to match launcher shadcn/Tailwind dark theme — not React. */
var FONT_UI = 'system-ui, "Segoe UI", Roboto, sans-serif'
var FONT_MONO = 'ui-monospace, Consolas, "Courier New", monospace'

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
var pullBarEl = null
var cardShellEl = null
var overlayOpen = true

/** Botões / destaque: branco gelo; estados “verde” só discretos. */
var PRIMARY_LIGHT = 'hsl(132 10% 92%)'
var PRIMARY_ON_LIGHT = 'hsl(136 28% 9%)'
var PRIMARY_BORDER = 'hsl(132 8% 72%)'
var FOCUS_RING = 'hsl(132 12% 48%)'
var MUTED_GREEN = 'hsl(152 22% 44%)'
var NAV_CHROME = 'hsl(136 22% 9% / 0.58)'
var NAV_FG = 'hsl(132 12% 94%)'
var NAV_BORDER = 'hsl(132 22% 96% / 0.14)'
var NAV_SHADOW = '0 12px 32px rgba(0,0,0,0.28)'
var NAV_GLASS_BLUR = 'blur(16px) saturate(1.25)'

function updatePullBarStyle(el, isOpen) {
  if (!el) return
  el.style.cssText = [
    'position:relative',
    'display:flex',
    'align-items:center',
    'justify-content:flex-end',
    'gap:8px',
    'flex-shrink:0',
    'width:100%',
    'box-sizing:border-box',
    'background:' + NAV_CHROME,
    'color:' + NAV_FG,
    'font-family:' + FONT_UI,
    'font-size:11px',
    'font-weight:600',
    'letter-spacing:0.06em',
    'text-transform:uppercase',
    'padding:10px 14px',
    'cursor:grab',
    'touch-action:none',
    'pointer-events:auto',
    '-webkit-backdrop-filter:' + NAV_GLASS_BLUR,
    'backdrop-filter:' + NAV_GLASS_BLUR,
    'border:1px solid ' + NAV_BORDER,
    isOpen ? 'border-bottom:none' : '',
    isOpen ? 'border-radius:12px 12px 0 0' : 'border-radius:12px',
    'box-shadow:' + (isOpen ? 'none' : NAV_SHADOW),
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

function buildRoot() {
  var wrapper = document.createElement('section')
  wrapper.id = 'zp-game-navigation'
  wrapper.style.cssText = [
    'position:fixed',
    'top:54px',
    'right:12px',
    'z-index:999998',
    'display:flex',
    'flex-direction:column',
    'align-items:stretch',
    'box-sizing:border-box',
    'width:min(400px, calc(100vw - 24px))',
    'font-family:' + FONT_UI,
    'user-select:none',
    '-webkit-font-smoothing:antialiased',
  ].join(';')

  pullBarEl = document.createElement('div')
  pullBarEl.textContent = '\u25bc NAV'
  pullBarEl.setAttribute('role', 'button')
  pullBarEl.setAttribute('tabindex', '0')
  updatePullBarStyle(pullBarEl, overlayOpen)
  pullBarEl.addEventListener('click', function () {
    if (pullBarEl.__dragMoved) {
      pullBarEl.__dragMoved = false
      return
    }
    setOpen(!overlayOpen)
  })
  pullBarEl.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setOpen(!overlayOpen)
    }
  })

  cardShellEl = document.createElement('div')
  cardShellEl.style.cssText = 'flex-shrink:0;display:block;'

  var card = document.createElement('div')
  card.style.cssText = [
    'border:1px solid ' + NAV_BORDER,
    'border-top:none',
    'border-radius:0 0 12px 12px',
    'background:hsl(136 22% 11% / 0.55)',
    'box-shadow:' + NAV_SHADOW,
    '-webkit-backdrop-filter:' + NAV_GLASS_BLUR,
    'backdrop-filter:' + NAV_GLASS_BLUR,
    'padding:16px',
    'color:hsl(132 12% 94%)',
  ].join(';')

  var head = document.createElement('div')
  head.style.cssText = [
    'display:flex',
    'justify-content:space-between',
    'align-items:flex-start',
    'gap:14px',
    'margin-bottom:4px',
  ].join(';')

  var headLeft = document.createElement('div')
  headLeft.innerHTML =
    '<div style="color:hsl(132 12% 90%);font-size:10px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;margin-bottom:4px;">Navigation</div>' +
    '<div style="font-family:Georgia,serif;font-size:18px;font-weight:700;letter-spacing:-0.02em;color:hsl(132 10% 96%);line-height:1.2;">Route Executor</div>' +
    '<div style="margin-top:6px;font-size:11px;line-height:1.4;color:hsl(132 8% 58%);max-width:220px;">Automated routing — map IDs 1–32.</div>'

  var headRight = document.createElement('div')
  headRight.style.cssText = 'display:flex;flex-direction:column;align-items:flex-end;gap:6px;'

  statusEl = document.createElement('div')
  statusEl.style.cssText = 'display:flex;flex-direction:column;align-items:flex-end;gap:4px;'
  statusEl.innerHTML = statusBadgesHtml('idle', '?')

  headRight.appendChild(statusEl)
  head.appendChild(headLeft)
  head.appendChild(headRight)

  bodyEl = document.createElement('div')
  bodyEl.style.cssText = 'display:block;'

  var form = document.createElement('form')
  form.style.cssText = 'display:grid;gap:12px;margin-top:14px;'
  form.addEventListener('submit', function (event) {
    event.preventDefault()
    startNavigation()
  })

  var labelTarget = document.createElement('label')
  labelTarget.style.cssText = 'display:block;font-size:10px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:hsl(132 8% 54%);'
  labelTarget.textContent = 'Target map ID'
  labelTarget.setAttribute('for', 'zp-nav-target')

  targetInput = document.createElement('input')
  targetInput.id = 'zp-nav-target'
  targetInput.type = 'text'
  targetInput.placeholder = '1–32'
  targetInput.value = '31'
  targetInput.style.cssText = inputStyle()
  targetInput.addEventListener('input', function () {
    targetInput.value = targetInput.value.replace(/[^\d]/g, '')
  })
  targetInput.addEventListener('focus', function () {
    targetInput.style.boxShadow = '0 0 0 2px hsl(136 24% 7%), 0 0 0 4px ' + FOCUS_RING
    targetInput.style.borderColor = FOCUS_RING
  })
  targetInput.addEventListener('blur', function () {
    targetInput.style.boxShadow = 'none'
    targetInput.style.borderColor = 'hsl(132 22% 96% / 0.14)'
  })

  var actions = document.createElement('div')
  actions.style.cssText = 'display:flex;gap:8px;'

  var startBtn = document.createElement('button')
  startBtn.type = 'submit'
  startBtn.textContent = 'Start nav'
  startBtn.style.cssText = primaryButtonStyle()

  var stopBtn = document.createElement('button')
  stopBtn.type = 'button'
  stopBtn.textContent = 'Stop nav'
  stopBtn.style.cssText = secondaryButtonStyle()
  stopBtn.addEventListener('click', function () {
    ipcRenderer.invoke('navigation:stop').catch(function () {})
  })

  actions.appendChild(startBtn)
  actions.appendChild(stopBtn)

  var modeRow = checkboxRowStyle()
  whirlwindsCheckbox = document.createElement('input')
  whirlwindsCheckbox.type = 'checkbox'
  whirlwindsCheckbox.checked = true
  whirlwindsCheckbox.style.cssText =
    'width:16px;height:16px;margin:0;accent-color:' + MUTED_GREEN + ';cursor:pointer;border-radius:4px;'

  var modeText = document.createElement('span')
  modeText.textContent = 'Use whirlwinds'
  modeText.style.cssText = 'font-size:13px;color:hsl(132 8% 88%);'

  modeRow.appendChild(whirlwindsCheckbox)
  modeRow.appendChild(modeText)

  var hydrosRow = checkboxRowStyle()
  hydrosCheckbox = document.createElement('input')
  hydrosCheckbox.type = 'checkbox'
  hydrosCheckbox.checked = false
  hydrosCheckbox.style.cssText = whirlwindsCheckbox.style.cssText

  var hydrosText = document.createElement('span')
  hydrosText.textContent = 'Save hydros'
  hydrosText.style.cssText = modeText.style.cssText

  hydrosRow.appendChild(hydrosCheckbox)
  hydrosRow.appendChild(hydrosText)

  form.appendChild(labelTarget)
  form.appendChild(targetInput)
  form.appendChild(actions)
  form.appendChild(modeRow)
  form.appendChild(hydrosRow)

  var sep = document.createElement('div')
  sep.style.cssText = 'height:1px;background:hsl(132 20% 98% / 0.08);margin:4px 0 2px;'

  metaEl = document.createElement('div')
  metaEl.style.cssText = metaGridStyle()
  metaEl.innerHTML = metaPlaceholderHtml()

  var cmdLabel = document.createElement('div')
  cmdLabel.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:hsl(132 8% 54%);margin-top:12px;margin-bottom:6px;'
  cmdLabel.textContent = 'Command result'

  commandEl = document.createElement('pre')
  commandEl.style.cssText = codeStyle()

  var planLabel = document.createElement('div')
  planLabel.style.cssText = cmdLabel.style.cssText
  planLabel.textContent = 'Route state'

  planEl = document.createElement('pre')
  planEl.style.cssText = codeStyle()

  commandEl.textContent = 'Waiting for first navigation command...'
  planEl.textContent = 'Set a target map to start route execution.'

  bodyEl.appendChild(form)
  bodyEl.appendChild(sep)
  bodyEl.appendChild(metaEl)
  bodyEl.appendChild(cmdLabel)
  bodyEl.appendChild(commandEl)
  bodyEl.appendChild(planLabel)
  bodyEl.appendChild(planEl)

  card.appendChild(head)
  card.appendChild(bodyEl)
  cardShellEl.appendChild(card)
  wrapper.appendChild(pullBarEl)
  wrapper.appendChild(cardShellEl)

  makeDraggable(wrapper, pullBarEl)

  return wrapper
}

function primaryButtonStyle() {
  return [
    'flex:1',
    'min-height:40px',
    'padding:8px 12px',
    'border-radius:6px',
    'border:1px solid ' + PRIMARY_BORDER,
    'background:' + PRIMARY_LIGHT,
    'color:' + PRIMARY_ON_LIGHT,
    'font-size:13px',
    'font-weight:600',
    'cursor:pointer',
    'font-family:' + FONT_UI,
    'box-shadow:0 1px 2px rgba(0,0,0,0.2)',
  ].join(';')
}

function secondaryButtonStyle() {
  return [
    'flex:1',
    'min-height:40px',
    'padding:8px 12px',
    'border-radius:6px',
    'border:1px solid hsl(132 22% 96% / 0.12)',
    'background:hsl(136 20% 12% / 0.45)',
    '-webkit-backdrop-filter:' + NAV_GLASS_BLUR,
    'backdrop-filter:' + NAV_GLASS_BLUR,
    'color:hsl(132 10% 90%)',
    'font-size:13px',
    'font-weight:600',
    'cursor:pointer',
    'font-family:' + FONT_UI,
  ].join(';')
}

function inputStyle() {
  return [
    'width:100%',
    'box-sizing:border-box',
    'min-height:40px',
    'padding:8px 12px',
    'border-radius:6px',
    'border:1px solid hsl(132 22% 96% / 0.12)',
    'background:hsl(136 22% 8% / 0.55)',
    '-webkit-backdrop-filter:blur(10px) saturate(1.1)',
    'backdrop-filter:blur(10px) saturate(1.1)',
    'color:hsl(132 10% 92%)',
    'font-size:14px',
    'font-family:' + FONT_MONO,
    'outline:none',
    'transition:border-color 0.15s, box-shadow 0.15s',
  ].join(';')
}

function checkboxRowStyle() {
  var row = document.createElement('label')
  row.style.cssText = [
    'display:flex',
    'align-items:center',
    'gap:10px',
    'cursor:pointer',
    'padding:4px 0',
  ].join(';')
  return row
}

function metaGridStyle() {
  return [
    'display:grid',
    'grid-template-columns:1fr 1fr',
    'gap:8px 12px',
    'padding:12px',
    'margin-top:4px',
    'border-radius:8px',
    'border:1px solid hsl(132 22% 96% / 0.1)',
    'background:hsl(136 22% 11% / 0.4)',
    '-webkit-backdrop-filter:blur(12px) saturate(1.15)',
    'backdrop-filter:blur(12px) saturate(1.15)',
    'font-size:12px',
  ].join(';')
}

function metaPlaceholderHtml() {
  return metaKvHtml('-', '-', '-', '-', '—', '—')
}

function metaKvHtml(target, nextMap, nextAction, ref, mode, hydros) {
  function cell(k, v, mono) {
    return (
      '<div style="display:flex;flex-direction:column;gap:2px;min-width:0;">' +
      '<span style="font-size:9px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:hsl(132 7% 52%);">' +
      escapeHtml(k) +
      '</span>' +
      '<span style="font-size:12px;color:hsl(132 10% 90%);' +
      (mono ? 'font-family:' + FONT_MONO + ';' : '') +
      'word-break:break-word;">' +
      escapeHtml(v) +
      '</span></div>'
    )
  }
  return (
    cell('Target', target, true) +
    cell('Next map', nextMap, true) +
    cell('Action', nextAction, true) +
    cell('Ref', ref, true) +
    cell('Mode', mode, false) +
    cell('Hydros', hydros, false)
  )
}

function statusBadgesHtml(state, mapId) {
  var runColor = state === 'running' ? MUTED_GREEN : 'hsl(136 18% 22%)'
  var runFg = 'hsl(132 12% 94%)'
  return (
    '<span style="display:inline-block;padding:3px 8px;border-radius:6px;font-size:9px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;background:' +
    runColor +
    ';color:' +
    (state === 'running' ? 'hsl(0 0% 98%)' : runFg) +
    ';">' +
    escapeHtml(state) +
    '</span>' +
    '<span style="display:inline-block;padding:3px 8px;border-radius:6px;font-size:11px;font-weight:600;font-family:' +
    FONT_MONO +
    ';background:hsl(136 20% 10% / 0.5);color:hsl(132 8% 72%);border:1px solid hsl(132 22% 96% / 0.12);">Map ' +
    escapeHtml(mapId) +
    '</span>'
  )
}

function codeStyle() {
  return [
    'display:block',
    'margin:0',
    'padding:10px 12px',
    'border-radius:8px',
    'border:1px solid hsl(132 22% 96% / 0.1)',
    'background:hsl(136 22% 9% / 0.42)',
    '-webkit-backdrop-filter:blur(10px) saturate(1.1)',
    'backdrop-filter:blur(10px) saturate(1.1)',
    'color:hsl(132 8% 88%)',
    'font-family:' + FONT_MONO,
    'font-size:11px',
    'line-height:1.45',
    'white-space:pre-wrap',
    'word-break:break-word',
    'max-height:100px',
    'overflow:auto',
  ].join(';')
}

function stringify(value, fallback) {
  if (value == null) return fallback || ''
  try {
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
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
    var mapLabel = currentMapId == null ? '?' : String(currentMapId)
    var st = nextState.enabled ? 'running' : 'idle'
    statusEl.innerHTML = statusBadgesHtml(st, mapLabel)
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
    metaEl.innerHTML = metaKvHtml(target, nextMap, nextAction, referencePoint, routeMode, hydroMode)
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
  if (cardShellEl) {
    cardShellEl.style.display = overlayOpen ? 'block' : 'none'
  }
  if (rootEl) {
    rootEl.style.pointerEvents = overlayOpen ? 'auto' : 'none'
  }
  if (pullBarEl) {
    pullBarEl.textContent = overlayOpen ? '\u25bc NAV' : '\u25b2 NAV'
    updatePullBarStyle(pullBarEl, overlayOpen)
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
