import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { GameNavigationOverlay } from '@/components/game/GameNavigationOverlay'
import { LauncherShell } from '@/components/layout/LauncherShell'
import { AccountsPanel } from '@/components/panels/AccountsPanel'
import { BotPanel } from '@/components/panels/BotPanel'
import { PlaceholderPanel } from '@/components/panels/PlaceholderPanel'
import { TABS } from '@/constants/launcherUi'
import Radar from './Radar'
import './index.css'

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function newAccountId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `acc-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

/** Injected into BrowserView — Bigpoint login: IDs bgcdw_login_form_* + fallbacks. */
function buildPirateStormLoginScript(username, password) {
  const u = JSON.stringify(String(username ?? ''))
  const p = JSON.stringify(String(password ?? ''))
  return (
    '(function(){var u=' + u + ',p=' + p + ';'
    + 'function setv(el,v){if(!el)return false;try{el.focus();}catch(e){}'
    + 'try{var d=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value");'
    + 'if(d&&d.set)d.set.call(el,v);else el.value=v;}catch(x){el.value=v;}'
    + 'el.dispatchEvent(new Event("input",{bubbles:true}));'
    + 'el.dispatchEvent(new Event("change",{bubbles:true}));'
    + 'try{el.dispatchEvent(new Event("blur",{bubbles:true}));}catch(e2){}'
    + 'return true;}'
    + 'var userEl=document.getElementById("bgcdw_login_form_username")||document.querySelector("#bgcdw_login_form_username");'
    + 'var passEl=document.getElementById("bgcdw_login_form_password")||document.querySelector("#bgcdw_login_form_password");'
    + 'if(!userEl)userEl=document.querySelector(\'input[placeholder*="utilizador" i],input[placeholder*="Username" i],input[name*="user" i],input[name*="login" i]\');'
    + 'if(!userEl){var texts=document.querySelectorAll(\'input[type="text"]\');userEl=texts.length?texts[0]:null;}'
    + 'if(!passEl)passEl=document.querySelector(\'input[type="password"]\');'
    + 'if(!userEl||!passEl)return{ok:false,reason:"inputs-not-found"};'
    + 'setv(userEl,u);setv(passEl,p);'
    + 'var nodes=[].slice.call(document.querySelectorAll("button,input[type=submit],input[type=button]"));'
    + 'var submit=nodes.find(function(n){var t=(n.textContent||n.value||"").trim();'
    + 'return/iniciar\\s*sess|log\\s*in|sign\\s*in|entrar/i.test(t);})'
    + '||document.querySelector("#bgcdw_login_form button[type=submit]")'
    + '||document.querySelector(\'button[type="submit"]\')'
    + '||(document.querySelector("form")&&document.querySelector("form button"));'
    + 'if(submit){submit.click();return{ok:true,submitted:true};}'
    + 'return{ok:true,submitted:false};})()'
  )
}

/** Bigpoint lobby: #actionStartButtonContainer (onclick → index.php?control=client&action=play). */
function buildPirateStormPlayScript() {
  return (
    '(function(){'
    + 'var el=document.getElementById("actionStartButtonContainer")||document.querySelector("#actionStartButtonContainer");'
    + 'if(el){try{el.click();return{ok:true,via:"actionStartButtonContainer"};}catch(e){}}'
    + 'var nodes=[].slice.call(document.querySelectorAll(\'button,a,[role="button"],input[type="button"],div[onclick]\'));'
    + 'var hit=nodes.find(function(n){var t=(n.textContent||n.value||"").trim();'
    + 'return/^(play|jogar|start)/i.test(t)||/jogar agora|play now|start game/i.test(t);});'
    + 'if(hit){try{hit.click();return{ok:true,via:"text"};}catch(e2){}}'
    + 'return{ok:false,reason:"play-not-found"};})()'
  )
}

const PLAY_RETRY_INITIAL_MS = 3000
const PLAY_RETRY_INTERVAL_MS = 1200
const PLAY_RETRY_MAX = 35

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

  const [savedAccounts, setSavedAccounts] = useState([])
  const [selectedAccountId, setSelectedAccountId] = useState(null)
  const [accountFormUser, setAccountFormUser] = useState('')
  const [accountFormPass, setAccountFormPass] = useState('')
  const [accountsBusy, setAccountsBusy] = useState('')

  const normalizedConsoleFilter = consoleFilter.trim().toLowerCase()
  const visibleConsoleEntries = normalizedConsoleFilter
    ? consoleEntries.filter((entry) =>
        String(entry?.message ?? '')
          .toLowerCase()
          .includes(normalizedConsoleFilter),
      )
    : consoleEntries

  useEffect(() => {
    let offLoaded = () => {}
    let offNavigate = () => {}
    let offConsole = () => {}
    let offRadar = () => {}
    let offNavigation = () => {}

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
        if (window.launcher.accountsRead) {
          const list = await window.launcher.accountsRead()
          if (Array.isArray(list)) {
            setSavedAccounts(list)
            setSelectedAccountId((prev) => prev ?? list[0]?.id ?? null)
          }
        }
      } catch (_) {}

      try {
        const nextNavigationState = await window.launcher.navigationState()
        setNavigationState(nextNavigationState)
        setAutoNavEnabled(Boolean(nextNavigationState?.enabled))
        if (nextNavigationState?.lastPlan) {
          setAutoNavPlan(nextNavigationState.lastPlan)
        }
      } catch (_) {}
    }

    init()

    return () => {
      offLoaded()
      offNavigate()
      offConsole()
      offRadar()
      offNavigation()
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

      const sidebarWidth = sidebarRef.current?.offsetWidth ?? 128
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

  async function persistSavedAccounts(next) {
    setSavedAccounts(next)
    try {
      await window.launcher?.accountsWrite?.(next)
    } catch (err) {
      setLastResult(`Failed to save encrypted accounts -> ${err?.message || err}`)
    }
  }

  async function handleAddSavedAccount(event) {
    event.preventDefault()
    const username = accountFormUser.trim()
    if (!username || !window.launcher?.accountsWrite) return
    const entry = { id: newAccountId(), username, password: accountFormPass }
    const next = [...savedAccounts, entry]
    setAccountFormUser('')
    setAccountFormPass('')
    setSelectedAccountId(entry.id)
    await persistSavedAccounts(next)
    setStatus(`Saved account "${username}".`)
  }

  async function handleDeleteSavedAccount(id) {
    const next = savedAccounts.filter((a) => a.id !== id)
    if (selectedAccountId === id) setSelectedAccountId(next[0]?.id ?? null)
    await persistSavedAccounts(next)
    setStatus('Account removed from list.')
  }

  async function handleSavedAccountLogin() {
    if (!window.launcher) return
    const acc = savedAccounts.find((a) => a.id === selectedAccountId)
    if (!acc) {
      setStatus('Select a saved account first.')
      setLastResult('Accounts: no account selected')
      return
    }
    setAccountsBusy('login')
    setStatus('Opening game URL and submitting login…')
    try {
      const baseUrl = await window.launcher.storeGet('settings.url', 'https://www.piratestorm.com')
      await window.launcher.navigate(baseUrl)
      await sleep(2800)
      const result = await window.launcher.execJS(buildPirateStormLoginScript(acc.username, acc.password))
      if (result && result.error) throw new Error(result.error)
      if (!result || !result.ok) throw new Error(result?.reason || 'login script failed')
      setActiveTab('game')
      setLastResult(`Login submitted for "${acc.username}" -> ${JSON.stringify(result)}`)
      setStatus('Login sent. Waiting for lobby, then clicking Play…')

      await sleep(PLAY_RETRY_INITIAL_MS)
      let playOutcome = null
      for (let attempt = 0; attempt < PLAY_RETRY_MAX; attempt += 1) {
        const playResult = await window.launcher.execJS(buildPirateStormPlayScript())
        if (playResult && !playResult.error && playResult.ok) {
          playOutcome = playResult
          break
        }
        await sleep(PLAY_RETRY_INTERVAL_MS)
      }

      if (playOutcome) {
        setLastResult(`Login + Play for "${acc.username}" -> ${JSON.stringify(playOutcome)}`)
        setStatus('Play triggered — game should load.')
      } else {
        setLastResult(`Login OK for "${acc.username}"; Play not found in time — click Play in the game or run Log in + Play again.`)
        setStatus('Lobby slow or layout changed. Use the game frame or retry.')
      }
    } catch (error) {
      setLastResult(`Accounts login -> ${error.message}`)
      setStatus(`Login failed: ${error.message}`)
    } finally {
      setAccountsBusy('')
    }
  }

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

  function handleAutoNavigationStop() {
    window.launcher?.navigationStop?.()
    setAutoNavEnabled(false)
    setAutoNavPlan(null)
    setNavigationState(null)
    setAutoNavModalOpen(false)
    setStatus('Auto navigation disabled.')
    setLastResult('Auto navigation stopped.')
  }

  function renderOverlay() {
    if (activeTab === 'accounts') {
      return (
        <AccountsPanel
          currentUrl={currentUrl}
          accountsBusy={accountsBusy}
          savedAccounts={savedAccounts}
          selectedAccountId={selectedAccountId}
          setSelectedAccountId={setSelectedAccountId}
          accountFormUser={accountFormUser}
          setAccountFormUser={setAccountFormUser}
          accountFormPass={accountFormPass}
          setAccountFormPass={setAccountFormPass}
          onAddAccount={handleAddSavedAccount}
          onDeleteAccount={handleDeleteSavedAccount}
          onLoginPlay={handleSavedAccountLogin}
        />
      )
    }

    if (activeTab === 'bot') {
      return (
        <BotPanel
          status={status}
          currentUrl={currentUrl}
          busyAction={busyAction}
          activeRepeats={activeRepeats}
          executeAction={executeAction}
          formatArgs={formatArgs}
          customMethod={customMethod}
          setCustomMethod={setCustomMethod}
          customArgs={customArgs}
          setCustomArgs={setCustomArgs}
          handleCustomSubmit={handleCustomSubmit}
          visibleConsoleEntries={visibleConsoleEntries}
          consoleFilter={consoleFilter}
          setConsoleFilter={setConsoleFilter}
          clearConsoleEntries={clearConsoleEntries}
        />
      )
    }

    if (activeTab === 'radar') {
      return <Radar contacts={radarContacts} stats={radarStats} />
    }

    return <PlaceholderPanel activeTab={activeTab} />
  }

  return (
    <LauncherShell
      shellRef={shellRef}
      sidebarRef={sidebarRef}
      tabsRef={tabsRef}
      overlayRef={overlayRef}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      onSidebarAction={handleSidebarAction}
      isGameTab={activeTab === 'game'}
      gameSection={(
        <section ref={overlayRef} className="relative h-px min-h-px overflow-visible bg-background p-0">
          <div className="h-px bg-gradient-to-r from-emerald-500/65 to-transparent" />
          <GameNavigationOverlay
            autoNavEnabled={autoNavEnabled}
            currentMapId={currentMapId}
            autoNavTarget={autoNavTarget}
            setAutoNavTarget={setAutoNavTarget}
            handleAutoNavigationToggle={handleAutoNavigationToggle}
            handleAutoNavigationStop={handleAutoNavigationStop}
            autoNavPlan={autoNavPlan}
            navigationState={navigationState}
          />
        </section>
      )}
      overlaySection={(
        <section
          ref={overlayRef}
          className="min-h-0 w-full min-w-0 max-w-full self-start overflow-x-hidden overflow-y-auto bg-background/95 px-2.5 py-2 max-h-[calc(100vh-4.5rem)]"
        >
          {renderOverlay()}
        </section>
      )}
      lastResult={lastResult}
    />
  )
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
