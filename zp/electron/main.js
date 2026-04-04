/**
 * main.js — Electron main process
 *
 * Equivalente ao PSClient.exe em Qt/C++.
 * Responsável por:
 *   - Criar a janela principal (≈ QMainWindow)
 *   - Gerenciar o BrowserView embutido (≈ QWebEngineView)
 *   - Interceptar requests HTTP/S (≈ QWebEngineUrlRequestInterceptor)
 *   - Injetar JavaScript na página (≈ QWebEnginePage::runJavaScript)
 *   - Registrar hotkeys globais (≈ QHotkey / RegisterHotKey)
 *   - Expor IPC para o renderer React (≈ Qt signals/slots)
 *   - Gerenciar configurações (≈ QSettings / .ini)
 *   - Controlar processos externos (≈ QProcess::startDetached)
 */

const {
  app,
  BrowserWindow,
  BrowserView,
  ipcMain,
  globalShortcut,
  session,
  shell,
  dialog,
} = require('electron')
const path = require('path')
const fs   = require('fs')
let autoUpdater = null

const store      = require('./store')
const interceptor = require('./interceptor')
const injector   = require('./injector')
const hotkeys    = require('./hotkeys')
const radar      = require('./radar')
const gameProxy  = require('./game-proxy')
const worldNavigator = require('./world-navigator')
const {
  chooseCombatTarget,
  isPveFarmTarget,
  isPveHostileTarget,
  isPvpHostileTarget,
  normalizeMonsterTypeIds,
} = require('./combat-utils')
const createCentralService = require('./central-service')
const createSwfEventService = require('./swf-event-service')
const createNavigationService = require('./navigation-service')
const createInvasionService = require('./invasion-service')

// URL do jogo — igual ao PSClient original
const TARGET_URL = 'https://www.piratestorm.com'

// User-Agent idêntico ao do PSClient (BigpointClient/0.1.3-1)
const TARGET_USER_AGENT = 'BigpointClient/0.1.3-1'

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged

// ─────────────────────────────────────────────
// Flash PPAPI — carrega o HCSFP64.dll (pepflashplayer PPAPI)
// Precisa ser configurado ANTES de app.whenReady()
// ─────────────────────────────────────────────
const flashPath = isDev
  ? path.join(__dirname, '..', 'plugins', 'HCSFP64.dll')
  : path.join(process.resourcesPath, 'plugins', 'HCSFP64.dll')
app.commandLine.appendSwitch('ppapi-flash-path', flashPath)
app.commandLine.appendSwitch('ppapi-flash-version', '50.0.20.300')
app.commandLine.appendSwitch('disable-features', 'FlashDeprecationWarning')
const invasionService = createInvasionService({
  executeGameCommand: executeGameCommand,
  notifyRenderer,
})
app.commandLine.appendSwitch('allow-outdated-plugins')
const swfEventService = createSwfEventService({
  radar,
  worldNavigator,
  invasionService,
  notifyRenderer,
  sendOverlayLog: (payload) => {
    if (!browserView) return
    try {
      browserView.webContents.send('radar:overlay-log', payload)
    } catch (_) {}
  },
})
const navigationService = createNavigationService({
  worldNavigator,
  executeGameCommand: executeGameCommand,
  getPlayerPos: () => gameProxy.getPlayerPos(),
  notifyRenderer,
})
const centralService = createCentralService({
  app,
  fs,
  path,
  store,
  radar,
  worldNavigator,
  getMainWindow: () => mainWindow,
  getBrowserView: () => browserView,
  notifyRenderer,
  resizeBrowserView,
  getBrowserInsets: () => browserInsets,
  setBrowserInsets: (nextInsets) => { browserInsets = nextInsets },
  shell,
  dialog,
  swfEventService,
  invasionService,
})

let mainWindow  = null   // janela principal
let browserView = null   // browser embutido (≈ QWebEngineView)

function copyDirectoryRecursive(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return false
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true })

  const entries = fs.readdirSync(srcDir, { withFileTypes: true })
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name)
    const destPath = path.join(destDir, entry.name)
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath)
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath)
    }
  }
  return true
}

function removePathRecursive(targetPath) {
  if (!fs.existsSync(targetPath)) return
  const stat = fs.lstatSync(targetPath)
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(targetPath)) {
      removePathRecursive(path.join(targetPath, entry))
    }
    fs.rmdirSync(targetPath)
  } else {
    fs.unlinkSync(targetPath)
  }
}

function removeDirectoryContents(dirPath) {
  if (!fs.existsSync(dirPath)) return
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name)
    removePathRecursive(fullPath)
  }
}

function directoryHasEntries(dirPath) {
  try {
    return fs.existsSync(dirPath) && fs.readdirSync(dirPath).length > 0
  } catch (_) {
    return false
  }
}

function getRepoCachePath() {
  const devCacheDir = path.join(__dirname, '..', 'cache', 'Cache')
  if (fs.existsSync(devCacheDir)) return devCacheDir

  const devPath = path.join(__dirname, '..', 'cache')
  if (fs.existsSync(devPath)) return devPath

  const packagedCacheDir = path.join(process.resourcesPath, 'cache', 'Cache')
  if (fs.existsSync(packagedCacheDir)) return packagedCacheDir

  const packagedPath = path.join(process.resourcesPath, 'cache')
  if (fs.existsSync(packagedPath)) return packagedPath

  return null
}

