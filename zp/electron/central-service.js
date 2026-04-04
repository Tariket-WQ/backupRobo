const { session } = require('electron')
const { SWF_EVENT_TYPE_LIST } = require('./swf-event-types')


function createCentralService(deps) {
  const {
    app,
    fs,
    path,
    store,
    radar,
    worldNavigator,
    getMainWindow,
    getBrowserView,
    notifyRenderer,
    resizeBrowserView,
    getBrowserInsets,
    setBrowserInsets,
    shell,
    dialog,
    swfEventService,
    invasionService,
  } = deps

  function appendHcsLog(message) {
    const text = String(message || '')
    if (!text.startsWith('HCSFP64.dll')) return

    try {
      const logPath = path.join(app.getPath('userData'), 'hcsfp64-extract.log')
      fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${text}\n`, 'utf8')
    } catch (_) {}
  }

  function sendOverlayLog(payload) {
    const browserView = getBrowserView()
    if (!browserView) return

    try {
      browserView.webContents.send('radar:overlay-log', payload)
    } catch (_) {}
  }

  function handleBrowserConsole(level, message) {
    appendHcsLog(message)

    swfEventService.ingestConsoleMessage(message)

    notifyRenderer('browser:console', { level, message })
  }

  function handlePageData(payload) {
    const { key, data } = payload || {}
    if (!key) return

    const normalizedWorldEvent = worldNavigator.normalizeWorldEvent(data)
    if (normalizedWorldEvent?.type) {
      swfEventService.ingestEvent(
        normalizedWorldEvent,
        typeof data === 'string' ? data : JSON.stringify(data),
      )
      return
    }

    radar.logEvent(key, data)
    worldNavigator.ingestWorldEvent(data)

    notifyRenderer('game:event', { key, data, ts: Date.now() })
  }

  function handleProxyPacket(dir, data, entry) {
    radar.logEvent('proxy:' + dir, entry.ascii)

    if (entry.parsed && entry.parsed.length > 0) {
      for (const evt of entry.parsed) {
        notifyRenderer('radar:update', { proxy: true, dir, event: evt })
      }
    }

    notifyRenderer('game:event', {
      key: 'proxy:' + dir,
      data: entry.ascii,
      len: data.length,
      ts: Date.now(),
    })
  }

  async function handleUiInput(channel, payload) {
    const browserView = getBrowserView()
    const mainWindow = getMainWindow()

    switch (channel) {
      case 'browser:navigate':
        if (!browserView) return null
        return browserView.webContents.loadURL(payload)

      case 'browser:reload':
        browserView?.webContents.reload()
        return true

      case 'browser:clear-cache-reload': {
        const ses = session.fromPartition('persist:launcher')
        try {
          await ses.clearCache()
          console.log('[cache] Cleared HTTP cache for persist:launcher via launcher button')
        } catch (error) {
          console.warn('[cache] Failed to clear HTTP cache via launcher button:', error.message)
        }
        browserView?.webContents.reload()
        return true
      }

      case 'browser:back':
        if (browserView?.webContents.canGoBack()) browserView.webContents.goBack()
        return true

      case 'browser:forward':
        if (browserView?.webContents.canGoForward()) browserView.webContents.goForward()
        return true

      case 'browser:exec-js':
        if (!browserView) return null
        try {
          return await browserView.webContents.executeJavaScript(payload)
        } catch (error) {
          return { error: error.message }
        }

      case 'browser:devtools':
        browserView?.webContents.openDevTools()
        return true

      case 'panel:resize': {
        const currentInsets = getBrowserInsets()
        if (payload && typeof payload === 'object') {
          setBrowserInsets({
            top: typeof payload.top === 'number' ? payload.top : currentInsets.top,
            right: typeof payload.right === 'number' ? payload.right : currentInsets.right,
            bottom: typeof payload.bottom === 'number' ? payload.bottom : currentInsets.bottom,
            left: typeof payload.left === 'number' ? payload.left : currentInsets.left,
          })
        } else {
          setBrowserInsets({ ...currentInsets, top: 44 + (payload || 0) })
        }
        resizeBrowserView()
        return true
      }

      case 'store:get':
        return store.get(payload?.key, payload?.defaultVal)

      case 'store:set':
        store.set(payload?.key, payload?.value)
        return true

      case 'store:getAll':
        return store.store

      case 'shell:open':
        return shell.openExternal(payload)

      case 'app:version':
        return app.getVersion()

      case 'app:path':
        return app.getAppPath()

      case 'dialog:open':
        return dialog.showOpenDialog(mainWindow, payload)

      case 'swf:get-state':
        return swfEventService.getState()

      case 'swf:get-logs':
        return swfEventService.getLogs(payload?.type)

      case 'swf:clear-logs':
        return swfEventService.clearLogs(payload?.type)

      case 'swf:get-types':
        return SWF_EVENT_TYPE_LIST

      case 'invasions:get-state':
        return invasionService.getState()

      case 'invasions:refresh':
        return invasionService.refresh()

      default:
        return undefined
    }
  }

  return {
    handleBrowserConsole,
    handlePageData,
    handleProxyPacket,
    handleUiInput,
  }
}

module.exports = createCentralService
