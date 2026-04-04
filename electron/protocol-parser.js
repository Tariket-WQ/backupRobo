/**
 * protocol-parser.js — Parser do protocolo binário PirateStorm
 *
 * Header (13 bytes):
 *   deadc0de [seq:2] [flags:2] [pad:2] [len:2] [extra:1]
 *   len = readUInt16BE(10)
 *
 * Payload layout:
 *   [entity_count:4] [command blocks...]
 *
 * Comandos S→C:
 *   03f7 — Posição: entityId(4) sep(1) count(1) [03f8 x(2) y(2)]* trailer(4)
 *   03f4 — Spawn:   entityId(4) data... (player names inline, NPCs by type code)
 *   0401 — Combate:  source(4) target(4) flags damage
 *   0423 — Prop:     propId(2) value(4)
 *   03f6 — Despawn:  entityId(4)
 *
 * Comandos C→S:
 *   03f9 — Move: x(2) y(2)
 *   03eb — Login: uid(4) hash
 */

const MAGIC = Buffer.from('deadc0de', 'hex')
const HEADER_SIZE = 13

let entities = {}
let playerEntity = null
let playerPos = { x: 0, y: 0 }
let combatLog = []
const MAX_COMBAT = 200
let recvBuffer = Buffer.alloc(0)
let c2sRecvBuffer = Buffer.alloc(0)
let lastC2SSeq = 0

const CLIENT_CMD_RING = []
const CLIENT_CMD_RING_MAX = 100

let attackTemplate = null
let attackTargetByteOffset = -1
let learnArmed = false
let learnTargetId = null

// ─── Processamento da stream TCP ─────────────────────────────────────

function processData(direction, data) {
  const results = []

  if (direction === 'C→S') {
    return processClientStream(data)
  }

  recvBuffer = Buffer.concat([recvBuffer, data])

  let safety = 0
  while (recvBuffer.length >= HEADER_SIZE && safety++ < 300) {
    const magicIdx = recvBuffer.indexOf(MAGIC)
    if (magicIdx === -1) { recvBuffer = Buffer.alloc(0); break }
    if (magicIdx > 0) recvBuffer = recvBuffer.slice(magicIdx)
    if (recvBuffer.length < HEADER_SIZE) break

    const payloadLen = recvBuffer.readUInt16BE(10)
    if (payloadLen === 0 || payloadLen > 60000) {
      recvBuffer = recvBuffer.slice(4)
      continue
    }

    const totalLen = HEADER_SIZE + payloadLen
    if (recvBuffer.length < totalLen) break

    const payload = recvBuffer.slice(HEADER_SIZE, totalLen)
    recvBuffer = recvBuffer.slice(totalLen)

    try {
      const parsed = parseServerPayload(payload)
      if (parsed) results.push(...parsed)
    } catch (e) {}
  }

  if (recvBuffer.length > 200000) recvBuffer = recvBuffer.slice(-50000)
  return results
}

// ─── Parser C→S (mesmo framing S→C: deadc0de + len UInt16BE @ 11) ───

function pushClientCmdRing(cmd, payloadLen, frameLen, hexPreview) {
  CLIENT_CMD_RING.push({
    ts: Date.now(),
    cmd: '0x' + cmd.toString(16),
    payloadLen,
    frameLen,
    hex: hexPreview,
  })
  if (CLIENT_CMD_RING.length > CLIENT_CMD_RING_MAX) CLIENT_CMD_RING.shift()
}

function findUint32BEInBuffer(buf, value, minOffset) {
  const v = value >>> 0
  const start = Math.max(0, minOffset | 0)
  for (let o = start; o <= buf.length - 4; o++) {
    if (buf.readUInt32BE(o) === v) return o
  }
  return -1
}

function parseClientPayload(payload, fullFrame) {
  const results = []
  if (payload.length < 2) return results
  const cmd = payload.readUInt16BE(0)

  pushClientCmdRing(cmd, payload.length, fullFrame.length, fullFrame.toString('hex').substring(0, 96))
  results.push({ type: 'client_cmd', cmd: '0x' + cmd.toString(16), plen: payload.length, ts: Date.now() })

  if (cmd === 0x03f9 && payload.length >= 6) {
    playerPos = { x: payload.readUInt16BE(2), y: payload.readUInt16BE(4) }
    results.push({ type: 'player_move', ...playerPos, ts: Date.now() })
  }

  if (cmd === 0x03eb && payload.length >= 6) {
    const uid = payload.readUInt32BE(2)
    if (uid > 0 && uid < 0x7fffffff) {
      playerEntity = uid
      console.log('[parser] Player UID from login:', uid, '(0x' + uid.toString(16) + ')')
      results.push({ type: 'login', uid })
    }
  }

  if (learnArmed && learnTargetId != null && cmd !== 0x03f9) {
    const off = findUint32BEInBuffer(fullFrame, learnTargetId >>> 0, HEADER_SIZE)
    if (off >= 0) {
      attackTemplate = Buffer.from(fullFrame)
      attackTargetByteOffset = off
      learnArmed = false
      const tid = learnTargetId
      learnTargetId = null
      console.log('[parser] TCP attack template OK cmd=0x' + cmd.toString(16) + ' byteOffset=' + off + ' target=' + tid)
      results.push({ type: 'attack_template_learned', cmd: '0x' + cmd.toString(16), offset: off, targetId: tid })
    }
  }

  return results
}

