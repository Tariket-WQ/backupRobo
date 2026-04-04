const NO_MAP = -1
const PORTAL_MAP_IDS = Object.freeze([3, 7, 11, 15, 19, 23, 27, 31])

const MAP_CONNECTIONS = [
  { mapId: 1, north: 2, east: NO_MAP, south: NO_MAP, west: NO_MAP, portals: [] },
  { mapId: 2, north: 3, east: NO_MAP, south: 1, west: NO_MAP, portals: [] },
  { mapId: 3, north: 4, east: NO_MAP, south: 2, west: NO_MAP, portals: PORTAL_MAP_IDS },
  { mapId: 4, north: NO_MAP, east: 5, south: 3, west: NO_MAP, portals: [] },
  { mapId: 5, north: NO_MAP, east: NO_MAP, south: 6, west: 4, portals: [] },
  { mapId: 6, north: 5, east: NO_MAP, south: 7, west: NO_MAP, portals: [] },
  { mapId: 7, north: 6, east: NO_MAP, south: 8, west: NO_MAP, portals: PORTAL_MAP_IDS },
  { mapId: 8, north: 7, east: 9, south: 35, west: NO_MAP, portals: [] },
  { mapId: 9, north: 10, east: NO_MAP, south: 36, west: 8, portals: [] },
  { mapId: 10, north: 11, east: NO_MAP, south: 9, west: NO_MAP, portals: [] },
  { mapId: 11, north: NO_MAP, east: 12, south: 10, west: NO_MAP, portals: PORTAL_MAP_IDS },
  { mapId: 12, north: NO_MAP, east: 13, south: NO_MAP, west: 11, portals: [] },
  { mapId: 13, north: NO_MAP, east: NO_MAP, south: 14, west: 12, portals: [] },
  { mapId: 14, north: 13, east: NO_MAP, south: 15, west: NO_MAP, portals: [] },
  { mapId: 15, north: 14, east: 16, south: NO_MAP, west: NO_MAP, portals: PORTAL_MAP_IDS },
  { mapId: 16, north: 17, east: NO_MAP, south: NO_MAP, west: 15, portals: [] },
  { mapId: 17, north: 18, east: NO_MAP, south: 16, west: NO_MAP, portals: [] },
  { mapId: 18, north: NO_MAP, east: 19, south: 17, west: NO_MAP, portals: [] },
  { mapId: 19, north: 20, east: NO_MAP, south: NO_MAP, west: 18, portals: PORTAL_MAP_IDS },
  { mapId: 20, north: NO_MAP, east: 21, south: 19, west: NO_MAP, portals: [] },
  { mapId: 21, north: NO_MAP, east: NO_MAP, south: 22, west: 20, portals: [] },
  { mapId: 22, north: 21, east: NO_MAP, south: 23, west: NO_MAP, portals: [] },
  { mapId: 23, north: 22, east: NO_MAP, south: 24, west: NO_MAP, portals: PORTAL_MAP_IDS },
  { mapId: 24, north: 23, east: 25, south: NO_MAP, west: NO_MAP, portals: [] },
  { mapId: 25, north: 26, east: NO_MAP, south: NO_MAP, west: 24, portals: [] },
  { mapId: 26, north: 27, east: NO_MAP, south: 25, west: NO_MAP, portals: [] },
  { mapId: 27, north: NO_MAP, east: 28, south: 26, west: NO_MAP, portals: PORTAL_MAP_IDS },
  { mapId: 28, north: 33, east: NO_MAP, south: 29, west: 27, portals: [] },
  { mapId: 29, north: 28, east: 30, south: NO_MAP, west: NO_MAP, portals: [] },
  { mapId: 30, north: 31, east: NO_MAP, south: NO_MAP, west: 29, portals: [] },
  { mapId: 31, north: 34, east: 32, south: 30, west: NO_MAP, portals: PORTAL_MAP_IDS },
  { mapId: 32, north: NO_MAP, east: NO_MAP, south: NO_MAP, west: 31, portals: [] },
  { mapId: 33, north: NO_MAP, east: 34, south: 28, west: NO_MAP, portals: [] },
  { mapId: 34, north: NO_MAP, east: NO_MAP, south: 31, west: 33, portals: [] },
  { mapId: 35, north: 8, east: 36, south: NO_MAP, west: NO_MAP, portals: [] },
  { mapId: 36, north: 9, east: NO_MAP, south: NO_MAP, west: 35, portals: [] },
]

const MAP_CONNECTIONS_BY_ID = Object.freeze(
  MAP_CONNECTIONS.reduce((acc, connection) => {
    acc[connection.mapId] = Object.freeze({ ...connection })
    return acc
  }, {})
)

function getMapConnection(mapId) {
  return MAP_CONNECTIONS_BY_ID[mapId] || null
}

function getAvailableDestinations(mapId) {
  const connection = getMapConnection(mapId)
  if (!connection) return []

  const destinations = [connection.north, connection.east, connection.south, connection.west]
    .filter((destination) => destination !== NO_MAP)

  return [...new Set([...destinations, ...connection.portals])]
}

module.exports = {
  NO_MAP,
  PORTAL_MAP_IDS,
  MAP_CONNECTIONS,
  MAP_CONNECTIONS_BY_ID,
  getMapConnection,
  getAvailableDestinations,
}
