/**
 * mini-radar.js — Overlay de mini-mapa injetado na página do jogo
 */

const { ipcRenderer } = require('electron')

const COL_LABELS = 'ABCDEFGHIJKLMNO'.split('')
const MAP_W = 12000, MAP_H = 12000, COLS = 15, ROWS = 15
const CELL_W = MAP_W / COLS, CELL_H = MAP_H / ROWS

var radarOpen = true
var radarSize = 220
var playerPos = { x: 0, y: 0 }
var activeEnts = []
var historyEnts = []

function createOverlay() {
  var wrapper = document.createElement('div')
  wrapper.id = 'zp-minimap'
  wrapper.style.cssText = [
    'position:fixed', 'bottom:8px', 'right:8px', 'z-index:999999',
    'font-family:JetBrains Mono,Consolas,monospace', 'user-select:none',
  ].join(';')

  var toggleBtn = document.createElement('div')
  toggleBtn.id = 'zp-toggle'
  updateToggleStyle(toggleBtn, true)
  toggleBtn.textContent = '\u25BC RADAR'

  toggleBtn.onmouseenter = function () {
    toggleBtn.style.background = 'rgba(239,68,68,0.15)'
    toggleBtn.style.borderColor = 'rgba(239,68,68,0.5)'
  }
  toggleBtn.onmouseleave = function () {
    toggleBtn.style.background = '#000'
    toggleBtn.style.borderColor = 'rgba(255,255,255,0.1)'
  }
  toggleBtn.onclick = function () {
    radarOpen = !radarOpen
    canvas.style.display = radarOpen ? 'block' : 'none'
    toggleBtn.textContent = radarOpen ? '\u25BC RADAR' : '\u25B2 RADAR'
    updateToggleStyle(toggleBtn, radarOpen)
  }

  var canvas = document.createElement('canvas')
  canvas.id = 'zp-canvas'
  canvas.width = radarSize
  canvas.height = radarSize
  canvas.style.cssText = [
    'display:block',
    'border:1px solid rgba(255,255,255,0.1)', 'border-top:none',
    'border-radius:0 0 4px 4px',
  ].join(';')

  wrapper.appendChild(toggleBtn)
  wrapper.appendChild(canvas)
  document.body.appendChild(wrapper)
  return canvas
}

function updateToggleStyle(btn, isOpen) {
  btn.style.cssText = [
    'position:absolute', 'top:-22px', 'right:0',
    'background:#000', 'color:#ef4444',
    'font-size:10px', 'font-weight:bold', 'padding:2px 10px',
    'cursor:pointer', 'letter-spacing:1px',
    'border:1px solid rgba(255,255,255,0.1)',
    isOpen ? 'border-bottom:none' : '',
    isOpen ? 'border-radius:4px 4px 0 0' : 'border-radius:4px',
  ].filter(Boolean).join(';')
}

