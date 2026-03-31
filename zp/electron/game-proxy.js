/**
 * game-proxy.js — TCP proxy para interceptar dados entre Flash e game server
 *
 * Flash conecta em localhost:LOCAL_PORT → proxy repassa para REMOTE_HOST:REMOTE_PORT.
 *
 * Flash security: antes de conectar, Flash pede uma cross-domain socket policy.
 * O proxy responde com allow-all para contornar essa restrição.
 */

const net = require('net')
const fs = require('fs')
const path = require('path')
const protocol = require('./protocol-parser')
const store = require('./store')

const LOCAL_PORT = 8825
const POLICY_PORT = 843
const POLICY_RESPONSE =
  '<?xml version="1.0"?>' +
  '<cross-domain-policy>' +
  '<allow-access-from domain="*" to-ports="*"/>' +
  '</cross-domain-policy>\0'

let remoteHost = '170.33.13.202'
let remotePort = 825
let gameServer = null
let policyServer = null
let onPacket = null
let packetLog = []
const MAX_LOG = 500
/** Socket ativo Flash → servidor (para injetar C→S) */
let activeServerSocket = null

function loadAttackTemplateFromStore() {
  const aa = store.get('autoAttack', {})
  if (aa.attackTemplateHex && typeof aa.attackTargetOffset === 'number' && aa.attackTargetOffset >= 0) {
    protocol.loadAttackTemplate(aa.attackTemplateHex, aa.attackTargetOffset)
  }
}

function start(opts) {
  if (gameServer) return { port: LOCAL_PORT }

  if (opts && opts.host) remoteHost = opts.host
  if (opts && opts.port) remotePort = opts.port
  if (opts && opts.onPacket) onPacket = opts.onPacket
  if (opts && opts.uid) protocol.setPlayerId(opts.uid)

  startPolicyServer()
  startGameProxy()
  loadAttackTemplateFromStore()

  return { port: LOCAL_PORT }
}

function startPolicyServer() {
  if (policyServer) return

  policyServer = net.createServer((socket) => {
    console.log('[proxy] Policy request on port ' + POLICY_PORT)
    socket.on('data', (data) => {
      const str = data.toString('utf8')
      if (str.indexOf('policy-file-request') !== -1) {
        console.log('[proxy] Serving cross-domain policy (port 843)')
        socket.write(POLICY_RESPONSE)
        socket.end()
      }
    })
    socket.on('error', () => {})
  })

  policyServer.listen(POLICY_PORT, '0.0.0.0', () => {
    console.log('[proxy] Policy server on port ' + POLICY_PORT)
  })

  policyServer.on('error', (err) => {
    console.log('[proxy] Policy port ' + POLICY_PORT + ' unavailable: ' + err.message + ' (will handle inline)')
    policyServer = null
  })
}

function startGameProxy() {
  gameServer = net.createServer((clientSocket) => {
    console.log('[proxy] Flash connected')

    let policyHandled = false
    let serverSocket = null
    let pendingData = []

    function connectToServer() {
      serverSocket = net.createConnection(remotePort, remoteHost, () => {
        console.log('[proxy] Connected to game server ' + remoteHost + ':' + remotePort)
        activeServerSocket = serverSocket
        for (const buf of pendingData) {
          serverSocket.write(buf)
        }
        pendingData = []
      })

      serverSocket.on('data', (data) => {
        logPacket('S→C', data)
        clientSocket.write(data)
      })

      serverSocket.on('error', (err) => {
        console.log('[proxy] Server error:', err.message)
        activeServerSocket = null
        clientSocket.destroy()
      })

      serverSocket.on('close', () => {
        console.log('[proxy] Server disconnected')
        activeServerSocket = null
        clientSocket.destroy()
      })
    }

    clientSocket.on('data', (data) => {
      // Flash sends policy request as the very first thing
      if (!policyHandled) {
        const str = data.toString('utf8')
        if (str.indexOf('<policy-file-request/>') !== -1) {
          console.log('[proxy] Serving inline cross-domain policy')
          clientSocket.write(POLICY_RESPONSE)
          policyHandled = true
          return
        }
        policyHandled = true
      }

      logPacket('C→S', data)

      if (serverSocket && !serverSocket.destroyed) {
        serverSocket.write(data)
      } else if (!serverSocket) {
        pendingData.push(data)
        connectToServer()
      } else {
        pendingData.push(data)
      }
    })

    clientSocket.on('error', (err) => {
      console.log('[proxy] Client error:', err.message)
      if (serverSocket) serverSocket.destroy()
    })

    clientSocket.on('close', () => {
      console.log('[proxy] Client disconnected')
      activeServerSocket = null
      if (serverSocket) serverSocket.destroy()
    })
  })

  gameServer.listen(LOCAL_PORT, '0.0.0.0', () => {
    console.log('[proxy] Game proxy on 0.0.0.0:' + LOCAL_PORT + ' → ' + remoteHost + ':' + remotePort)
  })

  gameServer.on('error', (err) => {
    console.error('[proxy] Game proxy error:', err.message)
    gameServer = null
  })
}

