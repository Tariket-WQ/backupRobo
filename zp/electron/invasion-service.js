const {
  INVASION_ISLAND_STATES,
  INVASION_ISLAND_STATE_LABELS,
  INVASION_ISLANDS,
  INVASION_ISLANDS_BY_DIFFICULT_ID,
  INVASION_ISLANDS_BY_ENTRANCE_HARBOUR,
} = require('./invasion-constants')

function createInvasionService(deps) {
  const {
    executeGameCommand,
    notifyRenderer,
  } = deps

  const state = {
    invasions: {
      active: false,
      byDifficultId: {},
    },
    updatedAt: null,
    lastListRequestedAt: 0,
    lastDetailRequestedAtByDifficultId: {},
    requestLog: [],
  }

  function logRequest(kind, data) {
    const entry = {
      kind,
      ts: Date.now(),
      ...data,
    }
    state.requestLog.push(entry)
    if (state.requestLog.length > 200) {
      state.requestLog.splice(0, state.requestLog.length - 200)
    }
    console.log('[invasions]', kind, data || {})
  }

  function emitState() {
    notifyRenderer('invasions:state', getState())
  }

  function getNormalizedInvasions() {
    return Object.values(state.invasions.byDifficultId)
      .sort((a, b) => Number(a.difficultId || 0) - Number(b.difficultId || 0))
      .map((entry) => ({
        ...entry,
        guildIslandStateLabel: getGuildIslandStateLabel(entry.guildIslandState),
        ...getIslandMeta(entry),
      }))
  }

  function getState() {
    return {
      active: state.invasions.active,
      invasions: getNormalizedInvasions(),
      updatedAt: state.updatedAt,
      requestLog: state.requestLog.slice(-50).map((entry) => ({ ...entry })),
      constants: {
        guildIslandStates: INVASION_ISLAND_STATES,
        guildIslandStateLabels: INVASION_ISLAND_STATE_LABELS,
        islands: INVASION_ISLANDS,
      },
    }
  }

  function upsertInvasion(difficultId, patch) {
    if (!Number.isInteger(difficultId)) return null
    state.invasions.byDifficultId[difficultId] = {
      ...state.invasions.byDifficultId[difficultId],
      difficultId,
      ...patch,
    }
    state.updatedAt = Date.now()
    return state.invasions.byDifficultId[difficultId]
  }

  async function requestList() {
    logRequest('request_list', {})
    state.lastListRequestedAt = Date.now()
    const result = await executeGameCommand('requestInvasionList', [])
    emitState()
    return result
  }

  async function requestDetail(difficultId) {
    const parsedId = Number(difficultId)
    if (!Number.isInteger(parsedId)) {
      throw new Error('difficultId must be an integer')
    }

    logRequest('request_detail', { difficultId: parsedId })
    state.lastDetailRequestedAtByDifficultId[parsedId] = Date.now()
    const result = await executeGameCommand('requestInvasionDetail', [parsedId])
    emitState()
    return result
  }

  async function refresh() {
    await requestList()
    return getState()
  }

  async function ingestEvent(event) {
    if (!event || typeof event.type !== 'string') return null

    switch (event.type) {
      case 'invasion_status':
        state.invasions.active = event.active === true
        state.updatedAt = Date.now()
        emitState()
        return event

      case 'invasion_list': {
        const invasions = Array.isArray(event.invasions) ? event.invasions : []
        for (const invasion of invasions) {
          const difficultId = Number(invasion && invasion.difficultId)
          if (!Number.isInteger(difficultId)) continue
          upsertInvasion(difficultId, {
            guildIslandState: Number.isFinite(Number(invasion.guildIslandState)) ? Number(invasion.guildIslandState) : null,
            stateSecondsLeft: Number.isFinite(Number(invasion.stateSecondsLeft)) ? Number(invasion.stateSecondsLeft) : null,
          })
        }

        emitState()

        for (const invasion of invasions) {
          const difficultId = Number(invasion && invasion.difficultId)
          if (!Number.isInteger(difficultId)) continue
          try {
            await requestDetail(difficultId)
          } catch (error) {
            logRequest('request_detail_failed', { difficultId, error: error.message })
          }
        }
        return event
      }

      case 'invasion_detail': {
        const difficultId = Number(event.difficultId)
        if (!Number.isInteger(difficultId)) return event

        upsertInvasion(difficultId, {
          theme: Number.isFinite(Number(event.theme)) ? Number(event.theme) : null,
          entranceHarbour: Number.isFinite(Number(event.entranceHarbour)) ? Number(event.entranceHarbour) : null,
          guildLevel: Number.isFinite(Number(event.guildLevel)) ? Number(event.guildLevel) : null,
        })
        logRequest('detail_completed', { difficultId })
        emitState()
        return event
      }

      case 'invasion_list_request':
        logRequest('list_requested_by_client', {})
        return event

      case 'invasion_detail_request':
        logRequest('detail_requested_by_client', {
          difficultId: Number.isFinite(Number(event.difficultId)) ? Number(event.difficultId) : null,
        })
        return event

      default:
        return null
    }
  }

  return {
    getState,
    refresh,
    requestList,
    requestDetail,
    ingestEvent,
  }
}

function getGuildIslandStateLabel(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 'UNKNOWN'
  return INVASION_ISLAND_STATE_LABELS[parsed] || 'UNKNOWN'
}

function getIslandMeta(entry) {
  const byDifficulty = INVASION_ISLANDS_BY_DIFFICULT_ID[Number(entry?.difficultId)]
  const byHarbour = INVASION_ISLANDS_BY_ENTRANCE_HARBOUR[Number(entry?.entranceHarbour)]
  const island = byDifficulty || byHarbour || null

  if (!island) {
    return {
      islandKey: null,
      islandName: null,
    }
  }

  return {
    islandKey: island.key,
    islandName: island.name,
    islandEntranceHarbour: island.entranceHarbour,
  }
}

module.exports = createInvasionService