function processClientStream(data) {
  const results = []
  c2sRecvBuffer = Buffer.concat([c2sRecvBuffer, data])
  let safety = 0
  while (c2sRecvBuffer.length >= HEADER_SIZE && safety++ < 400) {
    const magicIdx = c2sRecvBuffer.indexOf(MAGIC)
    if (magicIdx === -1) {
      c2sRecvBuffer = Buffer.alloc(0)
      break
    }
    if (magicIdx > 0) c2sRecvBuffer = c2sRecvBuffer.slice(magicIdx)
    if (c2sRecvBuffer.length < HEADER_SIZE) break

    const payloadLen = c2sRecvBuffer.readUInt16BE(10)
    if (payloadLen === 0 || payloadLen > 60000) {
      c2sRecvBuffer = c2sRecvBuffer.slice(4)
      continue
    }
    const totalLen = HEADER_SIZE + payloadLen
    if (c2sRecvBuffer.length < totalLen) break

    const frame = c2sRecvBuffer.slice(0, totalLen)
    c2sRecvBuffer = c2sRecvBuffer.slice(totalLen)

    lastC2SSeq = frame.readUInt16BE(4)
    const payload = frame.slice(HEADER_SIZE)
    results.push(...parseClientPayload(payload, frame))
  }
  if (c2sRecvBuffer.length > 100000) c2sRecvBuffer = c2sRecvBuffer.slice(-50000)
  return results
}

// ─── Parser S→C ──────────────────────────────────────────────────────

function parseServerPayload(payload) {
  if (payload.length < 6) return null
  const results = []
  let offset = 0

  // Entity count header
  const w0 = payload.readUInt16BE(0)
  if (w0 === 0x0000 && payload.length >= 4) {
    const count = payload.readUInt32BE(0)
    if (count > 0 && count < 200) offset = 4
  }

  let safety = 0
  while (offset + 2 <= payload.length && safety++ < 1000) {
    const cmd = payload.readUInt16BE(offset)

    if (cmd === 0x03f7) {
      // ── Posição de entidade ────────────────────────
      if (offset + 8 > payload.length) { offset += 2; continue }
      const entityId = payload.readUInt32BE(offset + 2)
      const fieldCount = payload[offset + 7]
      offset += 8

      const positions = []
      for (let i = 0; i < fieldCount && offset + 6 <= payload.length; i++) {
        if (payload.readUInt16BE(offset) === 0x03f8) {
          positions.push({ x: payload.readUInt16BE(offset + 2), y: payload.readUInt16BE(offset + 4) })
          offset += 6
        } else break
      }
      if (offset + 4 <= payload.length) offset += 4

      const ent = getOrCreateEntity(entityId)
      if (positions.length > 0) {
        ent.x = positions[positions.length - 1].x
        ent.y = positions[positions.length - 1].y
        ent.lastSeen = Date.now()
      }
      if (entityId === playerEntity && positions.length > 0) {
        playerPos = { x: ent.x, y: ent.y }
      }

      results.push({
        type: 'entity_pos', entityId: fmtId(entityId),
        x: ent.x, y: ent.y, isPlayer: entityId === playerEntity,
      })

    } else if (cmd === 0x03f4) {
      // ── Spawn de entidade ──────────────────────────
      if (offset + 6 > payload.length) { offset += 2; continue }
      const entityId = payload.readUInt32BE(offset + 2)
      offset += 6

      const ent = getOrCreateEntity(entityId)
      ent.spawned = true
      ent.lastSeen = Date.now()

      // Encontra o fim deste bloco 03f4 (próximo 03f7/03f4/0401/03f6 ou fim)
      const blockEnd = findNextCmd(payload, offset)
      const block = payload.slice(offset, blockEnd)

      // Extrai nome (string length-prefixed no bloco)
      const name = extractName(block)
      if (name) ent.name = name

      // Extrai posição (03f8 x y)
      const pos = extractPos(block)
      if (pos) { ent.x = pos.x; ent.y = pos.y }

      // Tipo de entidade baseado no ID
      ent.entityType = classifyEntity(entityId)

      results.push({
        type: 'entity_spawn', entityId: fmtId(entityId),
        name: ent.name, entityType: ent.entityType, x: ent.x, y: ent.y,
      })

      offset = blockEnd

    } else if (cmd === 0x03f6) {
      // ── Despawn — marca como "gone" mas mantém no histórico ──
      if (offset + 6 > payload.length) { offset += 2; continue }
      const entityId = payload.readUInt32BE(offset + 2)
      offset += 6
      const key = fmtId(entityId)
      const ent = entities[key]
      if (ent) {
        ent.gone = true
        ent.goneAt = Date.now()
      }
      results.push({ type: 'entity_despawn', entityId: key })

    } else if (cmd === 0x0401) {
      // ── Combate ────────────────────────────────────
      if (offset + 10 > payload.length) { offset += 2; continue }
      const sourceId = payload.readUInt32BE(offset + 2)
      const targetId = payload.readUInt32BE(offset + 6)
      offset += 10

      let damage = 0
      if (offset + 7 <= payload.length) {
        damage = payload.readUInt32BE(offset + 3)
        offset += 7
      }

      const entry = {
        type: 'combat', ts: Date.now(),
        sourceId: fmtId(sourceId), targetId: fmtId(targetId),
        sourceName: nameOf(sourceId), targetName: nameOf(targetId),
        damage,
      }
      combatLog.push(entry)
      if (combatLog.length > MAX_COMBAT) combatLog.shift()
      results.push(entry)

    } else if (cmd === 0x0423) {
      // ── Propriedade ────────────────────────────────
      if (offset + 8 > payload.length) { offset += 2; continue }
      const propId = payload.readUInt16BE(offset + 2)
      const value = payload.readUInt32BE(offset + 4)
      offset += 8
      results.push({
        type: 'prop_update', propId, value,
        propName: PROP_NAMES[propId] || 'prop_' + propId.toString(16),
      })

    } else {
      offset += 1
    }
  }

  return results.length > 0 ? results : null
}