function looksLikeChromiumCacheDir(dirPath) {
  try {
    const names = new Set(fs.readdirSync(dirPath))
    return names.has('index') && [...names].some((name) => /^data_\d+$/.test(name))
  } catch (_) {
    return false
  }
}

function buildDirectorySignature(dirPath) {
  const parts = []

  function walk(currentPath, basePath) {
    const entries = fs.readdirSync(currentPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const fullPath = path.join(currentPath, entry.name)
      const relPath = path.relative(basePath, fullPath)
      if (entry.isDirectory()) {
        parts.push('dir:' + relPath)
        walk(fullPath, basePath)
      } else if (entry.isFile()) {
        const stat = fs.statSync(fullPath)
        parts.push(`file:${relPath}:${stat.size}:${stat.mtimeMs}`)
      }
    }
  }

  walk(dirPath, dirPath)
  return parts.join('|')
}

function cleanupLegacyRootCacheCopies(sessionRoot) {
  try {
    const entries = fs.readdirSync(sessionRoot, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const name = entry.name
      if (name === 'index' || /^data_\d+$/.test(name) || /^f_[0-9a-f]+$/i.test(name)) {
        removePathRecursive(path.join(sessionRoot, name))
      }
    }
  } catch (_) {}
}

function seedSessionCacheFromRepo() {
  const repoCachePath = getRepoCachePath()
  if (!repoCachePath) {
    console.log('[cache] No repo cache found')
    return
  }

  const sessionRoot = path.join(app.getPath('userData'), 'Partitions', 'launcher')
  const seedMarkerPath = path.join(sessionRoot, '.repo-cache-seeded')
  const repoSignature = buildDirectorySignature(repoCachePath)
  const sourceIsRawCache = looksLikeChromiumCacheDir(repoCachePath)
  const targetRoot = sourceIsRawCache ? path.join(sessionRoot, 'Cache') : sessionRoot
  const previousSignature = fs.existsSync(seedMarkerPath) ? fs.readFileSync(seedMarkerPath, 'utf8') : ''

  if (previousSignature === repoSignature && directoryHasEntries(targetRoot)) {
    console.log('[cache] Session cache already seeded')
    return
  }

  try {
    fs.mkdirSync(sessionRoot, { recursive: true })
    if (sourceIsRawCache) {
      cleanupLegacyRootCacheCopies(sessionRoot)
      removeDirectoryContents(targetRoot)
    }
    copyDirectoryRecursive(repoCachePath, targetRoot)
    fs.mkdirSync(sessionRoot, { recursive: true })
    fs.writeFileSync(seedMarkerPath, repoSignature, 'utf8')
    console.log('[cache] Seeded session cache from', repoCachePath, 'to', targetRoot)
  } catch (error) {
    console.warn('[cache] Failed to seed session cache:', error.message)
  }
}

function persistSessionCacheToRepo() {
  const sessionCacheDir = path.join(app.getPath('userData'), 'Partitions', 'launcher', 'Cache')
  if (!directoryHasEntries(sessionCacheDir)) {
    console.log('[cache] Session cache is empty, nothing to persist')
    return
  }

  const repoCacheRoot = path.join(__dirname, '..', 'cache')
  const repoCacheDir = path.join(repoCacheRoot, 'Cache')

  try {
    fs.mkdirSync(repoCacheRoot, { recursive: true })
    removeDirectoryContents(repoCacheDir)
    copyDirectoryRecursive(sessionCacheDir, repoCacheDir)
    console.log('[cache] Persisted session cache from', sessionCacheDir, 'to', repoCacheDir)
  } catch (error) {
    console.warn('[cache] Failed to persist session cache:', error.message)
  }
}

// ─────────────────────────────────────────────
// Criação da janela principal
// ─────────────────────────────────────────────
function createWindow() {
  const savedBounds = store.get('window.bounds', { width: 1280, height: 800, x: undefined, y: undefined })

  mainWindow = new BrowserWindow({
    ...savedBounds,
    minWidth: 900,
    minHeight: 600,
    frame: true,
    autoHideMenuBar: true,
    title: 'ANZ-AnonymouZ',
    // Cor de fundo sólida evita flash branco ao iniciar
    backgroundColor: '#0f0f13',
    // Não mostra janela vazia antes do React carregar
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Mantém rendering mesmo quando a janela está minimizada/oculta
      backgroundThrottling: false,
      additionalArguments: [`--app-path=${app.getAppPath()}`],
    },
  })

  // Carrega a UI React (dev = servidor Vite, prod = dist/)
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.setMenuBarVisibility(false)

  // Persiste tamanho/posição da janela ao fechar (≈ window.ini)
  mainWindow.on('close', () => {
    if (!mainWindow.isMaximized()) {
      store.set('window.bounds', mainWindow.getBounds())
    }
    store.set('window.maximized', mainWindow.isMaximized())
    persistSessionCacheToRepo()
  })

  // .once evita vários resize/move + createBrowserView se ready-to-show disparar de novo (ex.: maximize)
  mainWindow.once('ready-to-show', () => {
    if (store.get('window.maximized', false)) mainWindow.maximize()
    // Mostra só quando tudo está pronto — evita flash branco inicial
    mainWindow.show()
    createBrowserView().then(() => {
      hotkeys.register(mainWindow, browserView)
    }).catch((error) => {
      console.warn('[main] Failed to create browser view:', error.message)
    })

    // Só setBounds manual (sem setAutoResize) — debounce em resize/move
    let boundsTimer = null
    const scheduleResize = () => {
      if (boundsTimer) clearTimeout(boundsTimer)
      boundsTimer = setTimeout(resizeBrowserView, 16)
    }
    mainWindow.on('resize', scheduleResize)
    mainWindow.on('move', scheduleResize)
  })
}

