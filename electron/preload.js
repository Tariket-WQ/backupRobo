/**
 * preload.js — Bridge entre o processo Electron (main) e o React (renderer)
 *
 * Equivalente ao sistema de sinais/slots do Qt, mas usando contextBridge.
 * O React só consegue chamar funções que forem explicitamente expostas aqui.
 * Isso garante segurança — o renderer não tem acesso direto ao Node.js.
 *
 * Fluxo:
 *   React component → window.launcher.xxx() → ipcRenderer.invoke/send → ipcMain handler
 */

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('launcher', {

  // ── Browser embutido ──────────────────────────────────────────────────────

  /** Navega para uma URL no BrowserView */
  navigate: (url) => ipcRenderer.invoke('browser:navigate', url),

  /** Recarrega a página */
  reload: () => ipcRenderer.invoke('browser:reload'),
  clearCacheAndReload: () => ipcRenderer.invoke('browser:clear-cache-reload'),

  /** Volta uma página no histórico */
  back: () => ipcRenderer.invoke('browser:back'),

  /** Avança uma página no histórico */
  forward: () => ipcRenderer.invoke('browser:forward'),

  /**
   * Executa JavaScript dentro do BrowserView.
   * Equivalente a QWebEnginePage::runJavaScript().
   * @param {string} code — código JS a executar
   * @returns {Promise<any>} resultado da expressão
   */
  execJS: (code) => ipcRenderer.invoke('browser:exec-js', code),

  /** Abre o DevTools do browser embutido */
  openDevTools: () => ipcRenderer.invoke('browser:devtools'),

  // ── Configurações (≈ QSettings / .ini) ───────────────────────────────────

  /** Lê um valor do store persistente */
  storeGet: (key, defaultVal) => ipcRenderer.invoke('store:get', key, defaultVal),

  /** Grava um valor no store persistente */
  storeSet: (key, value) => ipcRenderer.invoke('store:set', key, value),

  /** Retorna todas as configurações */
  storeGetAll: () => ipcRenderer.invoke('store:getAll'),

  /** Lista de contas (launcher-accounts.ini encriptado com Node crypto) */
  accountsRead: () => ipcRenderer.invoke('accounts:read'),

  /** Grava lista de contas no cofre encriptado */
  accountsWrite: (accounts) => ipcRenderer.invoke('accounts:write', accounts),

  // ── Sistema ───────────────────────────────────────────────────────────────

  /** Abre uma URL no navegador padrão do sistema */
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),

  /** Retorna a versão da aplicação */
  getVersion: () => ipcRenderer.invoke('app:version'),

  /** Abre dialog de seleção de arquivo */
  openDialog: (options) => ipcRenderer.invoke('dialog:open', options),

  // ── Updater (≈ Updater.exe) ───────────────────────────────────────────────

  checkUpdate: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),

  /** Reaplica hotkeys globais a partir do store (após salvar em Configurações) */
  reloadHotkeys: () => ipcRenderer.invoke('hotkeys:reload'),

  /** Notifica o main process para redimensionar o BrowserView quando o layout muda */
  panelResize: (payload) => ipcRenderer.invoke('panel:resize', payload),

  // ── Radar / Game ──────────────────────────────────────────────────────────

  /** Retorna estado atual do radar (entidades + log de eventos) */
  getRadarState: () => ipcRenderer.invoke('radar:state'),

  /** Limpa o log de eventos do radar */
  clearRadarLog: () => ipcRenderer.invoke('radar:clear'),

  /** Executa um comando no Flash (ex: moveTo21, attackEntity211) */
  gameCommand: (method, args) => ipcRenderer.invoke('game:command', { method, args }),

  // ── TCP Game Proxy ────────────────────────────────────────────────────
  proxyStart: (opts) => ipcRenderer.invoke('proxy:start', opts),
  proxyStop: () => ipcRenderer.invoke('proxy:stop'),
  proxyLog: () => ipcRenderer.invoke('proxy:log'),
  proxyInfo: () => ipcRenderer.invoke('proxy:info'),
  proxyEntities: () => ipcRenderer.invoke('proxy:entities'),
  proxyPlayerPos: () => ipcRenderer.invoke('proxy:playerPos'),
  proxyCombat: () => ipcRenderer.invoke('proxy:combat'),
  proxyMapInfo: () => ipcRenderer.invoke('proxy:mapInfo'),
  worldIngestEvent: (event) => ipcRenderer.invoke('world:ingest-event', event),
  worldGetCurrentMapId: () => ipcRenderer.invoke('world:get-current-map-id'),
  worldGetState: () => ipcRenderer.invoke('world:get-state'),
  worldPlanRoute: (input) => ipcRenderer.invoke('world:plan-route', input),
  worldReset: () => ipcRenderer.invoke('world:reset'),
  navigationStart: (input) => ipcRenderer.invoke('navigation:start', input),
  navigationStop: () => ipcRenderer.invoke('navigation:stop'),
  navigationState: () => ipcRenderer.invoke('navigation:state'),
  swfGetState: () => ipcRenderer.invoke('swf:get-state'),
  swfGetLogs: (type) => ipcRenderer.invoke('swf:get-logs', type),
  swfClearLogs: (type) => ipcRenderer.invoke('swf:clear-logs', type),
  swfGetTypes: () => ipcRenderer.invoke('swf:get-types'),

  /** Auto-ataque PvP (main: entidades + Flash attackEntity211) */
  autoAttackGet: () => ipcRenderer.invoke('autoAttack:get'),
  autoAttackSet: (partial) => ipcRenderer.invoke('autoAttack:set', partial),
  autoAttackArmLearn: (targetId) => ipcRenderer.invoke('autoAttack:armLearn', { targetId }),
  proxyClientCmds: () => ipcRenderer.invoke('proxy:clientCmds'),

  // ── Eventos recebidos do main process ─────────────────────────────────────

  on: (channel, callback) => {
    const allowedChannels = [
      'browser:loaded',
      'browser:navigate',
      'browser:title',
      'browser:console',
      'hotkey:triggered',
      'updater:available',
      'updater:progress',
      'updater:downloaded',
      'updater:error',
      'interceptor:request',
      'radar:update',
      'game:event',
      'navigation:state',
      'swf:event',
    ]
    if (!allowedChannels.includes(channel)) return () => {}

    const handler = (_, data) => callback(data)
    ipcRenderer.on(channel, handler)

    // Retorna função de cleanup (usar em useEffect do React)
    return () => ipcRenderer.removeListener(channel, handler)
  },
})
