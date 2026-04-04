const DEFAULT_MONSTER_TYPE_IDS = []

function normalizeMonsterTypeIds(input) {
  const source = Array.isArray(input)
    ? input
    : DEFAULT_MONSTER_TYPE_IDS

  return source
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value))
}

function isMonsterType(typeId, options) {
  const configuredTypes = normalizeMonsterTypeIds(options?.monsterTypeIds)
  if (configuredTypes.length === 0) return true

  const parsed = Number(typeId)
  if (!Number.isInteger(parsed)) return false
  return configuredTypes.includes(parsed)
}

function isAlive(entity) {
  return Number(entity?.currentHealth) > 0
}

function isPvpHostileTarget(entity) {
  return !!entity && isAlive(entity) && entity.isHuman === true && Number(entity.relationState) === 2
}

function isPvpNeutralOrHostileTarget(entity) {
  return !!entity &&
    isAlive(entity) &&
    entity.isHuman === true &&
    (Number(entity.relationState) === 1 || Number(entity.relationState) === 2)
}

function isPveHostileTarget(entity, options) {
  return !!entity &&
    isAlive(entity) &&
    entity.isHuman === false &&
    Number(entity.relationState) === 2 &&
    isMonsterType(entity.typeId, options)
}

function isPveFarmTarget(entity, options) {
  return !!entity &&
    isAlive(entity) &&
    entity.isHuman === false &&
    isMonsterType(entity.typeId, options)
}

function getDistanceToEntity(playerPosition, entity) {
  const playerX = Number(playerPosition?.x)
  const playerY = Number(playerPosition?.y)
  const entityX = Number(entity?.x)
  const entityY = Number(entity?.y)

  if (!Number.isFinite(playerX) || !Number.isFinite(playerY) || !Number.isFinite(entityX) || !Number.isFinite(entityY)) {
    return null
  }

  return Math.hypot(entityX - playerX, entityY - playerY)
}

function chooseCombatTarget(input) {
  const entities = Array.isArray(input?.entities) ? input.entities : []
  const mode = String(input?.mode || 'off')
  const currentTargetId = Number.isInteger(Number(input?.currentTargetId))
    ? Math.trunc(Number(input.currentTargetId))
    : null
  const rangePx = Number(input?.rangePx)
  const useRange = Number.isFinite(rangePx) && rangePx > 0
  const candidates = []

  for (const entity of entities) {
    const distance = getDistanceToEntity(input?.playerPosition, entity)
    if (useRange && distance != null && Number.isFinite(distance) && distance > rangePx) continue

    const pve = isPveFarmTarget(entity, input)
    const hostilePvp = isPvpHostileTarget(entity)
    const neutralOrHostilePvp = isPvpNeutralOrHostileTarget(entity)
    let priority = null
    let reason = null

    if (mode === 'full_pve' && pve) {
      priority = 2
      reason = 'nearest_farm_npc'
    } else if (mode === 'hostile_pvp' && hostilePvp) {
      priority = 1
      reason = 'nearest_hostile_player'
    } else if (mode === 'pve_hostile_pvp') {
      if (hostilePvp) {
        priority = 0
        reason = 'hostile_player_priority_over_pve'
      } else if (pve) {
        priority = 2
        reason = 'nearest_farm_npc'
      }
    } else if (mode === 'pve_all_pvp') {
      if (neutralOrHostilePvp) {
        priority = 0
        reason = Number(entity?.relationState) === 2
          ? 'hostile_player_priority_over_pve'
          : 'neutral_player_priority_over_pve'
      } else if (pve) {
        priority = 2
        reason = 'nearest_farm_npc'
      }
    }

    if (priority == null) continue

    candidates.push({
      entity,
      priority,
      reason,
      distance,
      currentHealth: Number(entity?.currentHealth),
      isCurrentTarget: currentTargetId != null && Number(entity?.objectId) === currentTargetId,
    })
  }

  if (candidates.length === 0) return null

  candidates.sort((left, right) => {
    const leftDistance = Number.isFinite(left.distance) ? left.distance : Number.POSITIVE_INFINITY
    const rightDistance = Number.isFinite(right.distance) ? right.distance : Number.POSITIVE_INFINITY

    if (left.priority !== right.priority) return left.priority - right.priority
    if (leftDistance !== rightDistance) return leftDistance - rightDistance

    const leftHealth = Number.isFinite(left.currentHealth) ? left.currentHealth : Number.POSITIVE_INFINITY
    const rightHealth = Number.isFinite(right.currentHealth) ? right.currentHealth : Number.POSITIVE_INFINITY
    if (leftHealth !== rightHealth) return leftHealth - rightHealth

    if (left.isCurrentTarget !== right.isCurrentTarget) {
      return left.isCurrentTarget ? -1 : 1
    }

    return Number(left.entity?.objectId || 0) - Number(right.entity?.objectId || 0)
  })

  const chosen = candidates[0].entity
  return {
    entity: chosen,
    reason: candidates[0].reason,
    distance: candidates[0].distance,
  }
}

module.exports = {
  DEFAULT_MONSTER_TYPE_IDS,
  normalizeMonsterTypeIds,
  isMonsterType,
  isAlive,
  isPvpHostileTarget,
  isPvpNeutralOrHostileTarget,
  isPveHostileTarget,
  isPveFarmTarget,
  chooseCombatTarget,
}