// ─────────────────────────────────────────────
// BrowserView — browser embutido
// Equivalente ao QWebEngineView do Qt.
// Roda em processo separado (igual QtWebEngineProcess.exe).
// ─────────────────────────────────────────────
async function createBrowserView() {
  if (browserView && mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.removeBrowserView(browserView)
    } catch (_) {}
    browserView = null
  }

  const ses = session.fromPartition('persist:launcher')

  // Interceptação (registrada no máximo 1× por session — ver interceptor.js)
  interceptor.setup(ses, () => mainWindow)

  // Aplica o User-Agent do PSClient (BigpointClient/0.1.3-1) na session
  const userAgent = store.get('settings.userAgent', TARGET_USER_AGENT)
  ses.setUserAgent(userAgent)

  browserView = new BrowserView({
    webPreferences: {
      session: ses,
      nodeIntegration: false,
      contextIsolation: false,
      preload: path.join(__dirname, 'inject-preload.js'),
      backgroundThrottling: false,
      plugins: true,
      allowRunningInsecureContent: true,
    },
  })

  if (typeof browserView.setBackgroundColor === 'function') {
    browserView.setBackgroundColor('#0f0f13')
  }

  mainWindow.addBrowserView(browserView)
  resizeBrowserView()

  // NÃO usar setAutoResize junto com setBounds manual: o auto-resize preenche a
  // janela inteira e o resizeBrowserView() desloca o view (topo/rodapé React).
  // Os dois brigam e o BrowserView pisca sem parar.

  // ── Eventos do webContents do BrowserView ──

  // Equivalente ao javaScriptAlert override do Qt:
  // o inject.js chama alert("key=value") e aqui interceptamos
  browserView.webContents.on('new-window', (event) => {
    event.preventDefault()
  })

  // Injeta alert override o mais cedo possível (antes do Flash carregar)
  browserView.webContents.on('dom-ready', () => {
    const earlyOverride = `
      ;(function(){
        if(window.__earlyAlertActive) return;
        window.__earlyAlertActive = true;
        var _origAlert = window.alert;
        window.__alertLog = [];
        window.alert = function(msg) {
          window.__alertLog.push({msg: String(msg).substring(0,500), ts: Date.now()});
          if (typeof msg === 'string' && msg.indexOf('=') !== -1) {
            try { if(window.__launcher) window.__launcher.send(msg.substring(0,msg.indexOf('=')), msg.substring(msg.indexOf('=')+1)); } catch(e){}
            return;
          }
          if (typeof msg === 'string' && msg === 'disconnected') {
            try { if(window.__launcher) window.__launcher.send('disconnected',''); } catch(e){}
            return;
          }
          try { if(window.__launcher) window.__launcher.send('alert', String(msg)); } catch(e){}
        };

        // Wrap funções globais que Flash pode chamar via ExternalInterface
        var fns = ['showClient','debugProxy','thisMovie','getNetworkInfos','postToWall',
                    'openTrailer','loadClient','IQ_ClientLoaded','showPopup','openExternalLink',
                    'openPaymentLayer','trackEvent'];
        for(var i=0;i<fns.length;i++){
          (function(name){
            var orig = window[name];
            if(typeof orig === 'function'){
              window[name] = function(){
                try { if(window.__launcher) window.__launcher.send('flash:call', name + '(' + Array.prototype.slice.call(arguments).join(',') + ')'); } catch(e){}
                return orig.apply(this, arguments);
              };
            }
          })(fns[i]);
        }

        console.log('[launcher] early alert override + function wrapping active');
      })();
    `
    browserView.webContents.executeJavaScript(earlyOverride).catch(() => {})
  })

  // Injeção de JS após a página carregar (≈ QWebEnginePage::runJavaScript após loadFinished)
  browserView.webContents.on('did-finish-load', () => {
    injector.injectAll(browserView.webContents)
    notifyRenderer('browser:loaded', { url: browserView.webContents.getURL() })
  })

  browserView.webContents.on('did-navigate', (_, url) => {
    notifyRenderer('browser:navigate', { url })
  })

  browserView.webContents.on('page-title-updated', (_, title) => {
    notifyRenderer('browser:title', { title })
  })

  let htmlDumping = false
  let htmlChunks = []
  browserView.webContents.on('console-message', (_, level, message) => {
    if (message === '__HTML_DUMP_START__') {
      htmlDumping = true
      htmlChunks = []
      return
    }
    if (message === '__HTML_DUMP_END__') {
      htmlDumping = false
      const dumpPath = path.join(app.getPath('userData'), 'game-page.html')
      fs.writeFileSync(dumpPath, htmlChunks.join(''), 'utf8')
      console.log('[main] HTML dump saved to', dumpPath)
      notifyRenderer('browser:console', { level: 1, message: 'HTML dump saved: ' + dumpPath })
      htmlChunks = []
      return
    }
    if (htmlDumping) {
      htmlChunks.push(message)
      return
    }

    centralService.handleBrowserConsole(level, message)
  })

  // Carrega a URL do jogo (persiste via settings, padrão = piratestorm.com)
  browserView.webContents.loadURL(store.get('settings.url', TARGET_URL))
  syncAutoAttackTimer()
}

