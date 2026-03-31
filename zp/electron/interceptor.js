/**
 * interceptor.js — Interceptação de requisições HTTP/S
 *
 * Equivalente ao MainInterceptor + MainReplacer do PSClient (C++ Qt).
 * Usa session.webRequest do Electron para observar/modificar todas as
 * requisições feitas pelo BrowserView.
 *
 * O que é possível fazer aqui:
 *   - Adicionar/remover headers (ex: injetar cookies, custom User-Agent)
 *   - Bloquear URLs específicas
 *   - Redirecionar requests
 *   - Logar todas as requisições para o painel React
 *   - Substituir respostas (response replacement)
 */

const store = require('./store')

/** Evita empilhar onBeforeSendHeaders / onHeadersReceived na mesma session */
const sessionsConfigured = new WeakSet()

function resolveWindow(getMainWindow) {
  const win = typeof getMainWindow === 'function' ? getMainWindow() : getMainWindow
  if (!win || win.isDestroyed()) return null
  const wc = win.webContents
  if (!wc || wc.isDestroyed()) return null
  return win
}

function safeSendToRenderer(getMainWindow, channel, payload) {
  try {
    const win = resolveWindow(getMainWindow)
    if (win) win.webContents.send(channel, payload)
  } catch (_) {
    // Janela ou webContents já destruídos (fechou o app / race com webRequest)
  }
}

/**
 * Configura todos os interceptadores na session informada (uma vez por session).
 * @param {Electron.Session} ses
 * @param {() => import('electron').BrowserWindow | null} getMainWindow — getter evita closure com janela destruída
 */
function setup(ses, getMainWindow) {
  if (sessionsConfigured.has(ses)) return
  sessionsConfigured.add(ses)

  // ── 1. Observar e modificar headers de ENVIO (≈ setHttpHeader) ─────────────
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders }

    // Substitui o User-Agent se configurado (≈ BigpointClient/0.1.3-1)
    const customUA = store.get('settings.userAgent', '')
    if (customUA) headers['User-Agent'] = customUA

    // Notifica o painel React sobre a requisição
    if (store.get('settings.interceptEnabled', true)) {
      safeSendToRenderer(getMainWindow, 'interceptor:request', {
        url: details.url,
        method: details.method,
        resourceType: details.resourceType,
        timestamp: Date.now(),
      })
    }

    callback({ requestHeaders: headers })
  })

  // ── 2. Modificar headers de RESPOSTA ──────────────────────────────────────
  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders }

    // Remove restrições de embedding
    delete headers['x-frame-options']
    delete headers['X-Frame-Options']

    // Relaxa CSP para permitir scripts injetados
    delete headers['content-security-policy']
    delete headers['Content-Security-Policy']

    // Compatível com main.js: permite embedding onde o servidor manda X-Frame-Options restritivo
    headers['X-Frame-Options'] = ['ALLOWALL']

    callback({ responseHeaders: headers })
  })

  // ── 3. Bloquear URLs indesejadas (ex: trackers, ads) ─────────────────────
  const blockedPatterns = store.get('settings.blockedUrls', [])

  if (blockedPatterns.length > 0) {
    ses.webRequest.onBeforeRequest({ urls: blockedPatterns }, (_, callback) => {
      callback({ cancel: true })
    })
  }
}

module.exports = { setup }
