/**
 * radar.js — Parser de dados do radar do jogo
 *
 * O Flash envia dados via alert("radar21=...") que são interceptados
 * pelo inject.js e chegam aqui via IPC page:data.
 *
 * O formato radar21 usa ";" para separar entidades e "," para campos.
 * A estrutura exata é descoberta em runtime e logada para análise.
 */

let lastEntities = []
let lastRaw = ''
let eventLog = []
const MAX_LOG = 200

function parseRadar(raw) {
  lastRaw = raw
  if (!raw || typeof raw !== 'string') return []

  const entities = []
  const parts = raw.split(';').filter(Boolean)

  for (const part of parts) {
    const fields = part.split(',')
    if (fields.length < 3) continue

    entities.push({
      raw: part,
      fields,
      id: fields[0] || null,
      x: parseFloat(fields[1]) || 0,
      y: parseFloat(fields[2]) || 0,
      extra: fields.slice(3),
    })
  }

  lastEntities = entities
  return entities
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