// Altura extra quando um painel está aberto (overlay sobre o BrowserView)
let browserInsets = { top: 44, right: 0, bottom: 22, left: 0 }

function resizeBrowserView() {
  if (!browserView || !mainWindow) return
  const { width, height } = mainWindow.getContentBounds()
  const topH = Math.max(0, browserInsets.top || 0)
  const rightW = Math.max(0, browserInsets.right || 0)
  const bottomH = Math.max(0, browserInsets.bottom || 0)
  const leftW = Math.max(0, browserInsets.left || 0)
  browserView.setBounds({
    x: leftW,
    y: topH,
    width: Math.max(0, width - leftW - rightW),
    height: Math.max(0, height - topH - bottomH),
  })
}

// ─────────────────────────────────────────────
// IPC — comunicação entre main process e React
// Equivalente ao sistema de sinais/slots do Qt.
// O renderer envia mensagens via ipcRenderer (preload.js)
// e o main responde ou executa ações.
// ─────────────────────────────────────────────

// Navegar para uma URL
ipcMain.handle('browser:navigate', (_, url) => centralService.handleUiInput('browser:navigate', url))

// Recarregar a página
ipcMain.handle('browser:reload', () => centralService.handleUiInput('browser:reload'))

ipcMain.handle('browser:clear-cache-reload', () => centralService.handleUiInput('browser:clear-cache-reload'))

// Voltar / Avançar
ipcMain.handle('browser:back', () => centralService.handleUiInput('browser:back'))
ipcMain.handle('browser:forward', () => centralService.handleUiInput('browser:forward'))

// Executar JavaScript na página (≈ QWebEnginePage::runJavaScript)
ipcMain.handle('browser:exec-js', (_, code) => centralService.handleUiInput('browser:exec-js', code))

// Abrir DevTools do browser embutido
ipcMain.handle('browser:devtools', () => centralService.handleUiInput('browser:devtools'))

// Redimensiona o BrowserView quando um painel abre/fecha na UI React
ipcMain.handle('panel:resize', (_, payload) => centralService.handleUiInput('panel:resize', payload))

// Ler/gravar configurações (≈ QSettings)
ipcMain.handle('store:get', (_, key, defaultVal) => centralService.handleUiInput('store:get', { key, defaultVal }))
ipcMain.handle('store:set', (_, key, value) => centralService.handleUiInput('store:set', { key, value }))
ipcMain.handle('store:getAll', () => centralService.handleUiInput('store:getAll'))

// Abrir link externo no navegador padrão
ipcMain.handle('shell:open', (_, url) => centralService.handleUiInput('shell:open', url))

// Informações da aplicação
ipcMain.handle('app:version', () => centralService.handleUiInput('app:version'))
ipcMain.handle('app:path', () => centralService.handleUiInput('app:path'))

// Abrir dialog de arquivo
ipcMain.handle('dialog:open', (_, options) => centralService.handleUiInput('dialog:open', options))
ipcMain.handle('swf:get-state', () => centralService.handleUiInput('swf:get-state'))
ipcMain.handle('swf:get-logs', (_, type) => centralService.handleUiInput('swf:get-logs', { type }))
ipcMain.handle('swf:clear-logs', (_, type) => centralService.handleUiInput('swf:clear-logs', { type }))
ipcMain.handle('swf:get-types', () => centralService.handleUiInput('swf:get-types'))
ipcMain.handle('invasions:get-state', () => centralService.handleUiInput('invasions:get-state'))
ipcMain.handle('invasions:refresh', () => centralService.handleUiInput('invasions:refresh'))

// ─────────────────────────────────────────────
// IPC — dados vindos da página Flash (inject.js → inject-preload.js → aqui)
// Equivalente ao javaScriptAlert handler do Qt PSClient
// ─────────────────────────────────────────────
ipcMain.on('page:data', (_, payload) => {
  centralService.handlePageData(payload)
})

ipcMain.handle('page:invoke', async (_, payload) => {
  const { key, data } = payload || {}
  return { key, received: true }
})

ipcMain.handle('radar:state', () => radar.getState())
ipcMain.handle('radar:clear', () => { radar.clearLog(); return true })
ipcMain.handle('world:ingest-event', (_, event) => worldNavigator.ingestWorldEvent(event))
ipcMain.handle('world:get-current-map-id', () => worldNavigator.getCurrentMapId())
ipcMain.handle('world:get-state', () => worldNavigator.getState())
ipcMain.handle('world:plan-route', (_, input) => worldNavigator.planRoute(input))
ipcMain.handle('world:reset', () => { worldNavigator.reset(); return true })

