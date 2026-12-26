const WS_URL = 'ws://127.0.0.1:17077';
let ws = null;
let pending = {}; // key -> last sent value, pour eviter spam sliders
let reconnectTimer = null;

const statusEl = document.getElementById('status');
const logEl = document.getElementById('log');
const launchBtn = document.getElementById('launch');

function log(msg) {
  const ts = new Date().toTimeString().slice(0, 8);
  logEl.textContent = `[${ts}] ${msg}`;
}

function setStatus(connected) {
  statusEl.textContent = connected ? 'connecte' : 'deconnecte';
  statusEl.classList.toggle('ok', connected);
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  try { ws = new WebSocket(WS_URL); }
  catch (e) { log('erreur ws: ' + e.message); scheduleReconnect(); return; }

  ws.onopen = () => {
    setStatus(true);
    log('connecte a la DLL');
    ws.send(JSON.stringify({ type: 'state' }));
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'state') applyState(msg.data);
    } catch (e) { /* ignore */ }
  };
  ws.onerror = () => { log('erreur ws'); };
  ws.onclose = () => { setStatus(false); scheduleReconnect(); };
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, 1500);
}

function applyState(data) {
  for (const [key, val] of Object.entries(data)) {
    if (typeof val === 'boolean') {
      const cb = document.querySelector(`input[data-toggle="${key}"]`);
      if (cb) cb.checked = val;
    } else if (typeof val === 'number') {
      const sl = document.querySelector(`input[data-set="${key}"]`);
      if (sl) { sl.value = val; updateSliderLabel(key, val); }
    }
  }
}

function updateSliderLabel(key, val) {
  const el = document.getElementById(key + '-val');
  if (!el) return;
  switch (key) {
    case 'attack_range_x10': el.textContent = (val / 10).toFixed(1); break;
    case 'aim_fov_deg':      el.textContent = val + '°'; break;
    case 'aim_smooth':       el.textContent = val + '%'; break;
    case 'esp_range':        el.textContent = val + ' blocs'; break;
    case 'aura_ticks':       el.textContent = val + ' ticks'; break;
    default:                 el.textContent = val;
  }
}

function send(obj) {
  if (!ws || ws.readyState !== WebSocket.OPEN) { log('ws pas connecte'); return; }
  ws.send(JSON.stringify(obj));
}

// Toggles
document.querySelectorAll('input[data-toggle]').forEach(el => {
  el.addEventListener('change', () => {
    send({ type: 'toggle', key: el.dataset.toggle });
  });
});

// Sliders : debounce
document.querySelectorAll('input[data-set]').forEach(el => {
  const key = el.dataset.set;
  el.addEventListener('input', () => {
    updateSliderLabel(key, parseInt(el.value, 10));
    clearTimeout(pending[key]);
    pending[key] = setTimeout(() => {
      send({ type: 'set', key, value: parseInt(el.value, 10) });
    }, 80);
  });
});

launchBtn.addEventListener('click', async () => {
  launchBtn.disabled = true;
  log('lancement injecteur...');
  const r = await window.undeadz.launchInjector();
  launchBtn.disabled = false;
  if (!r.ok) {
    log('erreur: ' + (r.error || `code ${r.code}`));
    if (r.err) console.error(r.err);
    return;
  }
  log('injection OK, tentative de connexion...');
  setTimeout(connect, 1500);
});

// Au boot, on essaie quand meme — DLL peut etre deja chargee d'une session precedente
connect();
