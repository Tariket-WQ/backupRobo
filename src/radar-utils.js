const RADAR_PREFIXES = {
  radar21: 'ipsc:radar21=',
  radarRemoved: 'ipsc:radar_removed=',
  radarRemove: 'ipsc:radar_remove=',
}

function extractRadarMessage(text) {
  if (!text) return null
  const normalized = String(text).replace(/\r?\n/g, '')

  for (const [event, prefix] of Object.entries(RADAR_PREFIXES)) {
    const index = normalized.indexOf(prefix)
    if (index >= 0) {
      return {
        event,
        payload: normalized.slice(index + prefix.length).trim(),
      }
    }
  }

  return null
}

function toNumber(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function normalizeName(value) {
  return (value || '').trim()
}

function parseRadar21Payload(payload) {
  if (!payload) return []

  const tokens = payload
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token.length > 0)

  const entities = []

  for (let index = 0; index + 6 < tokens.length; index += 7) {
    const type = toNumber(tokens[index])
    const name = normalizeName(tokens[index + 1])
    const id = tokens[index + 2]
    const x = toNumber(tokens[index + 3])
    const y = toNumber(tokens[index + 4])
    const destX = toNumber(tokens[index + 5])
    const destY = toNumber(tokens[index + 6])

    if (!id) continue

    entities.push({
      type,
      name,
      id,
      x,
      y,
      destX,
      destY,
    })
  }

  return entities
}

function parseRadarRemovalPayload(payload) {
  if (!payload) return null
  const [id = '', ...nameParts] = payload.split(',')
  const name = normalizeName(nameParts.join(','))
  const trimmedId = id.trim()
  if (!trimmedId) return null

  return {
    id: trimmedId,
    name,
  }
}

function createInitialRadarState() {
  return {
    contacts: [],
    removals: [],
    stats: {
      updates: 0,
      lastUpdateAt: '',
      lastRemovalAt: '',
    },
  }
}

function reduceRadarLog(state, message, timestampLabel) {
  const parsed = extractRadarMessage(message)
  if (!parsed) return state

  if (parsed.event === 'radar21') {
    const incomingContacts = parseRadar21Payload(parsed.payload)
    const nextById = new Map(state.contacts.map((contact) => [contact.id, contact]))

    for (const contact of incomingContacts) {
      nextById.set(contact.id, {
        ...nextById.get(contact.id),
        ...contact,
      })
    }

    return {
      contacts: [...nextById.values()],
      removals: state.removals,
      stats: {
        ...state.stats,
        updates: state.stats.updates + 1,
        lastUpdateAt: timestampLabel,
      },
    }
  }

  const removal = parseRadarRemovalPayload(parsed.payload)
  if (!removal) return state

  return {
    contacts: state.contacts.filter((contact) => contact.id !== removal.id),
    removals: [
      {
        ...removal,
        event: parsed.event,
        ts: timestampLabel,
        key: `${parsed.event}-${removal.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      },
      ...state.removals,
    ].slice(0, 100),
    stats: {
      ...state.stats,
      lastRemovalAt: timestampLabel,
    },
  }
}

export {
  createInitialRadarState,
  extractRadarMessage,
  parseRadar21Payload,
  parseRadarRemovalPayload,
  reduceRadarLog,
}