// ─────────────────────────────────────────────
// IPC — TCP Game Proxy
// ─────────────────────────────────────────────
ipcMain.handle('proxy:start', (_, opts) => {
  return gameProxy.start({
    ...opts,
    onPacket: (dir, data, entry) => {
      centralService.handleProxyPacket(dir, data, entry)
    },
  })
})
ipcMain.handle('proxy:stop', () => { gameProxy.stop(); return true })
ipcMain.handle('proxy:log', () => gameProxy.getLog())
ipcMain.handle('proxy:info', () => gameProxy.getRemoteInfo())
ipcMain.handle('proxy:entities', () => gameProxy.getEntities())
ipcMain.handle('proxy:playerPos', () => gameProxy.getPlayerPos())
ipcMain.handle('proxy:combat', () => gameProxy.getCombatLog())
ipcMain.handle('proxy:mapInfo', () => gameProxy.getMapInfo())

// Executar comando no Flash (moveTo, attackEntity, etc.)
ipcMain.handle('game:command', async (_, { method, args }) => {
  return executeGameCommand(method, args)
})

ipcMain.handle('navigation:start', (_, input) => navigationService.start(input))
ipcMain.handle('navigation:stop', () => navigationService.stop('Stopped by user'))
ipcMain.handle('navigation:state', () => navigationService.getState())

// ─────────────────────────────────────────────
// Auto-ataque: players no range, exceto nicks aliados (lista)
// ─────────────────────────────────────────────
let autoAttackTimer = null
const combatState = {
  mode: 'off',
  currentTargetId: null,
  lastAttackAt: 0,
  lastDecision: null,
}

async function executeGameCommand(method, args) {
  if (!browserView) return { error: 'No browser view' }
  if (typeof method !== 'string' || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(method)) {
    return { error: 'Invalid method name' }
  }

  const safeArgs = Array.isArray(args) ? args : []
  const normalizedArgsResult = normalizeBridgeArgs(method, safeArgs)
  if (normalizedArgsResult.error) {
    try {
      browserView.webContents.send('command:overlay-log', {
        method,
        args: safeArgs,
        result: { error: normalizedArgsResult.error },
        error: true,
        ts: Date.now(),
        tsLabel: new Date().toLocaleTimeString(),
      })
    } catch (_) {}
    return { error: normalizedArgsResult.error }
  }

  const finalArgs = normalizedArgsResult.args
  console.log('[command]', method, finalArgs)

  if ((method === 'moveTo21' || method === 'moveTo') && finalArgs.length >= 2) {
    const worldState = worldNavigator.getState()
    const maxX = Number(worldState?.currentMapMeta?.maxX)
    const maxY = Number(worldState?.currentMapMeta?.maxY)
    const targetX = Number(finalArgs[0])
    const targetY = Number(finalArgs[1])

    if (
      Number.isFinite(maxX) &&
      Number.isFinite(maxY) &&
      Number.isFinite(targetX) &&
      Number.isFinite(targetY) &&
      (targetX < 0 || targetX > maxX || targetY < 0 || targetY > maxY)
    ) {
      const error = `Target out of bounds for current map: (${targetX}, ${targetY}) not in 0..${maxX}, 0..${maxY}`
      try {
        browserView.webContents.send('command:overlay-log', {
          method,
          args: finalArgs,
          result: { error },
          error: true,
          ts: Date.now(),
          tsLabel: new Date().toLocaleTimeString(),
        })
      } catch (_) {}
      return { error, bounds: { maxX, maxY } }
    }
  }

  const code =
    '(function(){' +
    'var preferredId=window.__launcherFlashObjectId;' +
    'var el=preferredId?document.getElementById(preferredId):null;' +
    'if(!el){el=document.getElementById("piratesClient");}' +
    'if(!el){var ox=document.getElementsByTagName("object");if(ox&&ox.length)el=ox[0];}' +
    'if(!el){var ex=document.getElementsByTagName("embed");if(ex&&ex.length)el=ex[0];}' +
    'if(!el)return {error:"flash object not found", preferredId: preferredId || null};' +
    'var method=' + JSON.stringify(method) + ';' +
    'if(typeof el[method]!=="function")return {error:"Method not available: "+method, objectId: el.id || null, objectTag: el.tagName || null};' +
    'var result=el[method].apply(el,' + JSON.stringify(finalArgs) + ');' +
    'return {ok:true,result:result,objectId:el.id || null,objectTag:el.tagName || null};' +
    '})()'
  try {
    const result = await browserView.webContents.executeJavaScript(code)
    try {
      browserView.webContents.send('command:overlay-log', {
        method,
        args: finalArgs,
        result,
        ts: Date.now(),
        tsLabel: new Date().toLocaleTimeString(),
      })
    } catch (_) {}
    return result
  } catch (e) {
    try {
      browserView.webContents.send('command:overlay-log', {
        method,
        args: finalArgs,
        result: { error: e.message },
        error: true,
        ts: Date.now(),
        tsLabel: new Date().toLocaleTimeString(),
      })
    } catch (_) {}
    return { error: e.message }
  }
}

