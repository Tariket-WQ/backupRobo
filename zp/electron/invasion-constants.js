const INVASION_ISLAND_STATES = Object.freeze({
  STATUS_NONE: 0,
  STATUS_ATTACKED_BY_GUILD: 1,
  STATUS_PARLEY: 2,
  STATUS_ATTACK_LOCK: 3,
  STATUS_UNDER_ATTACK: 4,
})

const INVASION_ISLANDS = Object.freeze({
  BYRADES: Object.freeze({
    key: 'BYRADES',
    difficultId: 7,
    entranceHarbour: 7,
    name: 'Byrades',
  }),
  KANASSA: Object.freeze({
    key: 'KANASSA',
    difficultId: 8,
    entranceHarbour: 15,
    name: 'Kanassa',
  }),
  SKAND: Object.freeze({
    key: 'SKAND',
    difficultId: 9,
    entranceHarbour: 22,
    name: 'Skand',
  }),
})

const INVASION_ISLANDS_BY_DIFFICULT_ID = Object.freeze(
  Object.values(INVASION_ISLANDS).reduce((acc, island) => {
    acc[island.difficultId] = island
    return acc
  }, {})
)

const INVASION_ISLANDS_BY_ENTRANCE_HARBOUR = Object.freeze(
  Object.values(INVASION_ISLANDS).reduce((acc, island) => {
    acc[island.entranceHarbour] = island
    return acc
  }, {})
)

const INVASION_ISLAND_STATE_LABELS = Object.freeze({
  [INVASION_ISLAND_STATES.STATUS_NONE]: 'STATUS_NONE',
  [INVASION_ISLAND_STATES.STATUS_ATTACKED_BY_GUILD]: 'STATUS_ATTACKED_BY_GUILD',
  [INVASION_ISLAND_STATES.STATUS_PARLEY]: 'STATUS_PARLEY',
  [INVASION_ISLAND_STATES.STATUS_ATTACK_LOCK]: 'STATUS_ATTACK_LOCK',
  [INVASION_ISLAND_STATES.STATUS_UNDER_ATTACK]: 'STATUS_UNDER_ATTACK',
})

module.exports = {
  INVASION_ISLAND_STATES,
  INVASION_ISLAND_STATE_LABELS,
  INVASION_ISLANDS,
  INVASION_ISLANDS_BY_DIFFICULT_ID,
  INVASION_ISLANDS_BY_ENTRANCE_HARBOUR,
}
