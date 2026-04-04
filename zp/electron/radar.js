/**
 * radar.js - Parser de datos del radar del juego.
 */

let lastEntities = []
let lastRaw = ''
let eventLog = []
const MAX_LOG = 200

function normalizeRelationState(value) {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null
}

function relationStateToLabel(relationState) {
  switch (relationState) {
    case 0:
      return 'friendly'
    case 1:
      return 'neutral'
    case 2:
      return 'hostile'
    default:
      return 'unknown'
  }
}

function parseRadar(raw) {
  lastRaw = raw
  if (!raw) return []

  const snapshotEntities = parseEntitySnapshot(raw)
  lastEntities = snapshotEntities || []
  return lastEntities
}

function parseEntitySnapshot(raw) {
  let payload = raw

  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    const jsonStart = trimmed.indexOf('{')
    if (jsonStart < 0) return null

    try {
      payload = JSON.parse(trimmed.slice(jsonStart))
    } catch (_) {
      return null
    }
  }

  if (!payload || payload.type !== 'entity_snapshot' || !Array.isArray(payload.entities)) {
    return null
  }

  return payload.entities.map((entity) => {
    const relationState = normalizeRelationState(entity?.relationState)
    const typeId = Number(entity?.typeId)
    const currentHealth = Number(entity?.currentHealth)
    const maxHealth = Number(entity?.maxHealth)

    return {
      raw: entity,
      id: entity.objectId != null ? String(entity.objectId) : '',
      objectId: entity.objectId ?? null,
      name: entity.displayName || '',
      displayName: entity.displayName || '',
      x: typeof entity?.x === 'number' ? entity.x : null,
      y: typeof entity?.y === 'number' ? entity.y : null,
      nextX: typeof entity?.nextX === 'number' ? entity.nextX : null,
      nextY: typeof entity?.nextY === 'number' ? entity.nextY : null,
      relationState,
      isHuman: entity?.isHuman === true,
      typeId: Number.isFinite(typeId) ? Math.trunc(typeId) : null,
      currentHealth: Number.isFinite(currentHealth) ? currentHealth : null,
      maxHealth: Number.isFinite(maxHealth) ? maxHealth : null,
      relationStateLabel: relationStateToLabel(relationState),
      isHostile: relationState === 2,
      isNeutral: relationState === 1,
      isFriendly: relationState === 0,
      isAlive: Number.isFinite(currentHealth) ? currentHealth > 0 : false,
    }
  })
}

function logEvent(key, data) {
  eventLog.push({
    key,
    data: typeof data === 'string' ? data.substring(0, 500) : JSON.stringify(data).substring(0, 500),
    ts: Date.now(),
  })
  if (eventLog.length > MAX_LOG) {
    eventLog = eventLog.slice(-MAX_LOG)
  }
}

function getState() {
  return {
    entities: lastEntities,
    raw: lastRaw,
    eventLog,
  }
}

function clearLog() {
  eventLog = []
}

module.exports = {
  parseRadar,
  logEvent,
  getState,
  clearLog,
  relationStateToLabel,
}
