const { NAVIGATION_EDGE_GROUPS } = require('./navigation-points')

const MOVE_ARRIVAL_DISTANCE = 220
const EDGE_JUMP_DISTANCE = 260
const JUMP_MAP_WAIT_TIMEOUT_MS = 10000
const JUMP_RETRY_BLOCK_MS = 12000
const NAVIGATION_TICK_MS = 1000
const MOVE_RETRY_INTERVAL_MS = 12000
const ARRIVAL_CHECK_INTERVAL_MS = 5000
const EDGE_ZONE_MARGIN = 220
const EDGE_LANE_TOLERANCE = 420
const EDGE_AXIS_TOLERANCE = 240

function createNavigationService(deps) {
  const {
    worldNavigator,
    executeGameCommand,
    getPlayerPos,
    notifyRenderer,
  } = deps

  const state = {
    enabled: false,
    targetMapId: null,
    finalTargetType: null,
    useWhirlwinds: true,
    useHydros: false,
    lastPlan: null,
    lastCommandAt: 0,
    lastCommandResult: null,
    lastError: null,
    pendingTransition: null,
    arrivalConfirmed: false,
    lastMoveDispatchAt: 0,
    lastArrivalCheckAt: 0,
    jumpRetryBlockedUntil: 0,
  }

  let timer = null

  function emitState() {
    notifyRenderer('navigation:state', getState())
  }

  function getState() {
    return {
      enabled: state.enabled,
      targetMapId: state.targetMapId,
      finalTargetType: state.finalTargetType,
      useWhirlwinds: state.useWhirlwinds,
      useHydros: state.useHydros,
      lastPlan: state.lastPlan,
      lastCommandAt: state.lastCommandAt,
      lastCommandResult: state.lastCommandResult,
      lastError: state.lastError,
      pendingTransition: state.pendingTransition ? { ...state.pendingTransition } : null,
      arrivalConfirmed: state.arrivalConfirmed,
      lastMoveDispatchAt: state.lastMoveDispatchAt,
      lastArrivalCheckAt: state.lastArrivalCheckAt,
      jumpRetryBlockedUntil: state.jumpRetryBlockedUntil,
    }
  }

  function stop(reason) {
    if (timer) {
      clearInterval(timer)
      timer = null
    }

    state.enabled = false
    state.targetMapId = null
    state.finalTargetType = null
    state.useWhirlwinds = true
    state.useHydros = false
    state.pendingTransition = null
    state.arrivalConfirmed = false
    state.lastMoveDispatchAt = 0
    state.lastArrivalCheckAt = 0
    state.jumpRetryBlockedUntil = 0
    if (reason) {
      state.lastCommandResult = { ok: true, reason }
    }
    emitState()
    return getState()
  }

  function convertScreenToWorldCoordinates(input) {
    const stageX = Number(input && input.stageX)
    const stageY = Number(input && input.stageY)
    const zoomFactor = Number(input && input.zoomFactor)
    const worldX = Number(input && input.worldX)
    const worldY = Number(input && input.worldY)

    if (
      !Number.isFinite(stageX) ||
      !Number.isFinite(stageY) ||
      !Number.isFinite(zoomFactor) ||
      !Number.isFinite(worldX) ||
      !Number.isFinite(worldY)
    ) {
      return null
    }

    return {
      x: stageX * zoomFactor - worldX,
      y: stageY * zoomFactor - worldY,
      coordinateSpace: 'world',
      source: 'screen-converted',
    }
  }

  function resolveWorldMoveTarget(planState) {
    const target = planState && planState.targetWorldPosition
    if (target && Number.isFinite(Number(target.x)) && Number.isFinite(Number(target.y))) {
      return {
        x: Number(target.x),
        y: Number(target.y),
        coordinateSpace: 'world',
        source: 'targetWorldPosition',
      }
    }

    const directionalTarget = resolveDirectionalSailTarget(planState)
    if (directionalTarget) return directionalTarget

    const converted = convertScreenToWorldCoordinates(planState && planState.targetScreenPosition)
    if (converted) return converted

    return null
  }

  function resolveFinalTarget() {
    if (state.finalTargetType !== 'harbour') return null

    const worldState = worldNavigator.getState()
    const currentMapObjects = Array.isArray(worldState?.currentMapObjects)
      ? worldState.currentMapObjects
      : []

    const harbourObject = currentMapObjects.find((item) => {
      const typeName = String(item?.typeName || '').toLowerCase()
      return typeName.indexOf('harbour') >= 0 || typeName.indexOf('harbor') >= 0
    })

    if (!harbourObject) return null

    const x = Number(harbourObject.x)
    const y = Number(harbourObject.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null

    return {
      x,
      y,
      coordinateSpace: 'world',
      source: 'final-harbour',
      objectId: harbourObject.objectId ?? null,
      objectTypeName: harbourObject.objectTypeName || harbourObject.typeName || null,
    }
  }

  function resolveDirectionalSailTarget(planState) {
    if (!planState || planState.nextAction !== 'sail') return null

    const direction = String(planState.nextDirection || '')
    const points = NAVIGATION_EDGE_GROUPS[direction]
    if (!Array.isArray(points) || points.length === 0) return null

    const pos = getNormalizedPlayerPos()
    const currentX = Number(pos && pos.x)
    const currentY = Number(pos && pos.y)
    const axisReference = direction === 'north' || direction === 'south'
      ? (Number.isFinite(currentX) ? currentX : 5000)
      : (Number.isFinite(currentY) ? currentY : 5000)

    let bestPoint = points[0]
    let bestDistance = Number.POSITIVE_INFINITY

    for (const point of points) {
      const axisValue = direction === 'north' || direction === 'south' ? point.x : point.y
      const distance = Math.abs(axisValue - axisReference)
      if (distance < bestDistance) {
        bestDistance = distance
        bestPoint = point
      }
    }

    return {
      x: bestPoint.x,
      y: bestPoint.y,
      coordinateSpace: 'world',
      source: 'edge-' + direction,
      referencePointKey: bestPoint.key || null,
      referencePoint: bestPoint,
    }
  }

  async function executeMove(planState) {
    const target = resolveWorldMoveTarget(planState)
    if (!target) {
      state.lastError = 'No world movement target available yet'
      return { ok: false, error: state.lastError }
    }

    const pos = getNormalizedPlayerPos()
    if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
      const distance = Math.hypot(target.x - pos.x, target.y - pos.y)
      const allowEdgeApproach = typeof target.source === 'string' && target.source.indexOf('edge-') === 0
      if (!allowEdgeApproach && distance < 180) {
        state.lastCommandResult = {
          ok: true,
          skipped: true,
          reason: 'Already close to target',
          distance,
          coordinateSpace: 'world',
          target,
          spamMove: false,
        }
        return { ok: true, skipped: true, distance, target }
      }
    }

    const attempts = [
      ['moveTo21', [Math.trunc(target.x), Math.trunc(target.y)]],
      ['moveTo', [Math.trunc(target.x), Math.trunc(target.y)]],
    ]

    let lastError = null
    for (const [method, args] of attempts) {
      const result = await executeGameCommand(method, args)
      if (!result || !result.error) {
        state.lastCommandAt = Date.now()
        state.lastMoveDispatchAt = state.lastCommandAt
        state.lastError = null
        state.lastCommandResult = {
          ok: true,
          method,
          args,
          result,
          coordinateSpace: 'world',
          target,
          nextAction: planState?.nextAction || null,
          nextMapId: planState?.nextMapId || null,
          spamMove: true,
        }
        return { ok: true, method, args, target, result }
      }
      lastError = result.error
    }

    state.lastError = lastError || 'Move command failed'
    state.lastCommandResult = {
      ok: false,
      error: state.lastError,
    }
    return { ok: false, error: state.lastError }
  }

  function isReadyToJump(planState, target) {
    const rawPos = getPlayerPos()
    const pos = getNormalizedPlayerPos(rawPos)  
    if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') {
      state.lastCommandResult = {
        ok: false,
        waitingForArrival: true,
        reason: 'Player position unavailable or invalid',
        nextAction: planState?.nextAction || null,
        currentMapId: planState?.currentMapId || null,
        nextMapId: planState?.nextMapId || null,
        target,
        rawPlayerPos: rawPos || null,
        playerPos: pos || null,
      }
      return false
    }

    const distance = Math.hypot(target.x - pos.x, target.y - pos.y)
    const isEdgeTarget = typeof target.source === 'string' && target.source.indexOf('edge-') === 0
    const directionalArrival = isEdgeTarget
      ? resolveEdgeArrival(planState, target, pos)
      : null
    const threshold = isEdgeTarget ? EDGE_JUMP_DISTANCE : MOVE_ARRIVAL_DISTANCE
    const ready = directionalArrival ? directionalArrival.ready : distance <= threshold

    state.lastCommandResult = {
      ok: true,
      waitingForArrival: true,
      distance,
      threshold,
      readyToJump: ready,
      nextAction: planState?.nextAction || null,
      currentMapId: planState?.currentMapId || null,
      nextMapId: planState?.nextMapId || null,
      target,
      spamMove: true,
      arrivalCheck: directionalArrival,
      rawPlayerPos: rawPos || null,
      playerPos: pos,
    }

    return ready
  }

  function shouldCheckArrival() {
    return Date.now() - state.lastArrivalCheckAt >= ARRIVAL_CHECK_INTERVAL_MS
  }

  function shouldDispatchMove() {
    return Date.now() - state.lastMoveDispatchAt >= MOVE_RETRY_INTERVAL_MS
  }

  function resolveEdgeArrival(planState, target, pos) {
    const direction = String(planState?.nextDirection || '')
    const x = Number(pos && pos.x)
    const y = Number(pos && pos.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null

    const targetX = Number(target && target.x)
    const targetY = Number(target && target.y)
    if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) return null

    let edgeReached = false
    let laneDelta = null
    let axisDelta = null

    switch (direction) {
      case 'north':
        axisDelta = Math.abs(y - targetY)
        edgeReached = y <= targetY + EDGE_ZONE_MARGIN
        laneDelta = Math.abs(x - targetX)
        break
      case 'south':
        axisDelta = Math.abs(y - targetY)
        edgeReached = y >= targetY - EDGE_ZONE_MARGIN
        laneDelta = Math.abs(x - targetX)
        break
      case 'east':
        axisDelta = Math.abs(x - targetX)
        edgeReached = x >= targetX - EDGE_ZONE_MARGIN
        laneDelta = Math.abs(y - targetY)
        break
      case 'west':
        axisDelta = Math.abs(x - targetX)
        edgeReached = x <= targetX + EDGE_ZONE_MARGIN
        laneDelta = Math.abs(y - targetY)
        break
      default:
        return null
    }

    const laneAligned = laneDelta <= EDGE_LANE_TOLERANCE
    const axisAligned = axisDelta <= EDGE_AXIS_TOLERANCE

    return {
      direction,
      edgeReached,
      laneDelta,
      axisDelta,
      laneTolerance: EDGE_LANE_TOLERANCE,
      axisTolerance: EDGE_AXIS_TOLERANCE,
      laneAligned,
      axisAligned,
      ready: !!edgeReached && laneAligned && axisAligned,
      playerPos: { x, y },
    }
  }

  function getNormalizedPlayerPos(rawPos) {
    const proxyPos = normalizePos(rawPos || getPlayerPos(), 'proxy')
    if (proxyPos) return proxyPos

    const worldState = worldNavigator.getState()
    const snapshotPos = normalizePos(worldState && worldState.playerPosition, 'entity_snapshot')
    if (snapshotPos) return snapshotPos

    return null
  }

  function normalizePos(pos, source) {
    if (!pos || typeof pos !== 'object') return null

    const x = Number(pos.x)
    const y = Number(pos.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    if (x === 0 && y === 0) return null

    return { x, y, source }
  }

  async function executeJump(planState) {
    const nextAction = planState?.nextAction || null
    const currentMapId = planState?.currentMapId || null
    const nextMapId = planState?.nextMapId || null

    if (nextAction !== 'sail' && nextAction !== 'portal' && nextAction !== 'travel') {
      return { ok: false, error: 'jumpMap21 only applies to sail/portal/travel' }
    }

    const args = nextAction === 'sail' ? [] : [nextMapId]
    const callText = args.length > 0 ? 'jumpMap21(' + String(nextMapId) + ')' : 'jumpMap21()'    
    const result = await executeGameCommand('jumpMap21', args)
    state.lastCommandAt = Date.now()

    if (result && result.error) {
      state.lastError = result.error
      state.lastCommandResult = {
        ok: false,
        method: 'jumpMap21',
        call: callText,
        nextAction,
        currentMapId,
        nextMapId,
        error: result.error,
      }
      return { ok: false, error: result.error }
    }

    state.pendingTransition = {
      startedAt: Date.now(),
      expectedMapId: nextMapId,
      currentMapId,
      nextMapId,
      nextAction,
      call: callText,
    }
    state.lastError = null
    state.lastCommandResult = {
      ok: true,
      method: 'jumpMap21',
      call: callText,
      waitingForMapEvent: true,
      nextAction,
      currentMapId,
      nextMapId,
      result,
    }
    return { ok: true }
  }

  function handlePendingTransition(planState) {
    const pending = state.pendingTransition
    if (!pending) return false

    if (planState?.currentMapId === pending.expectedMapId) {
      state.pendingTransition = null
      state.arrivalConfirmed = false
      state.jumpRetryBlockedUntil = 0
      state.lastError = null
      state.lastPlan = worldNavigator.planRoute({
        targetMapId: state.targetMapId,
        useWhirlwinds: state.useWhirlwinds,
        useHydros: state.useHydros,
      })
      state.lastCommandResult = {
        ok: true,
        completed: true,
        reason: 'Map transition confirmed by map event',
        call: pending.call,
        nextAction: pending.nextAction,
        currentMapId: planState.currentMapId,
        nextMapId: pending.nextMapId,
        refreshedNextMapId: state.lastPlan?.state_update?.nextMapId ?? null,
      }
      return true
    }

    const elapsed = Date.now() - pending.startedAt
    if (elapsed >= JUMP_MAP_WAIT_TIMEOUT_MS) {
      state.pendingTransition = null
      state.arrivalConfirmed = false
      state.lastArrivalCheckAt = 0
      state.lastMoveDispatchAt = 0
      state.jumpRetryBlockedUntil = Date.now() + JUMP_RETRY_BLOCK_MS
      state.lastError = 'Map change was not confirmed by map event'
      state.lastCommandResult = {
        ok: false,
        timeout: true,
        error: state.lastError,
        call: pending.call,
        nextAction: pending.nextAction,
        currentMapId: planState?.currentMapId || pending.currentMapId,
        nextMapId: pending.nextMapId,
        waitedMs: elapsed,
        retryJumpInMs: JUMP_RETRY_BLOCK_MS,
      }
      return true
    }

    state.lastError = null
    state.lastCommandResult = {
      ok: true,
      waitingForMapEvent: true,
      call: pending.call,
      nextAction: pending.nextAction,
      currentMapId: planState?.currentMapId || pending.currentMapId,
      nextMapId: pending.nextMapId,
      waitedMs: elapsed,
    }
    return true
  }

  async function tick() {
    if (!state.enabled || state.targetMapId == null) return

    try {
      const plan = worldNavigator.planRoute({
        targetMapId: state.targetMapId,
        useWhirlwinds: state.useWhirlwinds,
        useHydros: state.useHydros,
      })
      state.lastPlan = plan

      const planState = plan?.state_update || null
      if (!planState) {
        state.lastError = 'Route planner did not return state_update'
        emitState()
        return
      }

      if (planState.currentMapId === state.targetMapId) {
        const finalTarget = resolveFinalTarget()
        if (!finalTarget) {
          stop('Target reached')
          return
        }

        const pos = getNormalizedPlayerPos()
        const distance = pos ? Math.hypot(finalTarget.x - pos.x, finalTarget.y - pos.y) : null
        if (Number.isFinite(distance) && distance <= MOVE_ARRIVAL_DISTANCE) {
          state.lastCommandResult = {
            ok: true,
            completed: true,
            reason: 'Target reached and final harbour reached',
            target: finalTarget,
            distance,
          }
          stop('Target reached')
          return
        }

        if (!shouldDispatchMove()) {
          state.lastCommandResult = {
            ok: true,
            finalApproach: true,
            waitingToRetryMove: true,
            retryInMs: Math.max(0, MOVE_RETRY_INTERVAL_MS - (Date.now() - state.lastMoveDispatchAt)),
            target: finalTarget,
            distance,
          }
          emitState()
          return
        }

        await executeMove({
          nextAction: null,
          nextMapId: null,
          targetWorldPosition: finalTarget,
        })
        emitState()
        return
      }

      if (handlePendingTransition(planState)) {
        emitState()
        return
      }

      const target = resolveWorldMoveTarget(planState)
      if (!target && (planState.nextAction === 'portal' || planState.nextAction === 'travel')) {
        await executeJump(planState)
        emitState()
        return
      }

      if (!target) {
        state.lastError = 'No world movement target available yet'
        emitState()
        return
      }

      if (state.arrivalConfirmed) {
        if (Date.now() < state.jumpRetryBlockedUntil) {
          state.lastCommandResult = {
            ok: true,
            waitingToRetryJump: true,
            retryJumpInMs: Math.max(0, state.jumpRetryBlockedUntil - Date.now()),
            nextAction: planState?.nextAction || null,
            currentMapId: planState?.currentMapId || null,
            nextMapId: planState?.nextMapId || null,
            target,
          }
          emitState()
          return
        }
        await executeJump(planState)
        emitState()
        return
      }

      if (shouldCheckArrival()) {
        state.lastArrivalCheckAt = Date.now()
        state.arrivalConfirmed = isReadyToJump(planState, target)
        if (state.arrivalConfirmed) {
          state.lastCommandResult = {
            ...state.lastCommandResult,
            arrivalConfirmed: true,
            nextAction: planState?.nextAction || null,
            currentMapId: planState?.currentMapId || null,
            nextMapId: planState?.nextMapId || null,
            target,
          }
          await executeJump(planState)
          emitState()
          return
        }
      }

      if (!shouldDispatchMove()) {
        state.lastCommandResult = {
          ok: true,
          waitingToRetryMove: true,
          retryInMs: Math.max(0, MOVE_RETRY_INTERVAL_MS - (Date.now() - state.lastMoveDispatchAt)),
          arrivalConfirmed: state.arrivalConfirmed,
          nextAction: planState?.nextAction || null,
          currentMapId: planState?.currentMapId || null,
          nextMapId: planState?.nextMapId || null,
          target,
        }
        emitState()
        return
      }

      await executeMove(planState)
      emitState()
    } catch (error) {
      state.lastError = error.message
      state.lastCommandResult = { ok: false, error: error.message }
      emitState()
    }
  }

  function start(input) {
    const targetMapId = Number(input && input.targetMapId)
    const finalTargetType = typeof input?.finalTargetType === 'string' ? input.finalTargetType : null
    const useWhirlwinds = input?.useWhirlwinds !== false
    const useHydros = useWhirlwinds && input?.useHydros === true
    if (!Number.isInteger(targetMapId) || targetMapId < 1 || targetMapId > 32) {
      throw new Error('targetMapId must be between 1 and 32')
    }

    state.enabled = true
    state.targetMapId = targetMapId
    state.finalTargetType = finalTargetType
    state.useWhirlwinds = useWhirlwinds
    state.useHydros = useHydros
    state.lastError = null
    state.arrivalConfirmed = false
    state.lastMoveDispatchAt = 0
    state.lastArrivalCheckAt = 0
    state.pendingTransition = null
    state.jumpRetryBlockedUntil = 0

    if (timer) clearInterval(timer)
    timer = setInterval(() => {
      tick().catch((error) => {
        state.lastError = error.message
        emitState()
      })
    }, NAVIGATION_TICK_MS)

    tick().catch((error) => {
      state.lastError = error.message
      emitState()
    })

    emitState()
    return getState()
  }

  return {
    start,
    stop,
    getState,
  }
}

module.exports = createNavigationService
