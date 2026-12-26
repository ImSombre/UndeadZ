// Pont de compatibilité Electron -> Tauri 2.
// Recrée window.api.* (contrat identique à preload.js) par-dessus l'API globale Tauri,
// pour que renderer.js tourne SANS AUCUNE modification. Chargé avant renderer.js.
(function () {
  const T = window.__TAURI__;
  const invoke = T.core.invoke;
  const listen = T.event.listen;
  // ipcRenderer.on(cb(payload)) -> listen renvoie le payload directement
  const on = (name, cb) => listen(name, (e) => cb(e.payload));

  window.api = {
    checkLicense: () => invoke('check_license'),
    activateLicense: (key) => invoke('activate_license', { key }),
    findMc: () => invoke('find_mc'),
    inject: (pid) => invoke('inject', { pid: String(pid) }),
    unloadAgent: () => invoke('unload_agent'),
    takeReloadMarker: () => invoke('take_reload_marker'),
    sendConfig: (cfg) => invoke('send_config', { cfg }),
    saveConfig: (cfg) => invoke('save_config', { cfg }),
    loadConfig: () => invoke('load_config'),
    toggleAntiCapture: (on_) => invoke('toggle_anti_capture', { on: !!on_ }),
    setRandomTitle: (on_) => invoke('set_random_title', { on: !!on_ }),
    setPanicKey: (key) => invoke('set_panic_key', { key: key || '' }),
    setModuleHotkeys: (keys) => invoke('set_module_hotkeys', { keys: keys || {} }),
    onModuleToggle: (cb) => on('module-toggle', cb),
    setAllowedServers: (list) => invoke('set_allowed_servers', { list: list || [] }),
    onServerStatus: (cb) => on('server-status', cb),
    onInjectStatus: (cb) => on('inject-status', cb),
    onLicenseExpired: (cb) => on('license-expired', cb),
    saveProfile: (name, config) => invoke('save_profile', { name, config }),
    loadProfiles: () => invoke('load_profiles'),
    deleteProfile: (name) => invoke('delete_profile', { name }),
    onPlayerCount: (cb) => on('player-count', cb),
    onUpdateAvailable: (cb) => on('update-available', cb),
    onUpdateProgress: (cb) => on('update-progress', cb),
    applyUpdate: () => invoke('apply_update'),
    onPanicState: (cb) => on('panic-state', cb),
    onBlockPicked: (cb) => on('block-picked', cb),
    openExternal: (url) => invoke('open_external', { url }),
    minimize: () => invoke('window_minimize'),
    close: () => invoke('window_close'),
  };

  // La CSS -webkit-app-region:drag n'est pas gérée par Tauri comme par Electron :
  // on reproduit le glisser de la barre de titre via startDragging() (sauf sur les
  // éléments interactifs, qui étaient en -webkit-app-region:no-drag).
  window.addEventListener('DOMContentLoaded', () => {
    const tb = document.getElementById('titlebar');
    if (!tb) return;
    tb.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('button, .psel, input, select, a, [contenteditable]')) return;
      try { T.window.getCurrentWindow().startDragging(); } catch (_) {}
    });
  });
})();