let dumpFile = null
let dumpCount = 0
const MAX_DUMP = 500

function logPacket(direction, data) {
  const entry = {
    dir: direction,
    len: data.length,
    ts: Date.now(),
    hex: data.toString('hex').substring(0, 200),
    ascii: data.toString('ascii').replace(/[^\x20-\x7E]/g, '.').substring(0, 200),
  }

  // Usa o parser de protocolo
  const events = protocol.processData(direction, data)
  if (events && events.length > 0) {
    entry.parsed = events
  }

  packetLog.push(entry)
  if (packetLog.length > MAX_LOG) {
    packetLog = packetLog.slice(-MAX_LOG)
  }

  // Dump para análise
  if (dumpCount < MAX_DUMP) {
    dumpCount++
    try {
      if (!dumpFile) {
        const { app } = require('electron')
        const dumpPath = path.join(app.getPath('userData'), 'packets.jsonl')
        dumpFile = fs.createWriteStream(dumpPath, { flags: 'w' })
        console.log('[proxy] Dumping packets to', dumpPath)
      }
      dumpFile.write(JSON.stringify({
        n: dumpCount,
        dir: direction,
        len: data.length,
        ts: entry.ts,
        hex: data.toString('hex'),
        ascii: entry.ascii,
      }) + '\n')
    } catch (e) {}
  }

  if (onPacket) {
    try { onPacket(direction, data, entry) } catch (e) {}
  }

  if (direction === 'C→S' && entry.parsed) {
    for (const evt of entry.parsed) {
      if (evt.type === 'attack_template_learned') {
        const tpl = protocol.getAttackTemplateForStore()
        if (tpl) {
          try {
            const cur = store.get('autoAttack', {})
            store.set('autoAttack', { ...cur, ...tpl })
            console.log('[proxy] Saved TCP attack template to store')
          } catch (_) {}
        }
      }
    }
  }
}

function getLog() {
  return packetLog
}

function clearLog() {
  packetLog = []
}

function stop() {
  activeServerSocket = null
  if (gameServer) {
    gameServer.close()
    gameServer = null
  }
  if (policyServer) {
    policyServer.close()
    policyServer = null
  }
  console.log('[proxy] Stopped')
}

function getRemoteInfo() {
  return { host: remoteHost, port: remotePort, localPort: LOCAL_PORT }
}

function getEntities() {
  return protocol.getEntities()
}

function getPlayerPos() {
  return protocol.getPlayerPos()
}

function getCombatLog() {
  return protocol.getCombatLog()
}

function getMapInfo() { return protocol.getMapInfo() }

function getPlayerEntityId() { return protocol.getPlayerEntityId() }

function injectToServer(buf) {
  if (!buf || !activeServerSocket || activeServerSocket.destroyed) return false
  try {
    activeServerSocket.write(buf)
    return true
  } catch (_) {
    return false
  }
}

function getRecentClientCmds() {
  return protocol.getRecentClientCmds()
}

function armLearnAttack(targetId) {
  protocol.armLearnAttack(targetId)
}

function disarmLearnAttack() {
  protocol.disarmLearnAttack()
}

module.exports = {
  start, stop, getLog, clearLog, getRemoteInfo,
  getEntities, getPlayerPos, getPlayerEntityId, getCombatLog, getMapInfo,
  injectToServer, getRecentClientCmds, armLearnAttack, disarmLearnAttack,
  protocol,
}