function normalizeBridgeArgs(method, args) {
  if (method !== 'moveTo21' && method !== 'moveTo') {
    return { args }
  }

  const normalized = normalizeMoveArgs(args)
  if (!normalized) {
    return {
      error: 'moveTo21 requires world coordinates as two numbers. Supported formats: 1112,1812 | [1112,1812] | {x:1112,y:1812}',
    }
  }

  const [x, y] = normalized
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return {
      error: 'moveTo21 parsed args are invalid. typeof x/y must be number and finite',
    }
  }

  return { args: [x, y] }
}

function normalizeMoveArgs(args) {
  if (!Array.isArray(args) || args.length === 0) return null

  if (args.length === 1) {
    const first = args[0]

    if (Array.isArray(first) && first.length >= 2) {
      const x = parseNumericArg(first[0])
      const y = parseNumericArg(first[1])
      return x == null || y == null ? null : [x, y]
    }

    if (first && typeof first === 'object') {
      const x = parseNumericArg(first.x)
      const y = parseNumericArg(first.y)
      return x == null || y == null ? null : [x, y]
    }

    if (typeof first === 'string') {
      const trimmed = first.trim()

      if (trimmed.startsWith('[')) {
        try {
          const parsedArray = JSON.parse(trimmed)
          if (Array.isArray(parsedArray) && parsedArray.length >= 2) {
            const x = parseNumericArg(parsedArray[0])
            const y = parseNumericArg(parsedArray[1])
            return x == null || y == null ? null : [x, y]
          }
        } catch (_) {}
      }

      if (trimmed.startsWith('{')) {
        try {
          const normalizedObjectText = trimmed.replace(/([,{]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3')
          const parsedObject = JSON.parse(normalizedObjectText)
          const x = parseNumericArg(parsedObject && parsedObject.x)
          const y = parseNumericArg(parsedObject && parsedObject.y)
          return x == null || y == null ? null : [x, y]
        } catch (_) {}
      }

      const compact = trimmed.startsWith('(') && trimmed.endsWith(')')
        ? trimmed.slice(1, -1)
        : trimmed
      const parts = compact.split(',').map((part) => part.trim()).filter(Boolean)
      if (parts.length >= 2) {
        const x = parseNumericArg(parts[0])
        const y = parseNumericArg(parts[1])
        return x == null || y == null ? null : [x, y]
      }
    }
  }

  if (args.length >= 2) {
    const x = parseNumericArg(args[0])
    const y = parseNumericArg(args[1])
    return x == null || y == null ? null : [x, y]
  }

  return null
}

function parseNumericArg(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }

  return null
}

function resolveCombatMode(cfg) {
  if (!cfg || cfg.enabled === false) return 'off'

  const mode = typeof cfg.mode === 'string' ? cfg.mode : ''
  if (mode === 'full_pve' || mode === 'hostile_pvp' || mode === 'pve_hostile_pvp' || mode === 'pve_all_pvp' || mode === 'off') {
    return mode
  }

  return cfg.enabled ? 'hostile_pvp' : 'off'
}

function normalizeAutoAttackConfig(cfg) {
  const next = cfg && typeof cfg === 'object' ? { ...cfg } : {}
  const rawMonsterTypeIds = Array.isArray(next.monsterTypeIds) ? next.monsterTypeIds : []
  const normalizedMonsterTypeIds = rawMonsterTypeIds
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value))

  // Compatibilidad con el valor legado que introdujimos por error.
  if (normalizedMonsterTypeIds.length === 1 && normalizedMonsterTypeIds[0] === 2) {
    next.monsterTypeIds = []
  } else {
    next.monsterTypeIds = normalizedMonsterTypeIds
  }

  return next
}

function getCombatRuntimeState() {
  return {
    mode: combatState.mode,
    currentTargetId: combatState.currentTargetId,
    lastAttackAt: combatState.lastAttackAt,
    lastDecision: combatState.lastDecision ? { ...combatState.lastDecision } : null,
  }
}

function buildCombatSelectionLog(mode, entity, reason) {
  return {
    mode,
    chosenTargetId: entity?.objectId ?? null,
    reason,
    relationState: entity?.relationState ?? null,
    isHuman: entity?.isHuman === true,
    typeId: entity?.typeId ?? null,
    currentHealth: entity?.currentHealth ?? null,
    maxHealth: entity?.maxHealth ?? null,
  }
}

function buildCombatStatusLog(mode, reason, extra) {
  return {
    mode,
    chosenTargetId: null,
    reason,
    relationState: null,
    isHuman: null,
    typeId: null,
    currentHealth: null,
    maxHealth: null,
    ...(extra && typeof extra === 'object' ? extra : {}),
  }
}

function emitMainDebugLog(prefix, payload) {
  const text = prefix + ' ' + JSON.stringify(payload)
  console.log(text)
  notifyRenderer('browser:console', {
    level: 1,
    message: text,
  })
}

function setCombatLastDecision(nextDecision, options) {
  const nextText = nextDecision ? JSON.stringify(nextDecision) : ''
  const previousText = combatState.lastDecision ? JSON.stringify(combatState.lastDecision) : ''
  combatState.lastDecision = nextDecision ? { ...nextDecision } : null

  if (options?.log !== false && nextText && nextText !== previousText) {
    emitMainDebugLog('[combat]', nextDecision)
  }
}

