/**
 * store.js — Persistência de configurações
 *
 * Equivalente ao QSettings do Qt (window.ini + settings.ini + bot_settings.ini).
 * Usa electron-store que salva em JSON no diretório de dados do usuário.
 *
 * Localização em produção:
 *   Windows: %APPDATA%/electron-launcher/config.json
 *   Linux:   ~/.config/electron-launcher/config.json
 *   macOS:   ~/Library/Application Support/electron-launcher/config.json
 */

const Store = require('electron-store')

const store = new Store({
  name: 'config',

  // Schema de validação e valores padrão
  schema: {
    // Estado da janela principal (≈ window.ini)
    window: {
      type: 'object',
      properties: {
        bounds: {
          type: 'object',
          properties: {
            width:  { type: 'number', default: 1280 },
            height: { type: 'number', default: 800 },
            x:      { type: 'number' },
            y:      { type: 'number' },
          },
          default: { width: 1280, height: 800 },
        },
        maximized: { type: 'boolean', default: false },
      },
      default: {},
    },

    // Configurações gerais do launcher (≈ settings.ini)
    settings: {
      type: 'object',
      properties: {
        url:           { type: 'string', default: 'https://www.piratestorm.com' },
        userAgent:     { type: 'string', default: 'BigpointClient/0.1.3-1' },
        injectEnabled: { type: 'boolean', default: true },
        interceptEnabled: { type: 'boolean', default: true },
        replaceMainSwf: { type: 'boolean', default: true },
        mainSwfPath:   { type: 'string', default: 'swf/main.swf' },
        theme:         { type: 'string', default: 'dark' },
      },
      default: {},
    },

    // Hotkeys globais (≈ QHotkey configuration)
    hotkeys: {
      type: 'object',
      properties: {
        reload:    { type: 'string', default: 'F5' },
        devtools:  { type: 'string', default: 'F12' },
        hidePanel: { type: 'string', default: 'F2' },
      },
      default: {},
    },

    // Auto-ataque PvP (lista de aliados = não atacar)
    autoAttack: {
      type: 'object',
      properties: {
        enabled:   { type: 'boolean', default: false },
        mode: { type: 'string', default: 'full_pve' },
        allyNicks: { type: 'string', default: '' },
        rangePx:   { type: 'number', default: 1600 },
        useTcpAttack: { type: 'boolean', default: true },
        monsterTypeIds: {
          type: 'array',
          items: { type: 'number' },
          default: [],
        },
        attackTemplateHex: { type: 'string', default: '' },
        attackTargetOffset: { type: 'number', default: -1 },
      },
      default: {},
    },
  },
})

module.exports = store
