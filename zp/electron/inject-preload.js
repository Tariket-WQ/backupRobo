/**
 * inject-preload.js — Preload do BrowserView (contextIsolation: false)
 *
 * Roda ANTES de qualquer script da página. Com contextIsolation desligado,
 * modificações ao window são visíveis para a página e para o Flash.
 */

const { ipcRenderer } = require('electron')

// ── Bridge para o main process ───────────────────────────────────────────
window.__launcher = {
  send: function (key, data) {
    ipcRenderer.send('page:data', { key: key, data: data, timestamp: Date.now() })
  },
  invoke: function (key, data) {
    return ipcRenderer.invoke('page:invoke', { key: key, data: data })
  },
}

window.__launcherFlashObjectId = null

// ── Override de alert() — roda ANTES de qualquer script da página ────────
;(function () {
  var _origAlert = window.alert
  window.__alertLog = []
  window.__earlyAlertActive = true

  window.alert = function (msg) {
    var str = String(msg)
    window.__alertLog.push({ msg: str.substring(0, 500), ts: Date.now() })

    if (typeof msg === 'string' && msg.indexOf('=') !== -1) {
      var eqIdx = msg.indexOf('=')
      window.__launcher.send(msg.substring(0, eqIdx), msg.substring(eqIdx + 1))
      return
    }
    if (msg === 'disconnected') {
      window.__launcher.send('disconnected', '')
      return
    }
    window.__launcher.send('alert', str)
  }

  // ── Tenta ativar a bridge Flash-to-Client ──────────────────────────────

  // Função que o Flash pode chamar para saber se está num client
  window.IQ_ClientLoaded = function () {
    window.__launcher.send('flash:call', 'IQ_ClientLoaded()')
    return true
  }

  // openExternalLink — chamada pelo Flash para abrir URLs externas (indica client mode)
  window.openExternalLink = function (url) {
    window.__launcher.send('flash:call', 'openExternalLink(' + url + ')')
    if (url && typeof require !== 'undefined') {
      try { require('electron').shell.openExternal(url) } catch (e) {}
    }
  }

  // ── Override de loadClient para adicionar flashvar client=1 ────────────
  // Espera o DOM carregar para wrappear as funções da página
  document.addEventListener('DOMContentLoaded', function () {
    // Wrap showClient
    if (typeof window.showClient === 'function') {
      var origShowClient = window.showClient
      window.showClient = function () {
        window.__launcher.send('flash:call', 'showClient()')
        return origShowClient.apply(this, arguments)
      }
    }

    // Wrap debugProxy
    if (typeof window.debugProxy === 'function') {
      var origDebugProxy = window.debugProxy
      window.debugProxy = function (msg) {
        window.__launcher.send('flash:call', 'debugProxy(' + msg + ')')
        return origDebugProxy.apply(this, arguments)
      }
    }

    // Wrap getNetworkInfos
    if (typeof window.getNetworkInfos === 'function') {
      var origGetNetworkInfos = window.getNetworkInfos
      window.getNetworkInfos = function () {
        window.__launcher.send('flash:call', 'getNetworkInfos()')
        return origGetNetworkInfos.apply(this, arguments)
      }
    }

    // Wrap flashembed para redirecionar conexão via proxy TCP
    if (typeof window.flashembed === 'function') {
      var origFlashembed = window.flashembed
      window.flashembed = function (container, config, flashvars) {
        if (config && config.id) {
          window.__launcherFlashObjectId = String(config.id)
        } else if (typeof container === 'string' && container) {
          window.__launcherFlashObjectId = container
        }

        if (flashvars && flashvars.host && flashvars.port) {
          window.__gameHost = flashvars.host
          window.__gamePort = flashvars.port

          // Redireciona para o proxy local
          flashvars.host = '127.0.0.1'
          flashvars.port = '8825'

          window.__launcher.send('diag:proxy', 'Redirect: ' + window.__gameHost + ':' + window.__gamePort + ' → 127.0.0.1:8825')

          // Inicia o proxy via IPC (com policy server)
          ipcRenderer.invoke('proxy:start', {
            host: window.__gameHost,
            port: parseInt(window.__gamePort),
            uid: flashvars.uid ? parseInt(flashvars.uid) : undefined,
          })
        }

        window.__launcher.send('diag:flashembed', 'container=' + container +
          ' id=' + (config && config.id) +
          ' host=' + (flashvars && flashvars.host) +
          ' port=' + (flashvars && flashvars.port))

        var result = origFlashembed.apply(this, arguments)

        setTimeout(function () { monitorFlashObject() }, 2000)

        return result
      }
    }

    // Monitora o objeto Flash para ExternalInterface methods
    function monitorFlashObject() {
      var flashEl = null
      if (window.__launcherFlashObjectId) {
        flashEl = document.getElementById(window.__launcherFlashObjectId)
      }
      if (!flashEl) {
        flashEl = document.getElementById('piratesClient')
      }
      if (!flashEl) return

      var checkCount = 0
      var interval = setInterval(function () {
        checkCount++
        try {
          var flashMethods = []
          var knownMethods = [
            'OnHover21', 'OnClick21', 'onClickEvent', 'OnFocus', 'OnBlur',
            'OnMiniMap', 'OnUserSettings', 'OnLogout', 'onSoundEffect',
            'moveTo21', 'attackEntity21', 'activateOrder', 'readyArena',
            'readyBattlefield', 'getBids', 'keepBids', 'spamBid',
            'requestAuctionInfoList', 'enterBMap', 'confirmEnterBMap', 'leaveBMap',
            'acceptInvitationGroup', 'acceptArenaInvitation',
            'activateItem', 'repair21', 'respawn', 'usePotion', 'collectLoot',
            'attackEntity211', 'exitBMap',
            'showRadar', 'enableRadar', 'enableAlerts', 'enableClient',
            'setClientMode', 'initClient', 'startSending', 'enableBridge',
            'PercentLoaded', 'TotalFrames', 'Play', 'StopPlay', 'IsPlaying',
            'GotoFrame', 'TGotoFrame', 'SetVariable', 'GetVariable',
          ]

          for (var i = 0; i < knownMethods.length; i++) {
            if (typeof flashEl[knownMethods[i]] === 'function') {
              flashMethods.push(knownMethods[i])
            }
          }

          if (flashMethods.length > 0) {
            window.__launcher.send('diag:flash-methods', flashMethods.join(', ') + ' [' + checkCount * 2 + 's]')

            // Se encontrou métodos de controle Flash antigo, tenta ativar
            if (typeof flashEl.SetVariable === 'function') {
              try {
                flashEl.SetVariable('clientMode', 'true')
                window.__launcher.send('diag:flash-setvar', 'Tentou SetVariable clientMode=true')
              } catch (e) {}
            }

            // Se encontrou GetVariable, tenta ler dados
            if (typeof flashEl.GetVariable === 'function') {
              try {
                var val = flashEl.GetVariable('$version')
                window.__launcher.send('diag:flash-getvar', 'version=' + val)
              } catch (e) {}
            }

            clearInterval(interval)
          }

          if (checkCount >= 60) {
            window.__launcher.send('diag:flash-timeout', 'No flash methods found after 120s')
            clearInterval(interval)
          }
        } catch (e) {
          window.__launcher.send('diag:flash-error', e.message)
        }
      }, 2000)
    }
  })

  // ── Mini-radar overlay (mapa por cima do jogo) ──────────────────────
  try {
    var miniRadar = require('./mini-radar')
    miniRadar.init()
  } catch (e) {
    console.log('[launcher] mini-radar failed:', e.message)
  }

  try {
    var navigationOverlay = require('./game-navigation-overlay')
    navigationOverlay.init()
  } catch (e) {
    console.log('[launcher] navigation overlay failed:', e.message)
  }

  try {
    var invasionsOverlay = require('./game-invasions-overlay')
    invasionsOverlay.init()
  } catch (e) {
    console.log('[launcher] invasions overlay failed:', e.message)
  }

})()