function getEntitySnapshotState() {
  return worldNavigator.getState()
}

function getCombatPlayerPosition(worldState) {
  if (worldState?.playerPosition && Number.isFinite(Number(worldState.playerPosition.x)) && Number.isFinite(Number(worldState.playerPosition.y))) {
    return worldState.playerPosition
  }

  const proxyPos = gameProxy.getPlayerPos()
  if (proxyPos && Number.isFinite(Number(proxyPos.x)) && Number.isFinite(Number(proxyPos.y)) && !(Number(proxyPos.x) === 0 && Number(proxyPos.y) === 0)) {
    return proxyPos
  }

  return null
}

function findEntityById(entities, objectId) {
  const parsedId = Number(objectId)
  if (!Number.isInteger(parsedId)) return null
  return entities.find((entity) => Number(entity?.objectId) === parsedId) || null
}

function doesEntityMatchCombatMode(entity, mode, cfg) {
  if (mode === 'full_pve') {
    return isPveFarmTarget(entity, { monsterTypeIds: cfg?.monsterTypeIds })
  }
  if (mode === 'hostile_pvp') {
    return isPvpHostileTarget(entity)
  }
  if (mode === 'pve_hostile_pvp') {
    return isPvpHostileTarget(entity) || isPveFarmTarget(entity, { monsterTypeIds: cfg?.monsterTypeIds })
  }
  if (mode === 'pve_all_pvp') {
    return (
      (entity?.isHuman === true && Number(entity?.currentHealth) > 0 && (Number(entity?.relationState) === 1 || Number(entity?.relationState) === 2)) ||
      isPveFarmTarget(entity, { monsterTypeIds: cfg?.monsterTypeIds })
    )
  }
  return false
}

