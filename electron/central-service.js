const crypto = require('crypto')
const { session } = require('electron')
const { SWF_EVENT_TYPE_LIST } = require('./swf-event-types')

const ACCOUNTS_VAULT_INI = 'launcher-accounts.ini'
const ACCOUNTS_VAULT_SALT = 'launcher-accounts.salt'
/** Pepper fixo na app + salt em disco + userData → chave (não substitui DPAPI; compatível com Electron 11 / Flash). */
const ACCOUNTS_KDF_PEPPER =
  'ANZ-AnonymouZ.accounts.v2.scrypt|8f3c2a19e7b4d6019a2e8c7f3b5d104e8a9c7f2e6b4d8a1c3e5f709b2d4a6c8e0'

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
  } = deps

  function parseVaultIni(iniText) {
    var format = 2
    var data = null
    if (!iniText || typeof iniText !== 'string') return { format: format, data: null }
    var lines = iniText.split(/\r?\n/)
    for (var i = 0; i < lines.length; i++) {
      var line = String(lines[i] || '').trim()
      if (line.indexOf('format=') === 0) {
        var fv = parseInt(line.slice(7).trim(), 10)
        if (!Number.isNaN(fv)) format = fv
      }
      if (line.indexOf('data=') === 0) {
        data = line.slice(5).trim() || null
      }
    }
    return { format: format, data: data }
  }

  function buildVaultIni(base64Payload) {
    return [
      '; Kraken Launcher — AES-256-GCM (Node crypto). Do not edit.',
      '[vault]',
      'format=2',
      'encoding=base64',
      'data=' + base64Payload,
      '',
    ].join('\n')
  }

  function getOrCreateVaultSalt() {
    var saltPath = path.join(app.getPath('userData'), ACCOUNTS_VAULT_SALT)
    if (fs.existsSync(saltPath)) {
      return fs.readFileSync(saltPath)
    }
    var salt = crypto.randomBytes(16)
    fs.writeFileSync(saltPath, salt)
    return salt
  }

  function deriveAccountsKey() {
    var salt = getOrCreateVaultSalt()
    var material = ACCOUNTS_KDF_PEPPER + '\0' + app.getPath('userData')
    return crypto.scryptSync(material, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
  }

  function encryptAccountsPlaintext(plainUtf8) {
    var key = deriveAccountsKey()
    var iv = crypto.randomBytes(12)
    var cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
    var enc = Buffer.concat([cipher.update(plainUtf8, 'utf8'), cipher.final()])
    var tag = cipher.getAuthTag()
    return Buffer.concat([iv, tag, enc]).toString('base64')
  }

  function decryptAccountsPayload(b64) {
    var raw = Buffer.from(b64, 'base64')
    if (raw.length < 12 + 16 + 1) throw new Error('vault payload too short')
    var iv = raw.subarray(0, 12)
    var tag = raw.subarray(12, 28)
    var data = raw.subarray(28)
    var key = deriveAccountsKey()
    var decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  }

  function writeEncryptedAccountsVault(list) {
    var vaultPath = path.join(app.getPath('userData'), ACCOUNTS_VAULT_INI)
    var plain = JSON.stringify(list)
    var b64 = encryptAccountsPlaintext(plain)
    fs.writeFileSync(vaultPath, buildVaultIni(b64), 'utf8')
  }

  /** @returns {undefined|any[]} undefined = no vault file; array = accounts (may be empty). */
  function readEncryptedAccountsVault() {
    var vaultPath = path.join(app.getPath('userData'), ACCOUNTS_VAULT_INI)
    if (!fs.existsSync(vaultPath)) return undefined
    try {
      var iniText = fs.readFileSync(vaultPath, 'utf8')
      var parsedIni = parseVaultIni(iniText)
      if (!parsedIni.data) return []
      if (parsedIni.format !== 2) {
        console.warn(
          '[accounts] Old vault format (safeStorage). Remove launcher-accounts.ini or re-save accounts.',
        )
        return []
      }
      var decrypted = decryptAccountsPayload(parsedIni.data)
      var parsed = JSON.parse(decrypted)
      return Array.isArray(parsed) ? parsed : []
    } catch (err) {
      console.warn('[accounts] vault read failed:', err && err.message)
      return []
    }
  }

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

      case 'accounts:read': {
        var fromVault = readEncryptedAccountsVault()
        return fromVault !== undefined ? fromVault : []
      }

      case 'accounts:write': {
        var list = Array.isArray(payload) ? payload : []
        writeEncryptedAccountsVault(list)
        return true
      }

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
