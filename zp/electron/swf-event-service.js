const { SWF_EVENT_TYPES, SWF_EVENT_TYPE_LIST } = require('./swf-event-types')

const ALL_EVENTS_KEY = '__all__'
const UNKNOWN_EVENTS_KEY = '__unknown__'

function createInitialLogsByType() {
  const logs = {
    [ALL_EVENTS_KEY]: [],
    [UNKNOWN_EVENTS_KEY]: [],
  }

  for (const type of SWF_EVENT_TYPE_LIST) {
    logs[type] = []
  }

  return logs
}

function createSwfEventService(deps) {
  const {
    radar,
    worldNavigator,
    invasionService,
    notifyRenderer,
    sendOverlayLog,
  } = deps

  const logsByType = createInitialLogsByType()

  function parseConsoleMessage(message) {
    const text = String(message || '').replace(/\r?\n/g, '').trim()
    if (!text) return null

    const jsonStart = text.indexOf('{')
    if (jsonStart < 0) return null

    try {
      const parsed = JSON.parse(text.slice(jsonStart))
      return parsed && typeof parsed.type === 'string' ? parsed : null
    } catch (_) {
      return null
    }
  }

  function recordEvent(event, rawMessage) {
    const type = typeof event?.type === 'string' ? event.type : UNKNOWN_EVENTS_KEY
    const entry = {
      type,
      ts: Date.now(),
      rawMessage: typeof rawMessage === 'string' ? rawMessage : JSON.stringify(event),
      data: event,
    }

    if (!Array.isArray(logsByType[type])) {
      logsByType[type] = []
    }

    logsByType[type].push(entry)
    logsByType[ALL_EVENTS_KEY].push(entry)

    if (!SWF_EVENT_TYPE_LIST.includes(type)) {
      logsByType[UNKNOWN_EVENTS_KEY].push(entry)
    }

    return entry
  }

  function emitGenericEvent(event) {
    notifyRenderer('game:event', {
      key: 'console:' + event.type,
      data: event,
      ts: Date.now(),
    })
  }

  function handleKnownEvent(event) {
    radar.logEvent('console:' + event.type, event)

    switch (event.type) {
      case SWF_EVENT_TYPES.ENTITY_REMOVE:
      case SWF_EVENT_TYPES.ENTITY_REMOVED:
        sendOverlayLog({ key: event.type, data: event })
        emitGenericEvent(event)
        return

      case SWF_EVENT_TYPES.ENTITY_SNAPSHOT: {
        worldNavigator.ingestWorldEvent(event)
        const entities = radar.parseRadar(event)
        sendOverlayLog({ key: SWF_EVENT_TYPES.ENTITY_SNAPSHOT, data: event })
        notifyRenderer('radar:update', { entities, raw: event })
        return
      }

      case SWF_EVENT_TYPES.MAP_CONNECTION:
      case SWF_EVENT_TYPES.PORTAL:
      case SWF_EVENT_TYPES.MAP:
      case SWF_EVENT_TYPES.MAP_OBJECT:
      case SWF_EVENT_TYPES.PLAYER:
      case SWF_EVENT_TYPES.PLAYER_POSITION:
        worldNavigator.ingestWorldEvent(event)
        emitGenericEvent(event)
        return

      case SWF_EVENT_TYPES.INVASION_LIST_REQUEST:
      case SWF_EVENT_TYPES.INVASION_LIST:
      case SWF_EVENT_TYPES.INVASION_DETAIL_REQUEST:
      case SWF_EVENT_TYPES.INVASION_DETAIL:
      case SWF_EVENT_TYPES.INVASION_STATUS:
        Promise.resolve(invasionService?.ingestEvent?.(event)).catch(() => {})
        emitGenericEvent(event)
        return

      case SWF_EVENT_TYPES.CURRENCY:
      case SWF_EVENT_TYPES.DEEPSEA:
      case SWF_EVENT_TYPES.BONUSMAP_INFO:
      case SWF_EVENT_TYPES.BONUSMAP_REWARD:
      case SWF_EVENT_TYPES.BONUSMAP_SOCIAL:
      case SWF_EVENT_TYPES.DEATH:
      case SWF_EVENT_TYPES.LOOT:
      default:
        emitGenericEvent(event)
        return
    }
  }

  function ingestConsoleMessage(message) {
    const event = parseConsoleMessage(message)
    if (!event) return null

    recordEvent(event, message)
    handleKnownEvent(event)
    notifyRenderer('swf:event', { type: event.type, data: event, ts: Date.now() })
    return event
  }

  function ingestEvent(event, rawMessage) {
    if (!event || typeof event.type !== 'string') return null

    recordEvent(event, rawMessage)
    handleKnownEvent(event)
    notifyRenderer('swf:event', { type: event.type, data: event, ts: Date.now() })
    return event
  }

  function getState() {
    return {
      knownTypes: SWF_EVENT_TYPE_LIST,
      totals: Object.fromEntries(
        Object.entries(logsByType).map(([key, value]) => [key, value.length]),
      ),
      latestByType: Object.fromEntries(
        Object.entries(logsByType).map(([key, value]) => [key, value[value.length - 1] || null]),
      ),
    }
  }

  function getLogs(type) {
    if (!type) return [...logsByType[ALL_EVENTS_KEY]]
    return Array.isArray(logsByType[type]) ? [...logsByType[type]] : []
  }

  function clearLogs(type) {
    if (!type) {
      const nextLogs = createInitialLogsByType()
      for (const key of Object.keys(nextLogs)) {
        logsByType[key] = nextLogs[key]
      }
      for (const key of Object.keys(logsByType)) {
        if (!(key in nextLogs)) delete logsByType[key]
      }
      return true
    }

    logsByType[ALL_EVENTS_KEY] = logsByType[ALL_EVENTS_KEY].filter((entry) => entry.type !== type)

    if (type === UNKNOWN_EVENTS_KEY) {
      logsByType[UNKNOWN_EVENTS_KEY] = []
      return true
    }

    if (!SWF_EVENT_TYPE_LIST.includes(type)) {
      logsByType[UNKNOWN_EVENTS_KEY] = logsByType[UNKNOWN_EVENTS_KEY].filter((entry) => entry.type !== type)
    }

    if (!Array.isArray(logsByType[type])) {
      logsByType[type] = []
      return true
    }

    logsByType[type] = []
    return true
  }

  return {
    ingestConsoleMessage,
    ingestEvent,
    getState,
    getLogs,
    clearLogs,
  }
}

module.exports = createSwfEventService
