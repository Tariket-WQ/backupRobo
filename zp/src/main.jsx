import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Radar from './Radar'
import './styles.css'

const TABS = [
  { id: 'game', label: 'Game page' },
  { id: 'bot', label: 'Bot panel' },
  { id: 'radar', label: 'Radar' },
  { id: 'invasions', label: 'Invasions' },
  { id: 'scheduler', label: 'Task scheduler' },
  { id: 'filters', label: 'Bot filters' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'extras', label: 'Extras' },
]

const ACTION_GROUPS = [
  {
    title: 'Arena',
    actions: [
      { id: 'readyAr1', label: 'Ready Arena 1', method: 'readyArena', args: [1] },
      { id: 'readyAr2', label: 'Ready Arena 2', method: 'readyArena', args: [2] },
      { id: 'readyAr3', label: 'Ready Arena 3', method: 'readyArena', args: [3] },
      { id: 'readyAr1Auto', label: 'Ready Arena 1 + Auto 120s', repeatMs: 120000, method: 'readyArena', args: [1] },
      { id: 'readyAr2Auto', label: 'Ready Arena 2 + Auto 120s', repeatMs: 120000, method: 'readyArena', args: [2] },
      { id: 'readyAr3Auto', label: 'Ready Arena 3 + Auto 120s', repeatMs: 120000, method: 'readyArena', args: [3] },
      { id: 'autoEnterArena', label: 'Auto Enter Arena', repeatMs: 5000, method: 'acceptArenaInvitation', args: [] },
    ],
  },
  {
    title: 'Battlefield',
    actions: [
      { id: 'readyBattlefield', label: 'Ready Battlefield', method: 'readyBattlefield', args: [] },
      { id: 'readyBattlefieldLoop', label: 'Ready Battlefield + Auto 900s', method: 'readyBattlefield', args: [], repeatMs: 900000 },
      { id: 'getBids', label: 'Get Bids', method: 'getBids', args: [] },
    ],
  },
  {
    title: 'Ship',
    actions: [
      { id: 'repair', label: 'Repair', method: 'repair21', args: [] },
      { id: 'respawn', label: 'Respawn', method: 'respawn', args: [] },
      { id: 'potion', label: 'Use Potion', method: 'usePotion', args: [] },
      { id: 'loot', label: 'Collect Loot', method: 'collectLoot', args: [] },
    ],
  },
]

const SIDEBAR_ACTIONS = [
  { id: 'login', label: 'Log in' },
  { id: 'homepage', label: 'Homepage' },
  { id: 'reload', label: 'Reload' },
  { id: 'clear_cache_reload', label: 'Clear Cache + F5' },
  { id: 'auto_navigation', label: 'Navigation' },
  { id: 'toggle_invasions_overlay', label: 'Invasions' },
  { id: 'toggle_radar_entities', label: 'Radar Log' },
  { id: 'toggle_radar_logs', label: 'Logs Log' },
]

const BOT_MODES = [
  {
    id: 'full_pve',
    label: 'Full PVE',
    description: 'Farmea NPCs hostiles y no toca jugadores.',
  },
  {
    id: 'pve_hostile_pvp',
    label: 'PVE + PvP Hostil',
    description: 'Farmea NPCs, pero si aparece un jugador hostil lo prioriza.',
  },
  {
    id: 'pve_all_pvp',
    label: 'Full PVE + PvP',
    description: 'Prioriza jugadores hostiles o neutrales y, si no hay, sigue con NPCs.',
  },
]

function formatArgs(args) {
  if (!args || args.length === 0) return '()'
  return `(${args.map((arg) => JSON.stringify(arg)).join(', ')})`
}

function parseLooseValue(raw) {
  const value = raw.trim()
  if (!value) return ''
  if (value === 'true') return true
  if (value === 'false') return false
  if (value === 'null') return null
  if (!Number.isNaN(Number(value))) return Number(value)
  return value
}

