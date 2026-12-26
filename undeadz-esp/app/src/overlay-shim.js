// Pont Electron -> Tauri pour la fenêtre overlay. Recrée window.overlay.*
// (comme preload-overlay.js) pour que overlay.js tourne sans modification.
//
// ROBUSTESSE : window.__TAURI__ peut ne pas être prêt à l'exécution de ce script
// (course d'init du 2e webview). Avant, `window.__TAURI__.event.listen` jetait alors
// une exception -> window.overlay restait undefined -> overlay.js plantait et ne
// dessinait jamais rien. On expose donc tout de suite un window.overlay qui met les
// abonnements en file, puis on branche la vraie écoute dès que __TAURI__ est dispo.
(function () {
  const pending = [];
  let real = null;

  window.overlay = {
    onEspData: (cb) => (real ? real.onEspData(cb) : pending.push(['esp', cb])),
    onPanic: (cb) => (real ? real.onPanic(cb) : pending.push(['panic', cb])),
  };

  function wire() {
    try {
      if (!window.__TAURI__ || !window.__TAURI__.event) return false;
      const listen = window.__TAURI__.event.listen;
      real = {
        onEspData: (cb) => listen('esp-data', (e) => cb(e.payload)),
        onPanic: (cb) => listen('panic', (e) => cb(e.payload)),
      };
      for (const [t, cb] of pending) {
        (t === 'esp' ? real.onEspData : real.onPanic)(cb);
      }
      pending.length = 0;
      return true;
    } catch (_e) {
      return false;
    }
  }

  if (!wire()) {
    const iv = setInterval(() => {
      if (wire()) clearInterval(iv);
    }, 50);
  }
})();