async function queryCurrentTargetId() {
  const result = await executeGameCommand('getCurrentTarget21', [])
  if (result?.error) return null

  const rawValue = result && typeof result === 'object' && 'result' in result
    ? result.result
    : result
  const parsed = Number(rawValue)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

async function stopCurrentAttack(reason) {
  if (combatState.currentTargetId == null) {
    if (reason === 'combat_mode_off') {
      setCombatLastDecision(null, { log: false })
    }
    return
  }

  const previousTargetId = combatState.currentTargetId
  combatState.currentTargetId = null
  setCombatLastDecision({
    mode: combatState.mode,
    chosenTargetId: null,
    reason: reason || 'stop_attack',
    relationState: null,
    isHuman: null,
    typeId: null,
    currentHealth: null,
    maxHealth: null,
  })

  emitMainDebugLog('[combat]', {
    mode: combatState.mode,
    chosenTargetId: null,
    previousTargetId,
    reason: reason || 'stop_attack',
  })

  await executeGameCommand('stopAttack21', [])
}

async function runAutoAttackTick() {
  const cfg = normalizeAutoAttackConfig(store.get('autoAttack', {}))
  const mode = resolveCombatMode(cfg)
  combatState.mode = mode

  if (mode === 'off' || !browserView) {
    if (combatState.currentTargetId != null) {
      await stopCurrentAttack('combat_mode_off')
    }
    return
  }

  try {
    if (browserView.webContents.isDestroyed()) return
  } catch (_) {
    return
  }

  const worldState = getEntitySnapshotState()
  const entities = Array.isArray(worldState?.entities) ? worldState.entities : []
  const pos = getCombatPlayerPosition(worldState)
  const rangePx = typeof cfg.rangePx === 'number' && cfg.rangePx > 0 ? cfg.rangePx : 1600
  const monsterTypeIds = normalizeMonsterTypeIds(cfg.monsterTypeIds)
  const currentTargetEntity = findEntityById(entities, combatState.currentTargetId)

  if (combatState.currentTargetId != null && !doesEntityMatchCombatMode(currentTargetEntity, mode, { monsterTypeIds })) {
    await stopCurrentAttack('current_target_no_longer_valid')
  }

  if (entities.length === 0) {
    setCombatLastDecision(buildCombatStatusLog(mode, 'no_entities_visible'))
    return
  }

  const selection = chooseCombatTarget({
    mode,
    entities,
    playerPosition: pos,
    currentTargetId: combatState.currentTargetId,
    rangePx,
    monsterTypeIds,
  })

  if (!selection || !selection.entity) {
    if (combatState.currentTargetId != null) {
      await stopCurrentAttack('no_valid_targets')
    } else {
      setCombatLastDecision(buildCombatStatusLog(mode, 'no_valid_targets_for_mode', {
        entityCount: entities.length,
        hasPlayerPosition: !!pos,
        sampleEntities: entities.slice(0, 5).map((entity) => ({
          objectId: entity?.objectId ?? null,
          displayName: entity?.displayName ?? null,
          isHuman: entity?.isHuman === true,
          relationState: entity?.relationState ?? null,
          typeId: entity?.typeId ?? null,
          currentHealth: entity?.currentHealth ?? null,
          maxHealth: entity?.maxHealth ?? null,
          isAlive: entity?.isAlive === true,
        })),
      }))
    }
    return
  }

  const chosen = selection.entity
  const chosenTargetId = Number(chosen.objectId)
  if (!Number.isInteger(chosenTargetId) || chosenTargetId <= 0) return

  if (combatState.currentTargetId === chosenTargetId) {
    return
  }

  try {
    const flashCurrentTargetId = await queryCurrentTargetId()
    if (flashCurrentTargetId === chosenTargetId) {
      combatState.currentTargetId = chosenTargetId
      setCombatLastDecision(buildCombatSelectionLog(mode, chosen, selection.reason))
      return
    }
  } catch (_) {}

  const attackResult = await executeGameCommand('attackEntity21', [chosenTargetId])
  if (attackResult && !attackResult.error) {
    combatState.currentTargetId = chosenTargetId
    combatState.lastAttackAt = Date.now()
    setCombatLastDecision(buildCombatSelectionLog(mode, chosen, selection.reason))
    return
  }

  combatState.currentTargetId = null
  setCombatLastDecision(buildCombatStatusLog(mode, 'attack_command_failed', {
    attemptedTargetId: chosenTargetId,
    error: attackResult?.error || null,
  }))
}

function syncAutoAttackTimer() {
  if (autoAttackTimer) {
    clearInterval(autoAttackTimer)
    autoAttackTimer = null
  }
  const cfg = normalizeAutoAttackConfig(store.get('autoAttack', {}))
  if (resolveCombatMode(cfg) !== 'off') {
    autoAttackTimer = setInterval(runAutoAttackTick, 550)
  }
}

ipcMain.handle('autoAttack:get', () =>
  ({
    ...normalizeAutoAttackConfig(store.get('autoAttack', {
      enabled: false,
      mode: 'full_pve',
      allyNicks: '',
      rangePx: 1600,
      useTcpAttack: true,
      monsterTypeIds: [],
      attackTemplateHex: '',
      attackTargetOffset: -1,
    })),
    combat: getCombatRuntimeState(),
  })
)

ipcMain.handle('autoAttack:set', (_, partial) => {
  const cur = normalizeAutoAttackConfig(store.get('autoAttack', {}))
  const next = normalizeAutoAttackConfig({ ...cur, ...partial })
  store.set('autoAttack', next)
  combatState.mode = resolveCombatMode(next)
  if (next.attackTemplateHex && typeof next.attackTargetOffset === 'number' && next.attackTargetOffset >= 0) {
    gameProxy.protocol.loadAttackTemplate(next.attackTemplateHex, next.attackTargetOffset)
  }
  syncAutoAttackTimer()
  if (combatState.mode === 'off') {
    stopCurrentAttack('combat_mode_off').catch(() => {})
  } else if (partial && Object.prototype.hasOwnProperty.call(partial, 'enabled') && partial.enabled === true) {
    setCombatLastDecision(buildCombatStatusLog(combatState.mode, 'bot_started'), { log: false })
  }
  return {
    ...next,
    combat: getCombatRuntimeState(),
  }
})

ipcMain.handle('autoAttack:armLearn', (_, { targetId }) => {
  const id = Number(targetId)
  if (!Number.isFinite(id) || id <= 0) return { ok: false, error: 'invalid id' }
  gameProxy.armLearnAttack(id >>> 0)
  return { ok: true }
})

ipcMain.handle('proxy:clientCmds', () => gameProxy.getRecentClientCmds())

// ─────────────────────────────────────────────
// Utilitário: envia eventos para o renderer React
// Equivalente a emitir um sinal Qt para o widget
// ─────────────────────────────────────────────
function notifyRenderer(channel, data) {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return
    const wc = mainWindow.webContents
    if (!wc || wc.isDestroyed()) return
    wc.send(channel, data)
  } catch (_) {}
}

// Expõe notifyRenderer para outros módulos (ex: interceptor.js)
global.notifyRenderer = notifyRenderer

// ─────────────────────────────────────────────
// Auto-updater (≈ Updater.exe)
// ─────────────────────────────────────────────
function setupUpdater() {
  try {
    autoUpdater = require('electron-updater').autoUpdater
  } catch (e) {
    console.warn('[updater] electron-updater indisponível:', e.message)
    return
  }
  autoUpdater.autoDownload = false

  autoUpdater.on('update-available', (info) => {
    notifyRenderer('updater:available', info)
  })
  autoUpdater.on('download-progress', (progress) => {
    notifyRenderer('updater:progress', progress)
  })
  autoUpdater.on('update-downloaded', (info) => {
    notifyRenderer('updater:downloaded', info)
  })
  autoUpdater.on('error', (err) => {
    notifyRenderer('updater:error', { message: err.message })
  })

  ipcMain.handle('updater:check', () => autoUpdater.checkForUpdates())
  ipcMain.handle('updater:download', () => autoUpdater.downloadUpdate())
  ipcMain.handle('updater:install', () => autoUpdater.quitAndInstall())
}

// ─────────────────────────────────────────────
// Ciclo de vida da aplicação
// ─────────────────────────────────────────────
ipcMain.handle('hotkeys:reload', () => {
  if (mainWindow && browserView) hotkeys.register(mainWindow, browserView)
})

app.whenReady().then(() => {
  seedSessionCacheFromRepo()
  createWindow()
  if (!isDev) setupUpdater()
})

app.on('window-all-closed', () => {
  globalShortcut.unregisterAll()
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
