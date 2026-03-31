/**
 * injector.js — Injeção de JavaScript e CSS na página carregada
 *
 * Equivalente ao inject.js carregado via recurso Qt (:/scripts/res/inject.js)
 * e executado via QWebEnginePage::runJavaScript() após o loadFinished.
 *
 * No PSClient original, o inject.js:
 *   - Remove elementos indesejados da página
 *   - Modifica strings de UI (ex: título "IPSC - Best Pirate Storm Bot")
 *   - Cria a bridge alert("key=value") para comunicação com o C++
 *
 * Aqui fazemos o mesmo usando executeJavaScript() e insertCSS().
 */

const fs   = require('fs')
const path = require('path')
const store = require('./store')

/**
 * Injeta todos os scripts e estilos no webContents informado.
 * @param {Electron.WebContents} webContents — do BrowserView
 */
async function injectAll(webContents) {
  if (!store.get('settings.injectEnabled', true)) return

  try {
    // Injeta o CSS de customização visual
    await injectCSS(webContents)

    // Injeta o script principal (≈ inject.js do PSClient)
    await injectScript(webContents)

  } catch (err) {
    console.error('[injector] Erro ao injetar:', err.message)
  }
}

/**
 * Injeta CSS customizado na página.
 * Útil para ocultar elementos, mudar cores, etc.
 */
async function injectCSS(webContents) {
  const cssPath = path.join(__dirname, '../scripts/inject.css')
  if (fs.existsSync(cssPath)) {
    const css = fs.readFileSync(cssPath, 'utf-8')
    await webContents.insertCSS(css)
  }
}

/**
 * Injeta o script principal na página.
 * Lê o arquivo scripts/inject.js e executa no contexto da página.
 */
async function injectScript(webContents) {
  const scriptPath = path.join(__dirname, '../scripts/inject.js')
  if (fs.existsSync(scriptPath)) {
    const code = fs.readFileSync(scriptPath, 'utf-8')
    await webContents.executeJavaScript(code)
  }
}

/**
 * Executa um trecho de código JS arbitrário na página.
 * Equivalente direto de QWebEnginePage::runJavaScript(code).
 *
 * @param {Electron.WebContents} webContents
 * @param {string} code
 * @returns {Promise<any>}
 */
async function runJS(webContents, code) {
  return webContents.executeJavaScript(code)
}

module.exports = { injectAll, runJS }
