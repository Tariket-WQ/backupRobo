/**
 * radar.js - Parser de datos del radar del juego.
 */

let lastEntities = []
let lastRaw = ''
let eventLog = []
const MAX_LOG = 200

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

  return payload.entities.map((entity) => ({
    raw: entity,
    id: entity.objectId != null ? String(entity.objectId) : '',
    objectId: entity.objectId ?? null,
    name: entity.displayName || '',
    displayName: entity.displayName || '',
  }))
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

module.exports = { parseRadar, logEvent, getState, clearLog }
