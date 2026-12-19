const state = {
    activeMessengers: [],
    folders: [],
    dividers: [],
    activeTabId: null,
    unreadCounts: {},
    sleepingTabs: new Set(), // messenger ids whose page is unloaded (tab manager)
    detachedTabs: new Set(), // messenger ids shown in their own window (renderer/detached-windows.js)
    rawUnreadCounts: {},
    loginStates: {}, // messengerId -> 'in' | 'out' (main-process poll, see startLoginStatePolling)
    lastSiteNotifyAt: {}, // messengerId -> ms of the last notification the site itself produced
    mutedMessengers: {},
    globalMuteAll: false,
    contextTargetId: null,
    contextTargetFolderId: null,
    contextTargetDividerId: null,
    editMode: null,
    selectedFolderIcon: 'folder',
    // Рабочие пространства — плагин (2026-09-14, второй пересмотр, см.
    // renderer/workspaces-ui.js). workspaces: [{id,name,color,icon}],
    // activeWorkspaceId: null значит «Все» (фильтр не применяется).
    workspaces: [],
    activeWorkspaceId: null,
    selectedWorkspaceIcon: 'folder',
    soundTargetId: null,
    activeFolderPanelId: null,
    dragSrcId: null,
    dragSrcType: null,
    modalPage: 0,
    modalFiltered: [],
    menuCollapsed: false,
    appZoomLevel: 0,
    tabZoomLevel: 1.0,
    wvContextParams: {},
    changeIconTargetId: null,
    changeIconNewSrc: null,
    tooltipTimeout: null,
    pinNewVal: '',
    pinConfirmVal: '',
    pinActive: null,
    disableVal: '',
    messengerNotifyState: {},
    webviewWatchBound: new Set(),
    siteNotificationState: {},
    unreadStabilizeTimers: {},
    vpnActive: false, // фактический статус подключения VPN (не путать с per-app предпочтением vpnAppModes)
    // ── Split-screen ──────────────────────────────────────────────────────────
    splitMode:    false,   // is split mode active?
    splitInboxPrimary: false,
    splitTabId:   null,    // ID of the secondary (right pane) messenger — only used when splitLayout === '2col'
    splitFocus:   'left',  // 'left' | 'right' — which pane receives tab switches (2col layout only)
    splitLeftPct: 50,      // divider position 20–80 % (2col layout only)
    // Сетка-раскладки (3 колонки / 2×2) — независимы от 2col-полей выше,
    // чтобы не трогать уже работающий 2col-код. Зона 0 всегда зеркалит
    // activeTabId, как и в 2col (та же конвенция "первая зона = основная вкладка").
    splitLayout:    '2col', // '2col' | '3col' | '3colsplit' | '2x2' | '2top1bottom' | '1top2bottom' | 'custom'
    splitZoneIds:   [],     // messenger id по зонам, только для '3col'/'2x2'/'2top1bottom'/'1top2bottom'
    splitZoneFocus: 0,      // индекс зоны, получающей переключение вкладок
    // Двигаемые границы для '2top1bottom'/'1top2bottom' (в %, независимо от
    // splitLeftPct выше — тот только для 2col). gridRowPct — высота ряда с
    // двумя панелями, gridSidePct — ширина первой панели внутри этого ряда.
    gridRowPct:  50,
    gridSidePct: 50,
    // Границы раскладки "3 колонки": правый край первой и второго столбца, в % ширины.
    gridColA:    33.34,
    gridColB:    66.67,
    // Своя раскладка ('custom'): дерево разрезов из renderer/split-tree.js; null, пока она не выбрана.
    splitTree:   null
}

module.exports = state
