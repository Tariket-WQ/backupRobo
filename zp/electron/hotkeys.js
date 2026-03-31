/**
 * hotkeys.js — Hotkeys globais
 *
 * Equivalente ao QHotkey + RegisterHotKey do PSClient.
 * Atalhos globais funcionam mesmo quando a janela não está em foco.
 *
 * No PSClient original existem hotkeys para:
 *   - Iniciar/parar bot
 *   - Ativar itens da barra
 *   - Toggle de painéis
 */

const { globalShortcut, ipcMain } = require('electron')
const store = require('./store')

// Referências mantidas no módulo para uso nos handlers IPC
let _mainWindow  = null
let _browserView = null

/**
 * Registra todos os hotkeys globais.
 * Os handlers IPC são registrados uma única vez (fora desta função).
 * @param {Electron.BrowserWindow} mainWindow
 * @param {Electron.BrowserView} browserView
 */
function register(mainWindow, browserView) {
  _mainWindow  = mainWindow
  _browserView = browserView

  globalShortcut.unregisterAll()

  const hotkeyCfg = store.get('hotkeys', {})

  const defaults = {
    reload:    'F5',
    devtools:  'F12',
    hidePanel: 'F2',
  }

  const cfg = { ...defaults, ...hotkeyCfg }

  // F5 — Recarrega a página do browser embutido
  safeRegister(cfg.reload, () => {
    _browserView?.webContents.reload()
    notify('hotkey:triggered', { action: 'reload' })
  })

  // F12 — Abre DevTools do browser embutido
  safeRegister(cfg.devtools, () => {
    _browserView?.webContents.openDevTools()
    notify('hotkey:triggered', { action: 'devtools' })
  })

  // F2 — Oculta/mostra o painel de controle React
  safeRegister(cfg.hidePanel, () => {
    notify('hotkey:triggered', { action: 'hidePanel' })
  })
}

// Handlers IPC registrados uma única vez ao carregar o módulo
ipcMain.handle('hotkeys:register', (_, accelerator, action) => {
  return safeRegister(accelerator, () => {
    notify('hotkey:triggered', { action, accelerator })
  })
})

ipcMain.handle('hotkeys:unregister', (_, accelerator) => {
  globalShortcut.unregister(accelerator)
})

ipcMain.handle('hotkeys:list', () => store.get('hotkeys', {}))

function safeRegister(accelerator, callback) {
  try {
    if (globalShortcut.isRegistered(accelerator)) {
      globalShortcut.unregister(accelerator)
    }
    return globalShortcut.register(accelerator, callback)
  } catch (e) {
    console.warn(`[hotkeys] Não foi possível registrar "${accelerator}":`, e.message)
    return false
  }
}

function notify(channel, data) {
  try {
    if (!_mainWindow || _mainWindow.isDestroyed()) return
    const wc = _mainWindow.webContents
    if (!wc || wc.isDestroyed()) return
    wc.send(channel, data)
  } catch (_) {}
}

module.exports = { register }