// ─── Extração de dados dentro de blocos 03f4 ─────────────────────────

function extractName(block) {
  // Procura strings length-prefixed: [00] [len:1] [printable chars]
  for (let i = 0; i < block.length - 2; i++) {
    const len = block[i]
    if (len >= 3 && len <= 60 && i + 1 + len <= block.length) {
      const candidate = block.slice(i + 1, i + 1 + len)
      if (isPrintableAscii(candidate) && hasLetters(candidate)) {
        return candidate.toString('utf8')
      }
    }
  }
  return null
}

function extractPos(block) {
  for (let i = 0; i < block.length - 5; i++) {
    if (block[i] === 0x03 && block[i + 1] === 0xf8) {
      const x = block.readUInt16BE(i + 2)
      const y = block.readUInt16BE(i + 4)
      if (x > 0 && y > 0 && x < 40000 && y < 40000) return { x, y }
    }
  }
  return null
}

function isPrintableAscii(buf) {
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i]
    if (b < 0x20 || (b > 0x7E && b < 0xC0)) return false
  }
  return true
}

function hasLetters(buf) {
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i]
    if ((b >= 0x41 && b <= 0x5A) || (b >= 0x61 && b <= 0x7A)) return true
  }
  return false
}

function classifyEntity(id) {
  const hi = (id >>> 16) & 0xFFFF
  if (hi < 0x0100) return 'player'
  return 'npc'
}

function findNextCmd(payload, from) {
  for (let i = from + 2; i + 1 < payload.length; i++) {
    const w = payload.readUInt16BE(i)
    if (w === 0x03f7 || w === 0x03f4 || w === 0x0401 || w === 0x03f6) return i
  }
  return payload.length
}

// ─── Constantes e helpers ────────────────────────────────────────────

const PROP_NAMES = {
  0x0001: 'HP', 0x0002: 'MaxHP', 0x0003: 'Gold',
  0x0004: 'Diamonds', 0x0014: 'Level',
}

function fmtId(id) { return id.toString(16) }

function nameOf(id) {
  const key = fmtId(id)
  const ent = entities[key]
  if (ent && ent.name) return ent.name
  if (ent && ent.entityType === 'player') return 'Player:' + key
  return 'NPC:' + key
}

