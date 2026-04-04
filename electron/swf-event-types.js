const SWF_EVENT_TYPES = {
  PLAYER: 'player',
  PLAYER_POSITION: 'player_position',
  CURRENCY: 'currency',
  DEEPSEA: 'deepsea',
  BONUSMAP_INFO: 'bonusmap_info',
  BONUSMAP_REWARD: 'bonusmap_reward',
  BONUSMAP_SOCIAL: 'bonusmap_social',
  DEATH: 'death',
  LOOT: 'loot',
  ENTITY_REMOVE: 'entity_remove',
  ENTITY_REMOVED: 'entity_removed',
  ENTITY_SNAPSHOT: 'entity_snapshot',
  MAP_CONNECTION: 'map_connection',
  PORTAL: 'portal',
  MAP: 'map',
  MAP_OBJECT: 'map_object',
}

const SWF_EVENT_TYPE_LIST = Object.freeze(Object.values(SWF_EVENT_TYPES))

module.exports = {
  SWF_EVENT_TYPES,
  SWF_EVENT_TYPE_LIST,
}
