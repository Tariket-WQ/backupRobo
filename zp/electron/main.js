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
app.commandLine.appendSwitch('allow-outdated-plugins')

let mainWindow  = null   // janela principal
let browserView = null   // browser embutido (≈ QWebEngineView)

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
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  // Persiste tamanho/posição da janela ao fechar (≈ window.ini)
  mainWindow.on('close', () => {
    if (!mainWindow.isMaximized()) {
      store.set('window.bounds', mainWindow.getBounds())
    }
    store.set('window.maximized', mainWindow.isMaximized())
  })

  // .once evita vários resize/move + createBrowserView se ready-to-show disparar de novo (ex.: maximize)
  mainWindow.once('ready-to-show', () => {
    if (store.get('window.maximized', false)) mainWindow.maximize()
    // Mostra só quando tudo está pronto — evita flash branco inicial
    mainWindow.show()
    createBrowserView()
    hotkeys.register(mainWindow, browserView)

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
function createBrowserView() {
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

  // Captura console.log do browser — inclui dump HTML para análise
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
    notifyRenderer('browser:console', { level, message })
  })

  // Carrega a URL do jogo (persiste via settings, padrão = piratestorm.com)
  browserView.webContents.loadURL(store.get('settings.url', TARGET_URL))
  syncAutoAttackTimer()
}

// Altura extra quando um painel está aberto (overlay sobre o BrowserView)
let panelExtraHeight = 0

