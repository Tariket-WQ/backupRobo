export const TABS = [
  { id: 'game', label: 'gamepage' },
  { id: 'bot', label: 'Bot panel' },
  { id: 'radar', label: 'Radar' },
  { id: 'scheduler', label: 'Task scheduler' },
  { id: 'filters', label: 'Bot filters' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'extras', label: 'Extras' },
]

export const ACTION_GROUPS = [
  {
    title: 'Arena',
    actions: [
      { id: 'readyAr1', label: 'Ready Arena 1', method: 'readyArena', args: [1] },
      { id: 'readyAr2', label: 'Ready Arena 2', method: 'readyArena', args: [2] },
      { id: 'readyAr3', label: 'Ready Arena 3', method: 'readyArena', args: [3] },
      { id: 'readyAr1Auto', label: 'Ready Arena 1 + Auto 120s', repeatMs: 120000, method: 'readyArena', args: [1] },
      { id: 'readyAr2Auto', label: 'Ready Arena 2 + Auto 120s', repeatMs: 120000, method: 'readyArena', args: [2] },
      { id: 'readyAr3Auto', label: 'Ready Arena 3 + Auto 120s', repeatMs: 120000, method: 'readyArena', args: [3] },
      { id: 'autoEnterArena', label: 'Auto Enter Arena', repeatMs: 5000, method: 'acceptArenaInvitation', args: [] },
    ],
  },
  {
    title: 'Battlefield',
    actions: [
      { id: 'readyBattlefield', label: 'Ready Battlefield', method: 'readyBattlefield', args: [] },
      { id: 'readyBattlefieldLoop', label: 'Ready Battlefield + Auto 900s', method: 'readyBattlefield', args: [], repeatMs: 900000 },
      { id: 'getBids', label: 'Get Bids', method: 'getBids', args: [] },
    ],
  },
  {
    title: 'Ship',
    actions: [
      { id: 'repair', label: 'Repair', method: 'repair21', args: [] },
      { id: 'respawn', label: 'Respawn', method: 'respawn', args: [] },
      { id: 'potion', label: 'Use Potion', method: 'usePotion', args: [] },
      { id: 'loot', label: 'Collect Loot', method: 'collectLoot', args: [] },
    ],
  },
]

export const SIDEBAR_ACTIONS = [
  { id: 'login', label: 'Log in' },
  { id: 'homepage', label: 'Homepage' },
  { id: 'reload', label: 'Reload' },
  { id: 'clear_cache_reload', label: 'Clear Cache + F5' },
  { id: 'auto_navigation', label: 'Navigation' },
  { id: 'toggle_radar_entities', label: 'Radar List' },
  { id: 'toggle_radar_logs', label: 'Logs List' },
]