function drawMiniMap(canvas) {
  var ctx = canvas.getContext('2d')
  var W = canvas.width, H = canvas.height

  // Mapa preenche o canvas inteiro - fundo azul oceano
  ctx.fillStyle = '#0b1a2e'
  ctx.fillRect(0, 0, W, H)

  if (playerPos.x === 0 && playerPos.y === 0) return

  // O mapa ocupa 100% do canvas
  var scale = Math.min(W / MAP_W, H / MAP_H)
  var mpW = MAP_W * scale, mpH = MAP_H * scale
  var oX = (W - mpW) / 2, oY = (H - mpH) / 2

  function toS(wx, wy) { return { sx: oX + wx * scale, sy: oY + wy * scale } }

  // Borda de perigo (fina, proporcional ~1 cell)
  var borderCells = 1.0
  var bx = borderCells * CELL_W * scale
  var by = borderCells * CELL_H * scale

  // Mapa todo uma cor só
  ctx.fillStyle = '#0b1a2e'
  ctx.fillRect(oX, oY, mpW, mpH)

  // Grid sutil
  ctx.strokeStyle = 'rgba(100,160,220,0.08)'
  ctx.lineWidth = 0.3
  for (var c = 0; c <= COLS; c++) {
    var x = oX + c * CELL_W * scale
    ctx.beginPath(); ctx.moveTo(x, oY); ctx.lineTo(x, oY + mpH); ctx.stroke()
  }
  for (var r = 0; r <= ROWS; r++) {
    var y = oY + r * CELL_H * scale
    ctx.beginPath(); ctx.moveTo(oX, y); ctx.lineTo(oX + mpW, y); ctx.stroke()
  }

  // Ghost entities
  for (var i = 0; i < historyEnts.length; i++) {
    var ent = historyEnts[i]
    if (!ent.x && !ent.y) continue
    var p = toS(ent.x, ent.y)
    ctx.globalAlpha = 0.25
    ctx.fillStyle = ent.entityType === 'player' ? '#ef4444' : '#f97316'
    if (ent.entityType === 'player') {
      ctx.beginPath(); ctx.arc(p.sx, p.sy, 2, 0, Math.PI * 2); ctx.fill()
    } else {
      ctx.fillRect(p.sx - 1.5, p.sy - 1.5, 3, 3)
    }
    ctx.globalAlpha = 1
  }

  // Active entities
  for (var i = 0; i < activeEnts.length; i++) {
    var ent = activeEnts[i]
    if (!ent.x && !ent.y) continue
    var p = toS(ent.x, ent.y)
    if (ent.entityType === 'player') {
      ctx.fillStyle = '#ef4444'
      ctx.shadowColor = '#ef4444'; ctx.shadowBlur = 4
      ctx.beginPath(); ctx.arc(p.sx, p.sy, 3, 0, Math.PI * 2); ctx.fill()
      ctx.shadowBlur = 0
      if (ent.name) {
        ctx.fillStyle = '#fff'; ctx.font = 'bold 7px monospace'
        ctx.textAlign = 'center'; ctx.fillText(ent.name, p.sx, p.sy - 5)
      }
    } else {
      ctx.fillStyle = '#f97316'
      ctx.fillRect(p.sx - 2, p.sy - 2, 4, 4)
    }
  }

  // Player range
  var rr = 800 * scale
  var pp = toS(playerPos.x, playerPos.y)
  ctx.strokeStyle = 'rgba(34,197,94,0.2)'; ctx.lineWidth = 0.8
  ctx.beginPath(); ctx.arc(pp.sx, pp.sy, rr, 0, Math.PI * 2); ctx.stroke()

  // Player dot
  ctx.fillStyle = '#22c55e'
  ctx.shadowColor = '#22c55e'; ctx.shadowBlur = 8
  ctx.beginPath(); ctx.arc(pp.sx, pp.sy, 4, 0, Math.PI * 2); ctx.fill()
  ctx.shadowBlur = 0
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke()

  // HUD coords
  var col = COL_LABELS[Math.min(Math.floor(playerPos.x / CELL_W), COLS - 1)] || '?'
  var row = Math.min(Math.floor(playerPos.y / CELL_H), ROWS - 1)
  ctx.fillStyle = 'rgba(0,0,0,0.6)'
  ctx.fillRect(1, 1, 90, 12)
  ctx.fillStyle = '#ef4444'; ctx.font = 'bold 8px monospace'; ctx.textAlign = 'left'
  ctx.fillText(col + row, 4, 10)
  ctx.fillStyle = '#7aa'; ctx.font = '8px monospace'
  ctx.fillText('(' + playerPos.x + ',' + playerPos.y + ')', 18, 10)

  // HUD counts
  var nP = 0, nN = 0
  for (var i = 0; i < activeEnts.length; i++) {
    if (activeEnts[i].entityType === 'player') nP++; else nN++
  }
  ctx.fillStyle = 'rgba(0,0,0,0.6)'
  ctx.fillRect(W - 52, 1, 51, 12)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#ef4444'; ctx.font = 'bold 8px monospace'
  ctx.fillText('P:' + nP, W - 28, 10)
  ctx.fillStyle = '#f97316'
  ctx.fillText('N:' + nN, W - 4, 10)
}

function startPolling(canvas) {
  setInterval(function () {
    try {
      Promise.all([
        ipcRenderer.invoke('proxy:entities'),
        ipcRenderer.invoke('proxy:playerPos'),
      ]).then(function (results) {
        var entsData = results[0], pos = results[1]
        if (entsData) { activeEnts = entsData.active || []; historyEnts = entsData.history || [] }
        if (pos) playerPos = pos
        if (radarOpen) drawMiniMap(canvas)
      }).catch(function () {})
    } catch (e) {}
  }, 500)
}

function init() {
  if (document.readyState === 'complete') {
    var canvas = createOverlay()
    startPolling(canvas)
  } else {
    window.addEventListener('load', function () {
      setTimeout(function () {
        var canvas = createOverlay()
        startPolling(canvas)
      }, 2000)
    })
  }
}

module.exports = { init }