function resizeBrowserView() {
  if (!browserView || !mainWindow) return
  const { width, height } = mainWindow.getContentBounds()
  const topH    = 44 + panelExtraHeight
  const bottomH = 22
  browserView.setBounds({
    x: 0,
    y: topH,
    width,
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
ipcMain.handle('browser:navigate', (_, url) => {
  if (!browserView) return
  browserView.webContents.loadURL(url)
})

// Recarregar a página
ipcMain.handle('browser:reload', () => {
  browserView?.webContents.reload()
})

// Voltar / Avançar
ipcMain.handle('browser:back', () => {
  if (browserView?.webContents.canGoBack()) browserView.webContents.goBack()
})
ipcMain.handle('browser:forward', () => {
  if (browserView?.webContents.canGoForward()) browserView.webContents.goForward()
})

// Executar JavaScript na página (≈ QWebEnginePage::runJavaScript)
ipcMain.handle('browser:exec-js', async (_, code) => {
  if (!browserView) return null
  try {
    return await browserView.webContents.executeJavaScript(code)
  } catch (e) {
    return { error: e.message }
  }
})

// Abrir DevTools do browser embutido
ipcMain.handle('browser:devtools', () => {
  browserView?.webContents.openDevTools()
})

// Redimensiona o BrowserView quando um painel abre/fecha na UI React
ipcMain.handle('panel:resize', (_, height) => {
  panelExtraHeight = height || 0
  resizeBrowserView()
})

// Ler/gravar configurações (≈ QSettings)
ipcMain.handle('store:get', (_, key, defaultVal) => store.get(key, defaultVal))
ipcMain.handle('store:set', (_, key, value) => { store.set(key, value) })
ipcMain.handle('store:getAll', () => store.store)

// Abrir link externo no navegador padrão
ipcMain.handle('shell:open', (_, url) => shell.openExternal(url))

// Informações da aplicação
ipcMain.handle('app:version', () => app.getVersion())
ipcMain.handle('app:path', () => app.getAppPath())

// Abrir dialog de arquivo
ipcMain.handle('dialog:open', async (_, options) => {
  return dialog.showOpenDialog(mainWindow, options)
})

// ─────────────────────────────────────────────
// IPC — dados vindos da página Flash (inject.js → inject-preload.js → aqui)
// Equivalente ao javaScriptAlert handler do Qt PSClient
// ─────────────────────────────────────────────
ipcMain.on('page:data', (_, payload) => {
  const { key, data } = payload || {}
  if (!key) return

  radar.logEvent(key, data)

  if (key === 'radar21') {
    const entities = radar.parseRadar(data)
    notifyRenderer('radar:update', { entities, raw: data })
  } else {
    notifyRenderer('game:event', { key, data, ts: Date.now() })
  }
})

ipcMain.handle('page:invoke', async (_, payload) => {
  const { key, data } = payload || {}
  return { key, received: true }
})

ipcMain.handle('radar:state', () => radar.getState())
ipcMain.handle('radar:clear', () => { radar.clearLog(); return true })

// ─────────────────────────────────────────────
// IPC — TCP Game Proxy
// ─────────────────────────────────────────────
ipcMain.handle('proxy:start', (_, opts) => {
  return gameProxy.start({
    ...opts,
    onPacket: (dir, data, entry) => {
      radar.logEvent('proxy:' + dir, entry.ascii)

      // Notifica o renderer com eventos parseados do protocolo
      if (entry.parsed && entry.parsed.length > 0) {
        for (const evt of entry.parsed) {
          notifyRenderer('radar:update', { proxy: true, dir, event: evt })
        }
      }
      notifyRenderer('game:event', { key: 'proxy:' + dir, data: entry.ascii, len: data.length, ts: Date.now() })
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
  if (!browserView) return { error: 'No browser view' }
  const argsStr = (args || []).map(a => typeof a === 'string' ? `'${a}'` : a).join(',')
  const code = `document.getElementById('piratesClient').${method}(${argsStr})`
  try {
    return await browserView.webContents.executeJavaScript(code)
  } catch (e) {
    return { error: e.message }
  }
})

// ─────────────────────────────────────────────
// Auto-ataque: players no range, exceto nicks aliados (lista)
// ─────────────────────────────────────────────
let autoAttackTimer = null

function parseAllyNickSet(str) {
  const set = new Set()
  if (!str) return set
  String(str).split(/[\n,;]+/).forEach((line) => {
    const t = line.trim().toLowerCase()
    if (t) set.add(t)
  })
  return set
}

function isAllyDisplayName(displayName, allySet) {
  if (allySet.size === 0) return false
  const raw = (displayName || '').trim().toLowerCase()
  if (!raw) return false
  if (allySet.has(raw)) return true
  const tokens = raw.replace(/\[[^\]]*\]/g, ' ').split(/\s+/).filter(Boolean)
  for (const t of tokens) {
    if (allySet.has(t)) return true
  }
  return false
}

async function runAutoAttackTick() {
  const cfg = store.get('autoAttack', {})
  if (!cfg.enabled || !browserView) return
  try {
    if (browserView.webContents.isDestroyed()) return
  } catch (_) {
    return
  }

  const myId = gameProxy.getPlayerEntityId()
  if (myId == null || myId === 0) return

  const pos = gameProxy.getPlayerPos()
  if (!pos || (pos.x === 0 && pos.y === 0)) return

  const { active } = gameProxy.getEntities() || { active: [] }
  const rangePx = typeof cfg.rangePx === 'number' && cfg.rangePx > 0 ? cfg.rangePx : 1600
  const allySet = parseAllyNickSet(cfg.allyNicks)
  const useTcp = cfg.useTcpAttack !== false

  let best = null
  let bestD = Infinity
  for (const ent of active) {
    if (!ent || ent.entityType !== 'player') continue
    if (ent.idNum === myId) continue
    if (ent.x === 0 && ent.y === 0) continue
    if (isAllyDisplayName(ent.name, allySet)) continue
    const d = Math.hypot(ent.x - pos.x, ent.y - pos.y)
    if (d > rangePx) continue
    if (d < bestD) {
      bestD = d
      best = ent
    }
  }
  if (!best) return

  const idNum = best.idNum >>> 0

  if (useTcp && gameProxy.protocol.hasAttackTemplate()) {
    const frame = gameProxy.protocol.buildAttackFrame(idNum)
    if (frame && gameProxy.injectToServer(frame)) {
      gameProxy.protocol.commitInjectedSeq()
      return
    }
  }

  const code =
    '(function(){' +
    'var idNum=' + idNum + ';' +
    'var el=document.getElementById("piratesClient");' +
    'if(!el){var ox=document.getElementsByTagName("object");if(ox&&ox.length)el=ox[0];}' +
    'if(!el){var ex=document.getElementsByTagName("embed");if(ex&&ex.length)el=ex[0];}' +
    'if(!el)return {err:"no_el"};' +
    'var out=[];' +
    'function T(nm,a){try{var r=el[nm].apply(el,a);out.push(nm+":"+String(r));return true;}catch(e){out.push(nm+":EX:"+e.message);return false;}}' +
    'if(typeof el.attackEntity211==="function"){T("attackEntity211",[idNum]);T("attackEntity211",["0x"+idNum.toString(16)]);T("attackEntity211",[String(idNum)]);}' +
    'if(typeof el.attackEntity21==="function"){T("attackEntity21",[idNum]);}' +
    'if(typeof el.attack211==="function"){T("attack211",[idNum]);}' +
    'if(typeof el.attackEntity==="function"){T("attackEntity",[idNum]);}' +
    'return {ok:true,out:out};' +
    '})()'

  try {
    await browserView.webContents.executeJavaScript(code)
  } catch (_) {}
}

function syncAutoAttackTimer() {
  if (autoAttackTimer) {
    clearInterval(autoAttackTimer)
    autoAttackTimer = null
  }
  const cfg = store.get('autoAttack', {})
  if (cfg.enabled) {
    autoAttackTimer = setInterval(runAutoAttackTick, 550)
  }
}

ipcMain.handle('autoAttack:get', () =>
  store.get('autoAttack', {
    enabled: false, allyNicks: '', rangePx: 1600, useTcpAttack: true,
    attackTemplateHex: '', attackTargetOffset: -1,
  })
)

ipcMain.handle('autoAttack:set', (_, partial) => {
  const cur = store.get('autoAttack', {})
  const next = { ...cur, ...partial }
  store.set('autoAttack', next)
  if (next.attackTemplateHex && typeof next.attackTargetOffset === 'number' && next.attackTargetOffset >= 0) {
    gameProxy.protocol.loadAttackTemplate(next.attackTemplateHex, next.attackTargetOffset)
  }
  syncAutoAttackTimer()
  return next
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