function getOrCreateEntity(id) {
  const key = fmtId(id)
  if (!entities[key]) {
    entities[key] = {
      id: key, idNum: id, name: null, entityType: classifyEntity(id),
      x: 0, y: 0, spawned: false, lastSeen: 0,
    }
  }
  return entities[key]
}

function setPlayerId(id) {
  playerEntity = id
  console.log('[parser] Player ID set:', id)
}

function getEntities() {
  const now = Date.now()
  const active = []
  const history = []

  for (const key of Object.keys(entities)) {
    const ent = entities[key]
    if (ent.idNum === playerEntity) continue

    if (ent.gone) {
      // Mantém no histórico por 1 minuto
      if (now - ent.goneAt < 60000) {
        history.push({ ...ent, active: false, ago: now - ent.goneAt })
      } else {
        delete entities[key]
      }
    } else if (now - ent.lastSeen < 300000) {
      active.push({ ...ent, active: true })
    }
  }

  return { active, history }
}

// Mapa "Carados": grid 15×15 (A-O, 0-14), ~800 unidades por célula
const MAP_COLS = 15
const MAP_ROWS = 15
const MAP_WIDTH = 12000
const MAP_HEIGHT = 12000
const CELL_W = MAP_WIDTH / MAP_COLS
const CELL_H = MAP_HEIGHT / MAP_ROWS
const COL_LABELS = 'ABCDEFGHIJKLMNO'.split('')

function getMapInfo() {
  return {
    cols: MAP_COLS, rows: MAP_ROWS,
    width: MAP_WIDTH, height: MAP_HEIGHT,
    cellW: CELL_W, cellH: CELL_H,
    colLabels: COL_LABELS,
  }
}

function getPlayerPos() { return playerPos }
function getPlayerEntityId() { return playerEntity }
function getCombatLog() { return combatLog }

function getRecentClientCmds() {
  return CLIENT_CMD_RING.slice(-40).reverse()
}

function armLearnAttack(targetId) {
  learnArmed = true
  learnTargetId = targetId >>> 0
  console.log('[parser] Arm learn TCP attack — ataque manualmente o alvo id=' + learnTargetId + ' (0x' + learnTargetId.toString(16) + ')')
}

function disarmLearnAttack() {
  learnArmed = false
  learnTargetId = null
}

function loadAttackTemplate(hexStr, byteOffset) {
  try {
    if (!hexStr || byteOffset < 0) return false
    attackTemplate = Buffer.from(String(hexStr).replace(/\s/g, ''), 'hex')
    attackTargetByteOffset = byteOffset | 0
    console.log('[parser] Loaded TCP attack template, len=' + attackTemplate.length + ' offset=' + attackTargetByteOffset)
    return true
  } catch (e) {
    return false
  }
}

function clearAttackTemplate() {
  attackTemplate = null
  attackTargetByteOffset = -1
}

function getAttackTemplateForStore() {
  if (!attackTemplate || attackTargetByteOffset < 0) return null
  return {
    attackTemplateHex: attackTemplate.toString('hex'),
    attackTargetOffset: attackTargetByteOffset,
  }
}

function hasAttackTemplate() {
  return !!(attackTemplate && attackTargetByteOffset >= 0 && attackTemplate.length >= attackTargetByteOffset + 4)
}

/** Clona template e troca id do alvo; seq = lastC2SSeq+1 (chamar commitInjectedSeq após enviar). */
function buildAttackFrame(targetId) {
  if (!hasAttackTemplate()) return null
  const buf = Buffer.from(attackTemplate)
  buf.writeUInt32BE(targetId >>> 0, attackTargetByteOffset)
  buf.writeUInt16BE((lastC2SSeq + 1) & 0xffff, 4)
  return buf
}

function commitInjectedSeq() {
  lastC2SSeq = (lastC2SSeq + 1) & 0xffff
}

function reset() {
  entities = {}
  combatLog = []
  recvBuffer = Buffer.alloc(0)
  c2sRecvBuffer = Buffer.alloc(0)
  CLIENT_CMD_RING.length = 0
  playerPos = { x: 0, y: 0 }
  attackTemplate = null
  attackTargetByteOffset = -1
  learnArmed = false
  learnTargetId = null
}

module.exports = {
  processData,
  setPlayerId,
  getEntities,
  getPlayerPos,
  getPlayerEntityId,
  getCombatLog,
  getMapInfo,
  reset,
  getRecentClientCmds,
  armLearnAttack,
  disarmLearnAttack,
  loadAttackTemplate,
  clearAttackTemplate,
  getAttackTemplateForStore,
  hasAttackTemplate,
  buildAttackFrame,
  commitInjectedSeq,
}
