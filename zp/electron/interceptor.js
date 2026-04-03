/**
 * interceptor.js - HTTP/S request interception
 */

const store = require('./store')

const sessionsConfigured = new WeakSet()
const TARGET_MAIN_SWF_HOST = 'pirates-825.bpsecure.com'
const TARGET_MAIN_SWF_PATH = '/client/main.swf'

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
  } catch (_) {}
}

function isTargetMainSwf(detailsUrl) {
  try {
    const parsed = new URL(String(detailsUrl || ''))
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === TARGET_MAIN_SWF_HOST &&
      parsed.pathname === TARGET_MAIN_SWF_PATH
    )
  } catch (_) {
    return false
  }
}

function setup(ses, getMainWindow) {
  if (sessionsConfigured.has(ses)) return
  sessionsConfigured.add(ses)

  ses.webRequest.onBeforeRequest((details, callback) => {
    const url = String(details.url || '')
    if (isTargetMainSwf(url)) {
      const message = '[interceptor] main.swf request detected -> ' + url
      console.log(message)
      safeSendToRenderer(getMainWindow, 'browser:console', {
        level: 1,
        message,
      })
    }
    callback({})
  })

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders }
    const customUA = store.get('settings.userAgent', '')
    if (customUA) headers['User-Agent'] = customUA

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

  ses.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders }
    delete headers['x-frame-options']
    delete headers['X-Frame-Options']
    delete headers['content-security-policy']
    delete headers['Content-Security-Policy']
    headers['X-Frame-Options'] = ['ALLOWALL']
    callback({ responseHeaders: headers })
  })

  const blockedPatterns = store.get('settings.blockedUrls', [])
  if (blockedPatterns.length > 0) {
    ses.webRequest.onBeforeRequest({ urls: blockedPatterns }, (_, callback) => {
      callback({ cancel: true })
    })
  }
}

module.exports = { setup }