function parseCustomArgs(raw) {
  const text = raw.trim()
  if (!text) return []

  if (text.startsWith('{')) {
    const normalizedObjectText = text.replace(/([,{]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3')
    const parsed = JSON.parse(normalizedObjectText)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return [parsed]
    }
    throw new Error('Object args must be a plain object')
  }

  if (text.startsWith('[')) {
    const parsed = JSON.parse(text)
    if (!Array.isArray(parsed)) throw new Error('JSON args must be an array')
    return parsed
  }

  const normalizedText = text.startsWith('(') && text.endsWith(')')
    ? text.slice(1, -1)
    : text

  return normalizedText.split(',').map(parseLooseValue)
}

function App() {
  const shellRef = useRef(null)
  const sidebarRef = useRef(null)
  const tabsRef = useRef(null)
  const overlayRef = useRef(null)
  const timeoutsRef = useRef([])
  const intervalsRef = useRef({})

  const [activeTab, setActiveTab] = useState('game')
  const [version, setVersion] = useState('...')
  const [status, setStatus] = useState('Initializing launcher...')
  const [currentUrl, setCurrentUrl] = useState('https://www.piratestorm.com')
  const [busyAction, setBusyAction] = useState('')
  const [activeRepeats, setActiveRepeats] = useState({})
  const [lastResult, setLastResult] = useState('No command executed yet.')
  const [customMethod, setCustomMethod] = useState('readyArena')
  const [customArgs, setCustomArgs] = useState('[1]')
  const [consoleEntries, setConsoleEntries] = useState([])
  const [consoleFilter, setConsoleFilter] = useState('')
  const [autoNavTarget, setAutoNavTarget] = useState('31')
  const [autoNavEnabled, setAutoNavEnabled] = useState(false)
  const [autoNavPlan, setAutoNavPlan] = useState(null)
  const [autoNavModalOpen, setAutoNavModalOpen] = useState(false)
  const [navigationState, setNavigationState] = useState(null)
  const [currentMapId, setCurrentMapId] = useState(null)
  const [radarContacts, setRadarContacts] = useState([])
  const [radarStats, setRadarStats] = useState({
    updates: 0,
    lastUpdateAt: '',
  })
  const [invasionState, setInvasionState] = useState({
    active: false,
    invasions: [],
    updatedAt: null,
    requestLog: [],
  })
  const [botConfig, setBotConfig] = useState({
    enabled: false,
    mode: 'full_pve',
    rangePx: 1600,
    monsterTypeIds: [],
    combat: {
      mode: 'off',
      currentTargetId: null,
      lastAttackAt: 0,
      lastDecision: null,
    },
  })
  const [selectedBotMode, setSelectedBotMode] = useState('full_pve')

  const normalizedConsoleFilter = consoleFilter.trim().toLowerCase()
  const visibleConsoleEntries = normalizedConsoleFilter
    ? consoleEntries.filter((entry) => entry.message.toLowerCase().includes(normalizedConsoleFilter))
    : consoleEntries

  useEffect(() => {
    let offLoaded = () => {}
    let offNavigate = () => {}
    let offConsole = () => {}
    let offRadar = () => {}
    let offNavigation = () => {}
    let offInvasions = () => {}

    async function init() {
      if (!window.launcher) {
        setStatus('Electron bridge unavailable. Open this app through Electron.')
        return
      }

      try {
        setVersion(await window.launcher.getVersion())
      } catch (_) {
        setVersion('unknown')
      }

      try {
        setCurrentUrl(await window.launcher.storeGet('settings.url', 'https://www.piratestorm.com'))
      } catch (_) {}

      offLoaded = window.launcher.on('browser:loaded', ({ url }) => {
        if (url) setCurrentUrl(url)
        setStatus('Browser view loaded.')
      })

      offNavigate = window.launcher.on('browser:navigate', ({ url }) => {
        if (url) setCurrentUrl(url)
      })

      offConsole = window.launcher.on('browser:console', ({ level, message }) => {
        if (!message) return
        const text = String(message)
        const timestampLabel = new Date().toLocaleTimeString()
        setLastResult(text)
        setConsoleEntries((current) => {
          const next = [
            {
              id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
              level: typeof level === 'number' ? level : 0,
              message: text,
              ts: timestampLabel,
              isFlashSignal: text.startsWith('ipsc:'),
            },
            ...current,
          ]
          return next
        })
      })

      offRadar = window.launcher.on('radar:update', ({ entities }) => {
        const nextContacts = Array.isArray(entities)
          ? entities
            .filter((entity) => entity && entity.id)
            .map((entity) => ({
              id: String(entity.id),
              name: entity.displayName || entity.name || '',
            }))
          : []

        setRadarContacts(nextContacts)
        setRadarStats((current) => ({
          updates: current.updates + 1,
          lastUpdateAt: new Date().toLocaleTimeString(),
        }))
      })

      offNavigation = window.launcher.on('navigation:state', (nextState) => {
        setNavigationState(nextState)
        setAutoNavEnabled(Boolean(nextState?.enabled))
        if (nextState?.lastPlan) {
          setAutoNavPlan(nextState.lastPlan)
        }
      })

      offInvasions = window.launcher.on('invasions:state', (nextState) => {
        setInvasionState(nextState || {
          active: false,
          invasions: [],
          updatedAt: null,
          requestLog: [],
        })
      })

      try {
        const radarState = await window.launcher.getRadarState()
        const nextContacts = Array.isArray(radarState?.entities)
          ? radarState.entities
            .filter((entity) => entity && entity.id)
            .map((entity) => ({
              id: String(entity.id),
              name: entity.displayName || entity.name || '',
            }))
          : []

        setRadarContacts(nextContacts)
      } catch (_) {}

      try {
        const nextNavigationState = await window.launcher.navigationState()
        setNavigationState(nextNavigationState)
        setAutoNavEnabled(Boolean(nextNavigationState?.enabled))
        if (nextNavigationState?.lastPlan) {
          setAutoNavPlan(nextNavigationState.lastPlan)
        }
      } catch (_) {}

      try {
        const nextInvasionState = await window.launcher.invasionsGetState()
        setInvasionState(nextInvasionState || {
          active: false,
          invasions: [],
          updatedAt: null,
          requestLog: [],
        })
      } catch (_) {}

      try {
        const nextBotConfig = await window.launcher.autoAttackGet()
        setBotConfig(nextBotConfig || {
          enabled: false,
          mode: 'full_pve',
          rangePx: 1600,
          monsterTypeIds: [],
          combat: {
            mode: 'off',
            currentTargetId: null,
            lastAttackAt: 0,
            lastDecision: null,
          },
        })
        setSelectedBotMode(nextBotConfig?.mode || 'full_pve')
      } catch (_) {}
    }

    init()

    return () => {
      offLoaded()
      offNavigate()
      offConsole()
      offRadar()
      offNavigation()
      offInvasions()
      window.launcher?.panelResize({ top: 44, left: 0, right: 0, bottom: 22 })
      for (const timer of timeoutsRef.current) clearTimeout(timer)
      for (const timer of Object.values(intervalsRef.current)) clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (!window.launcher?.worldGetState) return undefined

    let cancelled = false

    async function refreshWorldState() {
      try {
        const worldState = await window.launcher.worldGetState()
        if (!cancelled) {
          setCurrentMapId(worldState?.currentMapId ?? null)
        }
      } catch (_) {}
    }

    refreshWorldState()
    const interval = setInterval(refreshWorldState, 1000)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    if (!autoNavEnabled || !window.launcher?.navigationState) return undefined

    let cancelled = false

    async function refreshNavigationState() {
      try {
        const nextState = await window.launcher.navigationState()
        if (!cancelled) {
          setNavigationState(nextState)
          setAutoNavEnabled(Boolean(nextState?.enabled))
          if (nextState?.lastPlan) setAutoNavPlan(nextState.lastPlan)
        }
      } catch (error) {
        if (!cancelled) {
          setLastResult(`Auto navigation error -> ${error.message}`)
        }
      }
    }

    refreshNavigationState()
    const interval = setInterval(refreshNavigationState, 1000)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [autoNavEnabled, autoNavTarget])

  useEffect(() => {
    if (!window.launcher?.autoAttackGet) return undefined

    let cancelled = false

    async function refreshBotState() {
      try {
        const nextBotConfig = await window.launcher.autoAttackGet()
        if (!cancelled && nextBotConfig) {
          setBotConfig(nextBotConfig)
          setSelectedBotMode(nextBotConfig.mode || 'full_pve')
        }
      } catch (_) {}
    }

    refreshBotState()
    const interval = setInterval(refreshBotState, 1000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  useLayoutEffect(() => {
    if (!window.launcher || typeof ResizeObserver === 'undefined') return undefined

    const syncLayout = () => {
      if (autoNavModalOpen) {
        window.launcher.panelResize({
          top: 100000,
          left: 0,
          right: 0,
          bottom: 0,
        })
        return
      }

      const sidebarWidth = sidebarRef.current?.offsetWidth ?? 92
      const tabsHeight = tabsRef.current?.offsetHeight ?? 34
      const overlayHeight = activeTab === 'game' ? 0 : (overlayRef.current?.offsetHeight ?? 0)
      window.launcher.panelResize({
        top: tabsHeight + overlayHeight,
        left: sidebarWidth,
        right: 0,
        bottom: 22,
      })
    }

    syncLayout()

    const observer = new ResizeObserver(syncLayout)
    if (sidebarRef.current) observer.observe(sidebarRef.current)
    if (tabsRef.current) observer.observe(tabsRef.current)
    if (overlayRef.current) observer.observe(overlayRef.current)

    return () => observer.disconnect()
  }, [activeTab, autoNavModalOpen])

  async function executeAction(action) {
    const summary = `${action.method}${formatArgs(action.args)}`

    if (action.repeatMs && intervalsRef.current[action.id]) {
      clearInterval(intervalsRef.current[action.id])
      delete intervalsRef.current[action.id]
      setActiveRepeats((current) => {
        const next = { ...current }
        delete next[action.id]
        return next
      })
      setStatus(`Auto repeat stopped for ${summary}`)
      setLastResult(`Auto repeat stopped -> ${summary}`)
      return
    }

    setBusyAction(action.id)
    setStatus(`Running ${summary}...`)

    try {
      const result = await window.launcher.gameCommand(action.method, action.args)
      if (result && result.error) {
        setLastResult(`${summary} -> ERROR: ${result.error}`)
        setStatus(`Command unavailable: ${summary}`)
        return
      }

      setLastResult(`${summary} -> ${JSON.stringify(result)}`)
      setStatus(`Executed ${summary}`)

      if (action.repeatMs) {
        if (intervalsRef.current[action.id]) clearInterval(intervalsRef.current[action.id])
        const interval = setInterval(async () => {
          try {
            const repeatResult = await window.launcher.gameCommand(action.method, action.args)
            setLastResult(`Auto repeat ${summary} -> ${JSON.stringify(repeatResult)}`)
            setStatus(`Auto repeat active for ${summary}`)
          } catch (error) {
            setLastResult(`Auto repeat failed for ${summary} -> ${error.message}`)
            setStatus(`Auto repeat failed for ${summary}`)
          }
        }, action.repeatMs)
        intervalsRef.current[action.id] = interval
        setActiveRepeats((current) => ({ ...current, [action.id]: true }))
      }
    } catch (error) {
      setLastResult(`${summary} -> ERROR: ${error.message}`)
      setStatus(`Execution failed: ${summary}`)
    } finally {
      setBusyAction('')
    }
  }

  async function handleCustomSubmit(event) {
    event.preventDefault()
    try {
      const args = parseCustomArgs(customArgs)
      await executeAction({ id: 'custom', method: customMethod.trim(), args })
    } catch (error) {
      setStatus(`Invalid custom args: ${error.message}`)
      setLastResult(`Custom parser error -> ${error.message}`)
    }
  }

  async function handleSidebarAction(actionId) {
    if (!window.launcher) return
    if (actionId === 'homepage' || actionId === 'login') {
      await window.launcher.navigate('https://www.piratestorm.com')
      setStatus('Navigating to PirateStorm homepage...')
      return
    }
    if (actionId === 'reload') {
      await window.launcher.reload()
      setStatus('Reloading current page...')
      return
    }
    if (actionId === 'clear_cache_reload') {
      await window.launcher.clearCacheAndReload()
      setStatus('HTTP cache cleared. Reloading to force main.swf request...')
      return
    }
    if (actionId === 'auto_navigation') {
      setActiveTab('game')
      try {
        await window.launcher.execJS('window.dispatchEvent(new Event("zp:navigation-toggle"))')
        setStatus('Navigation overlay toggled on the game page.')
      } catch (_) {
        setStatus('Navigation overlay toggle sent to the game page.')
      }
      return
    }
    if (actionId === 'toggle_radar_entities') {
      setActiveTab('game')
      try {
        await window.launcher.execJS('window.dispatchEvent(new Event("zp:entities-toggle"))')
        setStatus('Radar entity list toggled on the game page.')
      } catch (_) {
        setStatus('Radar entity list toggle sent to the game page.')
      }
      return
    }
    if (actionId === 'toggle_radar_logs') {
      setActiveTab('game')
      try {
        await window.launcher.execJS('window.dispatchEvent(new Event("zp:logs-toggle"))')
        setStatus('Radar log list toggled on the game page.')
      } catch (_) {
        setStatus('Radar log list toggle sent to the game page.')
      }
      return
    }
    if (actionId === 'toggle_invasions_overlay') {
      setActiveTab('game')
      try {
        await window.launcher.execJS('window.dispatchEvent(new Event("zp:invasions-toggle"))')
        setStatus('Invasions overlay toggled on the game page.')
      } catch (_) {
        setStatus('Invasions overlay toggle sent to the game page.')
      }
      return
    }
    setStatus('Sidebar action not connected yet.')
  }

  function clearConsoleEntries() {
    setConsoleEntries([])
    setStatus('Visible browser logs cleared from the bot panel.')
  }

  async function handleAutoNavigationToggle() {
    const targetMapId = Number(autoNavTarget)
    if (!Number.isInteger(targetMapId) || targetMapId < 1 || targetMapId > 32) {
      setStatus('Auto navigation only accepts map IDs between 1 and 32.')
      setLastResult('Auto navigation validation -> targetMapId must be between 1 and 32')
      return
    }

    try {
      const nextState = await window.launcher.navigationStart({ targetMapId })
      setNavigationState(nextState)
      if (nextState?.lastPlan) setAutoNavPlan(nextState.lastPlan)
      setAutoNavEnabled(Boolean(nextState?.enabled))
      setAutoNavModalOpen(false)
      setStatus(`Auto navigation enabled to map ${targetMapId}.`)
      setLastResult(`Auto navigation start -> map ${targetMapId}`)
    } catch (error) {
      setStatus(`Auto navigation failed: ${error.message}`)
      setLastResult(`Auto navigation error -> ${error.message}`)
    }
  }

  async function handleInvasionsRefresh() {
    if (!window.launcher?.invasionsRefresh) return
    setBusyAction('invasions_refresh')
    setStatus('Refreshing invasion state...')
    try {
      const nextState = await window.launcher.invasionsRefresh()
      setInvasionState(nextState || {
        active: false,
        invasions: [],
        updatedAt: null,
        requestLog: [],
      })
      setLastResult(`Invasions refresh -> ${JSON.stringify(nextState)}`)
      setStatus('Invasion refresh requested.')
    } catch (error) {
      setLastResult(`Invasions refresh error -> ${error.message}`)
      setStatus(`Invasion refresh failed: ${error.message}`)
    } finally {
      setBusyAction('')
    }
  }

  function handleAutoNavigationStop() {
    window.launcher?.navigationStop?.()
    setAutoNavEnabled(false)
    setAutoNavPlan(null)
    setNavigationState(null)
    setAutoNavModalOpen(false)
    setStatus('Auto navigation disabled.')
    setLastResult('Auto navigation stopped.')
  }

  async function handleBotStart() {
    if (!window.launcher?.autoAttackSet) return
    setBusyAction('bot_start')
    try {
      const nextBotConfig = await window.launcher.autoAttackSet({
        enabled: true,
        mode: selectedBotMode || 'full_pve',
      })
      setBotConfig(nextBotConfig)
      const modeLabel = BOT_MODES.find((entry) => entry.id === (nextBotConfig?.mode || selectedBotMode))?.label || nextBotConfig?.mode || selectedBotMode
      setStatus(`Bot iniciado en modo ${modeLabel}.`)
      setLastResult(`Bot start -> ${JSON.stringify(nextBotConfig?.combat || nextBotConfig)}`)
    } catch (error) {
      setStatus(`No se pudo iniciar el bot: ${error.message}`)
      setLastResult(`Bot start error -> ${error.message}`)
    } finally {
      setBusyAction('')
    }
  }

  async function handleBotStop() {
    if (!window.launcher?.autoAttackSet) return
    setBusyAction('bot_stop')
    try {
      const nextBotConfig = await window.launcher.autoAttackSet({
        enabled: false,
        mode: 'off',
      })
      setBotConfig(nextBotConfig)
      setStatus('Bot detenido.')
      setLastResult(`Bot stop -> ${JSON.stringify(nextBotConfig?.combat || nextBotConfig)}`)
    } catch (error) {
      setStatus(`No se pudo detener el bot: ${error.message}`)
      setLastResult(`Bot stop error -> ${error.message}`)
    } finally {
      setBusyAction('')
    }
  }

  async function handleBotModeChange(nextMode) {
    setSelectedBotMode(nextMode)
    setBotConfig((current) => ({ ...current, mode: nextMode }))
    if (!window.launcher?.autoAttackSet || botConfig.enabled !== true) return

    try {
      const nextBotConfig = await window.launcher.autoAttackSet({
        mode: nextMode,
        enabled: true,
      })
      setBotConfig(nextBotConfig)
    } catch (error) {
      setStatus(`No se pudo cambiar el modo del bot: ${error.message}`)
      setLastResult(`Bot mode error -> ${error.message}`)
    }
  }

  function renderOverlay() {
    if (activeTab === 'bot') {
      const flashSignalCount = visibleConsoleEntries.filter((entry) => entry.isFlashSignal).length
      return (
        <div className="overlay-card bot-layout">
          <div className="overlay-header">
            <div>
              <p className="eyebrow">Bot Panel</p>
              <h2>Internal action shortcuts</h2>
            </div>
            <div className="status-strip">
              <span>{status}</span>
              <span>{currentUrl}</span>
            </div>
          </div>

          <div className="groups-grid">
            {ACTION_GROUPS.map((group) => (
              <section className="group-card" key={group.title}>
                <div className="group-row">
                  <strong>{group.title}</strong>
                  <span>{group.actions.length} actions</span>
                </div>
                <div className="button-grid">
                  {group.actions.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      className="action-button"
                      disabled={busyAction === action.id}
                      onClick={() => executeAction(action)}
                    >
                      <span>{activeRepeats[action.id] ? `${action.label} ON` : action.label}</span>
                      <small>{action.method}{formatArgs(action.args)}</small>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>

          <form className="custom-form" onSubmit={handleCustomSubmit}>
            <input value={customMethod} onChange={(event) => setCustomMethod(event.target.value)} placeholder="Method" />
            <input value={customArgs} onChange={(event) => setCustomArgs(event.target.value)} placeholder='Args: [1] or 1, true' />
            <button type="submit" className="action-button submit-button">
              Execute
            </button>
          </form>

          <section className="log-panel">
            <div className="log-panel-header">
              <div>
                <p className="eyebrow">Flash / Browser Logs</p>
                <h2>Live console list</h2>
              </div>
              <div className="log-summary">
                <span>{visibleConsoleEntries.length} visibles</span>
                <span>{flashSignalCount} tipo `ipsc:`</span>
                <button type="button" className="clear-button" onClick={clearConsoleEntries}>
                  Clear
                </button>
              </div>
            </div>

            <div className="log-filter-bar">
              <input
                value={consoleFilter}
                onChange={(event) => setConsoleFilter(event.target.value)}
                placeholder="Filter logs by text, event, player name, map id..."
              />
            </div>

            <div className="log-list">
              {visibleConsoleEntries.length === 0 ? (
                <div className="log-empty">
                  {consoleFilter
                    ? 'No log entries match the current filter.'
                    : 'Waiting for browser console messages from the page or the SWF...'}
                </div>
              ) : (
                visibleConsoleEntries.map((entry) => (
                  <article key={entry.id} className={`log-entry ${entry.isFlashSignal ? 'flash-signal' : ''}`}>
                    <div className="log-meta">
                      <span>{entry.ts}</span>
                      <span>level {entry.level}</span>
                      <span>{entry.isFlashSignal ? 'SWF signal' : 'browser log'}</span>
                    </div>
                    <code>{entry.message}</code>
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      )
    }

    if (activeTab === 'radar') {
      return <Radar contacts={radarContacts} stats={radarStats} />
    }

    if (activeTab === 'invasions') {
      return (
        <div className="overlay-card bot-layout">
          <div className="overlay-header">
            <div>
              <p className="eyebrow">Invasions</p>
              <h2>Observed client state</h2>
            </div>
            <div className="status-strip">
              <span>{invasionState.active ? 'Active' : 'Inactive'}</span>
              <span>{invasionState.updatedAt ? new Date(invasionState.updatedAt).toLocaleTimeString() : 'No updates yet'}</span>
              <button
                type="button"
                className="clear-button"
                disabled={busyAction === 'invasions_refresh'}
                onClick={handleInvasionsRefresh}
              >
                Refresh
              </button>
            </div>
          </div>

          <div className="groups-grid">
            {['Byrades', 'Kanassa', 'Skand'].map((label) => (
              <section className="group-card" key={label}>
                <div className="group-row">
                  <strong>{label}</strong>
                  <span>client mapping pending</span>
                </div>
                <p style={{ margin: 0, color: '#93a9b9', fontSize: '12px' }}>
                  Showing raw client invasion data below without hard-binding names to `difficultId` yet.
                </p>
              </section>
            ))}
          </div>

          <section className="log-panel">
            <div className="log-panel-header">
              <div>
                <p className="eyebrow">Normalized State</p>
                <h2>Known invasions</h2>
              </div>
              <div className="log-summary">
                <span>{invasionState.invasions.length} entries</span>
              </div>
            </div>

            <div className="log-list">
              {invasionState.invasions.length === 0 ? (
                <div className="log-empty">No invasion data yet. Use Refresh to request `requestInvasionList()`.</div>
              ) : (
                invasionState.invasions.map((entry) => (
                  <article key={entry.difficultId} className="log-entry">
                      <div className="log-meta">
                        <span>difficultId {entry.difficultId}</span>
                        <span>{entry.guildIslandStateLabel || `state ${entry.guildIslandState ?? '-'}`}</span>
                        <span>secondsLeft {entry.stateSecondsLeft ?? '-'}</span>
                      </div>
                      <code>{JSON.stringify({
                        difficultId: entry.difficultId,
                        guildIslandState: entry.guildIslandState ?? null,
                        guildIslandStateLabel: entry.guildIslandStateLabel ?? 'UNKNOWN',
                        stateSecondsLeft: entry.stateSecondsLeft ?? null,
                        theme: entry.theme ?? null,
                      entranceHarbour: entry.entranceHarbour ?? null,
                      guildLevel: entry.guildLevel ?? null,
                      active: invasionState.active,
                    })}</code>
                  </article>
                ))
              )}
            </div>
          </section>

          <section className="log-panel">
            <div className="log-panel-header">
              <div>
                <p className="eyebrow">Backend Logs</p>
                <h2>Requests and detail completion</h2>
              </div>
              <div className="log-summary">
                <span>{invasionState.requestLog?.length || 0} entries</span>
              </div>
            </div>

            <div className="log-list">
              {!invasionState.requestLog || invasionState.requestLog.length === 0 ? (
                <div className="log-empty">Waiting for invasion requests and detail completions...</div>
              ) : (
                invasionState.requestLog.map((entry, index) => (
                  <article key={`${entry.kind}-${entry.ts}-${index}`} className="log-entry">
                    <div className="log-meta">
                      <span>{new Date(entry.ts).toLocaleTimeString()}</span>
                      <span>{entry.kind}</span>
                      <span>{entry.difficultId ?? '-'}</span>
                    </div>
                    <code>{JSON.stringify(entry)}</code>
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      )
    }

    if (activeTab === 'filters') {
      const currentModeLabel = BOT_MODES.find((entry) => entry.id === selectedBotMode)?.label || selectedBotMode
      const combatRuntime = botConfig.combat || {}
      const lastDecision = combatRuntime.lastDecision || null

      return (
        <div className="overlay-card bot-layout">
          <div className="overlay-header">
            <div>
              <p className="eyebrow">Bot Filters</p>
              <h2>Start Bot</h2>
            </div>
            <div className="status-strip">
              <span>{botConfig.enabled ? 'running' : 'stopped'}</span>
              <span>{currentModeLabel || 'off'}</span>
              <span>target {combatRuntime.currentTargetId ?? '-'}</span>
            </div>
          </div>

          <div className="groups-grid">
            {BOT_MODES.map((mode) => (
              <section className={`group-card mode-card ${botConfig.mode === mode.id ? 'mode-card-active' : ''}`} key={mode.id}>
                <label className="mode-option">
                  <input
                    type="radio"
                    name="bot-mode"
                    checked={selectedBotMode === mode.id}
                    onChange={() => handleBotModeChange(mode.id)}
                  />
                  <div>
                    <div className="group-row">
                      <strong>{mode.label}</strong>
                      <span>{selectedBotMode === mode.id ? 'selected' : 'idle'}</span>
                    </div>
                    <p className="mode-copy">{mode.description}</p>
                  </div>
                </label>
              </section>
            ))}
          </div>

          <section className="log-panel">
            <div className="log-panel-header">
              <div>
                <p className="eyebrow">Combat Runtime</p>
                <h2>Current state</h2>
              </div>
              <div className="log-summary">
                <span>mode {combatRuntime.mode || 'off'}</span>
                <span>range {botConfig.rangePx ?? '-'} px</span>
                <span>monster types {(botConfig.monsterTypeIds || []).join(', ') || '-'}</span>
              </div>
            </div>

            <div className="bot-actions-bar">
              <button
                type="button"
                className="action-button submit-button"
                disabled={busyAction === 'bot_start'}
                onClick={handleBotStart}
              >
                <span>Start bot</span>
                <small>{currentModeLabel}</small>
              </button>
              <button
                type="button"
                className="clear-button"
                disabled={busyAction === 'bot_stop'}
                onClick={handleBotStop}
              >
                Stop bot
              </button>
            </div>

            <div className="log-list">
              <article className="log-entry">
                <div className="log-meta">
                  <span>current target</span>
                  <span>{combatRuntime.currentTargetId ?? '-'}</span>
                  <span>last attack {combatRuntime.lastAttackAt ? new Date(combatRuntime.lastAttackAt).toLocaleTimeString() : '--:--:--'}</span>
                </div>
                <code>{lastDecision ? JSON.stringify(lastDecision) : 'Waiting for first combat selection...'}</code>
              </article>
            </div>
          </section>
        </div>
      )
    }

    return (
      <div className="overlay-card placeholder-card">
        <p className="eyebrow">{TABS.find((tab) => tab.id === activeTab)?.label}</p>
        <h2>Panel placeholder</h2>
        <p>This section is ready for the next module. The game stays framed underneath.</p>
      </div>
    )
  }

  function renderGameNavigationOverlay() {
    return (
      <section className="game-navigation-overlay">
        <div className="game-navigation-card">
          <div className="game-navigation-head">
            <div>
              <p className="eyebrow">Navigation</p>
              <h2>Route Executor</h2>
            </div>
            <div className="game-navigation-status">
              <span>{autoNavEnabled ? 'running' : 'idle'}</span>
              <span>map {currentMapId ?? '?'}</span>
            </div>
          </div>

          <form
            className="game-navigation-form"
            onSubmit={(event) => {
              event.preventDefault()
              handleAutoNavigationToggle()
            }}
          >
            <input
              value={autoNavTarget}
              onChange={(event) => setAutoNavTarget(event.target.value.replace(/[^\d]/g, ''))}
              placeholder="Target mapId (1-32)"
            />
            <div className="game-navigation-actions">
              <button type="submit" className="action-button submit-button">
                {autoNavEnabled ? 'Update nav' : 'Start nav'}
              </button>
              <button type="button" className="clear-button" onClick={handleAutoNavigationStop}>
                Stop nav
              </button>
            </div>
          </form>

          <div className="game-navigation-meta">
            <span>Target: {autoNavTarget || '-'}</span>
            <span>Next map: {autoNavPlan?.state_update?.nextMapId ?? '-'}</span>
            <span>Action: {autoNavPlan?.state_update?.nextAction ?? '-'}</span>
          </div>

          <code className="game-navigation-code">
            {navigationState?.lastCommandResult
              ? JSON.stringify(navigationState.lastCommandResult)
              : 'Waiting for first navigation command...'}
          </code>

          <code className="game-navigation-code">
            {autoNavPlan
              ? JSON.stringify(autoNavPlan.state_update)
              : 'Set a target map to start route execution.'}
          </code>
        </div>
      </section>
    )
  }

  return (
    <main className="launcher-shell" ref={shellRef}>
      <aside className="sidebar" ref={sidebarRef}>
        <nav className="sidebar-actions">
          {SIDEBAR_ACTIONS.map((action) => (
            <button key={action.id} type="button" className="sidebar-button" onClick={() => handleSidebarAction(action.id)}>
              {action.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-icons">
          {['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((item) => (
            <div key={item} className="icon-tile">{item}</div>
          ))}
        </div>
      </aside>

      <section className="main-frame">
        <header className="tabs-bar" ref={tabsRef}>
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`tab-button ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </header>

        {activeTab === 'game' ? (
          <section className="game-frame" ref={overlayRef}>
            <div className="game-frame-accent" />
            {renderGameNavigationOverlay()}
          </section>
        ) : (
          <section className="top-overlay" ref={overlayRef}>
            {renderOverlay()}
          </section>
        )}

        <section className="bottom-console">
          <span className="console-label">Last result</span>
          <span className="console-text">{lastResult}</span>
        </section>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
