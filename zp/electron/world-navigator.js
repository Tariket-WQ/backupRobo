const {
  NO_MAP,
  PORTAL_MAP_IDS,
  getMapConnection,
} = require('./map-constants')

const state = {
  currentMapId: null,
  currentMapMeta: null,
  currentMapPortals: [],
  currentMapObjects: [],
  entities: [],
  playerProfile: null,
  playerPosition: null,
  lastMapConnectionEvent: null,
  lastPortalEventsByMapId: {},
}

let latestObservedMapId = null

function toRelationState(value) {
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

function normalizeSnapshotEntity(entity) {
  if (!entity || typeof entity !== 'object') return {}

  const relationState = toRelationState(entity.relationState)
  const x = Number(entity.x)
  const y = Number(entity.y)
  const nextX = Number(entity.nextX)
  const nextY = Number(entity.nextY)
  const typeId = Number(entity.typeId)
  const currentHealth = Number(entity.currentHealth)
  const maxHealth = Number(entity.maxHealth)

  return {
    ...entity,
    objectId: toPositiveInt(entity.objectId),
    displayName: typeof entity.displayName === 'string' ? entity.displayName : '',
    x: Number.isFinite(x) ? x : null,
    y: Number.isFinite(y) ? y : null,
    nextX: Number.isFinite(nextX) ? nextX : null,
    nextY: Number.isFinite(nextY) ? nextY : null,
    relationState,
    isHuman: entity.isHuman === true,
    typeId: Number.isFinite(typeId) ? Math.trunc(typeId) : null,
    currentHealth: Number.isFinite(currentHealth) ? currentHealth : null,
    maxHealth: Number.isFinite(maxHealth) ? maxHealth : null,
    relationStateLabel: relationStateToLabel(relationState),
    isHostile: relationState === 2,
    isNeutral: relationState === 1,
    isFriendly: relationState === 0,
    isAlive: Number.isFinite(currentHealth) ? currentHealth > 0 : false,
  }
}

function normalizeWorldEvent(rawEvent) {
  if (!rawEvent) return null

  if (typeof rawEvent === 'string') {
    const trimmed = rawEvent.trim()
    const jsonStart = trimmed.indexOf('{')
    if (jsonStart < 0) return null
    try {
      return JSON.parse(trimmed.slice(jsonStart))
    } catch (_) {
      return null
    }
  }

  if (typeof rawEvent === 'object') return rawEvent
  return null
}

function ingestWorldEvent(rawEvent) {
  const event = normalizeWorldEvent(rawEvent)
  if (!event || typeof event.type !== 'string') return null

  if (event.type === 'map') {
    const nextMapId = toPositiveInt(event.mapId)
    if (nextMapId == null) return null

    const previousMapId = state.currentMapId
    state.currentMapId = nextMapId
    latestObservedMapId = nextMapId
    state.currentMapMeta = { ...event }
    state.entities = []

    if (previousMapId !== nextMapId) {
      state.currentMapObjects = []
      state.currentMapPortals = Array.isArray(state.lastPortalEventsByMapId[nextMapId])
        ? [...state.lastPortalEventsByMapId[nextMapId]]
        : []
    }

    return event
  }

  if (event.type === 'map_connection') {
    state.lastMapConnectionEvent = { ...event }
    return event
  }

  if (event.type === 'portal') {
    const currentMapId = state.currentMapId
    if (currentMapId != null) {
      if (!Array.isArray(state.lastPortalEventsByMapId[currentMapId])) {
        state.lastPortalEventsByMapId[currentMapId] = []
      }

      const destinationMapId = toPositiveInt(event.destinationMapId)
      const portalEntry = {
        destinationMapId,
        cost: typeof event.cost === 'number' ? event.cost : 0,
      }

      const nextPortalEvents = state.lastPortalEventsByMapId[currentMapId]
        .filter((item) => item.destinationMapId !== destinationMapId)
      nextPortalEvents.push(portalEntry)

      state.lastPortalEventsByMapId[currentMapId] = nextPortalEvents.sort((a, b) => a.destinationMapId - b.destinationMapId)
      if (currentMapId === state.currentMapId) {
        state.currentMapPortals = [...state.lastPortalEventsByMapId[currentMapId]]
      }
    }
    return event
  }

  if (event.type === 'map_object') {
    const eventMapId = toPositiveInt(event.mapId)
    if (eventMapId == null || eventMapId !== state.currentMapId) return event

    const normalizedObject = {
      ...event,
      objectId: toPositiveInt(event.objectId),
      x: typeof event.x === 'number' ? event.x : null,
      y: typeof event.y === 'number' ? event.y : null,
      typeName: String(event.objectTypeName || event.typeName || '').toLowerCase(),
    }

    state.currentMapObjects = state.currentMapObjects
      .filter((item) => item.objectId !== normalizedObject.objectId)
    state.currentMapObjects.push(normalizedObject)
    return event
  }

  if (event.type === 'player') {
    const userId = toPositiveInt(event.userId)
    state.playerProfile = {
      userId,
      userName: typeof event.userName === 'string' ? event.userName : null,
    }
    updatePlayerPositionFromEntities()
    return event
  }

  if (event.type === 'player_position') {
    const objectId = toPositiveInt(event.objectId)
    const x = Number(event.x)
    const y = Number(event.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return event

    state.playerPosition = {
      x,
      y,
      objectId,
      displayName: state.playerProfile && typeof state.playerProfile.userName === 'string'
        ? state.playerProfile.userName
        : null,
      source: 'player_position',
    }
    return event
  }

  if (event.type === 'entity_snapshot') {
    state.entities = Array.isArray(event.entities)
      ? event.entities.map((entity) => normalizeSnapshotEntity(entity))
      : []
    if (!state.playerPosition || state.playerPosition.source !== 'player_position') {
      updatePlayerPositionFromEntities()
    }
    return event
  }

  return event
}

function planRoute(input) {
  const targetMapId = toPositiveInt(input && input.targetMapId)
  const useWhirlwinds = input?.useWhirlwinds !== false
  const useHydros = useWhirlwinds && input?.useHydros === true
  const currentMapId = state.currentMapId

  if (targetMapId == null || targetMapId < 1 || targetMapId > 32) {
    return buildResult('targetMapId inválido', {
      currentMapId,
      targetMapId: input && input.targetMapId,
      useWhirlwinds,
      useHydros,
      route: [],
      nextMapId: null,
      nextAction: null,
      targetWorldPosition: null,
      usedPortal: false,
    })
  }

  if (currentMapId == null) {
    return buildResult('sin mapa actual observado todavía', {
      currentMapId: null,
      targetMapId,
      useWhirlwinds,
      useHydros,
      route: [],
      nextMapId: null,
      nextAction: null,
      targetWorldPosition: null,
      usedPortal: false,
    })
  }

  if (currentMapId === targetMapId) {
    return buildResult('ya estás en el mapa destino', {
      currentMapId,
      targetMapId,
      useWhirlwinds,
      useHydros,
      route: [currentMapId],
      nextMapId: currentMapId,
      nextAction: null,
      targetWorldPosition: null,
      usedPortal: false,
    })
  }

  const routeInfo = bfsShortestRoute(currentMapId, targetMapId, { useWhirlwinds, useHydros })
  if (!routeInfo) {
    return buildResult('no existe ruta lógica al destino', {
      currentMapId,
      targetMapId,
      useWhirlwinds,
      useHydros,
      route: [currentMapId],
      nextMapId: null,
      nextAction: null,
      targetWorldPosition: null,
      usedPortal: false,
    })
  }

  const route = routeInfo.route
  const nextMapId = route[1] ?? null
  const nextAction = routeInfo.firstStepType || null
  const nextDirection = resolveNextDirection(currentMapId, nextMapId, nextAction)
  const targetWorldPosition = resolveTargetWorldPosition(nextAction)
  const usedPortal = nextAction === 'portal'

  return buildResult('ruta calculada', {
    currentMapId,
    targetMapId,
    useWhirlwinds,
    useHydros,
    route,
    nextMapId,
    nextAction,
    nextDirection,
    targetWorldPosition,
    usedPortal,
  })
}

function bfsShortestRoute(currentMapId, targetMapId, options) {
  const queue = [currentMapId]
  const parent = new Map([[currentMapId, null]])
  const stepType = new Map()
  const useWhirlwinds = options?.useWhirlwinds !== false
  const useHydros = useWhirlwinds && options?.useHydros === true

  while (queue.length > 0) {
    const mapId = queue.shift()
    if (mapId === targetMapId) break

    for (const neighbor of getNeighbors(mapId, targetMapId, { useWhirlwinds, useHydros })) {
      if (parent.has(neighbor.mapId)) continue
      parent.set(neighbor.mapId, mapId)
      stepType.set(neighbor.mapId, neighbor.action)
      queue.push(neighbor.mapId)
    }
  }

  if (!parent.has(targetMapId)) return null

  const route = []
  let cursor = targetMapId
  while (cursor != null) {
    route.push(cursor)
    cursor = parent.get(cursor)
  }
  route.reverse()

  const firstStepType = route.length > 1 ? stepType.get(route[1]) || null : null
  return { route, firstStepType }
}

function getNeighbors(mapId, targetMapId, options) {
  const connection = getMapConnection(mapId)
  if (!connection) return []
  const useWhirlwinds = options?.useWhirlwinds !== false
  const useHydros = useWhirlwinds && options?.useHydros === true

  const neighbors = []
  const pushNeighbor = (destinationMapId, action) => {
    if (destinationMapId === NO_MAP || !Number.isInteger(destinationMapId)) return
    neighbors.push({ mapId: destinationMapId, action })
  }

  const portalDestinations = useHydros
    ? getHydroPortalDestinations(mapId, targetMapId)
    : (Array.isArray(connection.portals) ? connection.portals : (PORTAL_MAP_IDS.includes(mapId) ? PORTAL_MAP_IDS : []))

  if (useWhirlwinds) {
    for (const destinationMapId of portalDestinations) {
      pushNeighbor(destinationMapId, 'portal')
    }
  }

  pushNeighbor(connection.north, 'sail')
  pushNeighbor(connection.east, 'sail')
  pushNeighbor(connection.south, 'sail')
  pushNeighbor(connection.west, 'sail')

  return neighbors
}

function getHydroPortalDestinations(mapId, targetMapId) {
  if (!PORTAL_MAP_IDS.includes(mapId)) return []

  const targetPortalMapId = getNearestPortalMapId(targetMapId)
  if (!Number.isInteger(targetPortalMapId) || targetPortalMapId === mapId) return []

  const nextPortalMapId = targetPortalMapId > mapId ? mapId + 4 : mapId - 4
  return PORTAL_MAP_IDS.includes(nextPortalMapId) ? [nextPortalMapId] : []
}

function getNearestPortalMapId(targetMapId) {
  if (!Number.isInteger(targetMapId)) return null

  let bestPortalMapId = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const portalMapId of PORTAL_MAP_IDS) {
    const distance = Math.abs(portalMapId - targetMapId)
    if (distance < bestDistance) {
      bestDistance = distance
      bestPortalMapId = portalMapId
    }
  }

  return bestPortalMapId
}

function resolveTargetWorldPosition(nextAction) {
  if (nextAction === 'portal') {
    const portalObject = findMapObjectByType('portal')
    if (portalObject && portalObject.x != null && portalObject.y != null) {
      return { x: portalObject.x, y: portalObject.y }
    }
  }

  return null
}

function resolveNextDirection(currentMapId, nextMapId, nextAction) {
  if (nextAction !== 'sail' || !Number.isInteger(currentMapId) || !Number.isInteger(nextMapId)) {
    return null
  }

  const connection = getMapConnection(currentMapId)
  if (!connection) return null

  if (connection.north === nextMapId) return 'north'
  if (connection.east === nextMapId) return 'east'
  if (connection.south === nextMapId) return 'south'
  if (connection.west === nextMapId) return 'west'
  return null
}

function findMapObjectByType(typeName) {
  const normalized = String(typeName || '').toLowerCase()
  return state.currentMapObjects.find((item) => item.typeName === normalized) || null
}

function getState() {
  return {
    currentMapId: state.currentMapId,
    latestObservedMapId,
    currentMapMeta: state.currentMapMeta ? { ...state.currentMapMeta } : null,
    currentMapPortals: state.currentMapPortals.map((item) => ({ ...item })),
    currentMapObjects: state.currentMapObjects.map((item) => ({ ...item })),
    entities: state.entities.map((item) => ({ ...item })),
    playerProfile: state.playerProfile ? { ...state.playerProfile } : null,
    playerPosition: state.playerPosition ? { ...state.playerPosition } : null,
    lastMapConnectionEvent: state.lastMapConnectionEvent ? { ...state.lastMapConnectionEvent } : null,
  }
}

function getCurrentMapId() {
  return latestObservedMapId
}

function reset() {
  state.currentMapId = null
  latestObservedMapId = null
  state.currentMapMeta = null
  state.currentMapPortals = []
  state.currentMapObjects = []
  state.entities = []
  state.playerProfile = null
  state.playerPosition = null
  state.lastMapConnectionEvent = null
  state.lastPortalEventsByMapId = {}
}

function updatePlayerPositionFromEntities() {
  const playerId = state.playerProfile && Number.isInteger(state.playerProfile.userId)
    ? state.playerProfile.userId
    : null
  const playerName = state.playerProfile && typeof state.playerProfile.userName === 'string'
    ? state.playerProfile.userName.trim().toLowerCase()
    : ''

  if (!Array.isArray(state.entities) || state.entities.length === 0) {
    state.playerPosition = null
    return
  }

  let matched = null
  for (const entity of state.entities) {
    if (!entity || typeof entity !== 'object') continue
    const objectId = toPositiveInt(entity.objectId)
    const displayName = typeof entity.displayName === 'string'
      ? entity.displayName.trim().toLowerCase()
      : ''

    if (playerId != null && objectId === playerId) {
      matched = entity
      break
    }

    if (!matched && playerName && displayName && displayName === playerName) {
      matched = entity
    }
  }

  if (!matched) {
    state.playerPosition = null
    return
  }

  const x = Number(matched.x)
  const y = Number(matched.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    state.playerPosition = null
    return
  }

  state.playerPosition = {
    x,
    y,
    objectId: toPositiveInt(matched.objectId),
    displayName: typeof matched.displayName === 'string' ? matched.displayName : null,
    source: 'entity_snapshot',
  }
}

function buildResult(thought, stateUpdate) {
  return {
    thought,
    state_update: stateUpdate,
    action: null,
    priority: 'high',
  }
}

function toPositiveInt(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return Math.trunc(parsed)
}

module.exports = {
  ingestWorldEvent,
  normalizeWorldEvent,
  planRoute,
  getCurrentMapId,
  getState,
  reset,
}
