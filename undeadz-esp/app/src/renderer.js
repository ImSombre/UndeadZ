const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

// Anti-debug: block DevTools shortcuts and right-click
document.addEventListener('keydown', (e) => {
  if (e.key === 'F12') e.preventDefault();
  if (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'i')) e.preventDefault();
  if (e.ctrlKey && e.shiftKey && (e.key === 'J' || e.key === 'j')) e.preventDefault();
  if (e.ctrlKey && (e.key === 'U' || e.key === 'u')) e.preventDefault();
});
document.addEventListener('contextmenu', (e) => {
  // allow right-click only on profile buttons (delete shortcut)
  if (!e.target.closest('.profile-btn')) e.preventDefault();
});
(function antiDebugLoop() {
  setInterval(() => {
    const t0 = performance.now();
    debugger;
    if (performance.now() - t0 > 50) window.close();
  }, 5000);
})();

// Key mapping
const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const FKEYS = Array.from({length: 12}, (_, i) => `F${i+1}`);
const ALL_KEYS = [...KEYS, ...FKEYS];
const KEY_TO_GLFW = {};
const GLFW_TO_KEY = {};
KEYS.forEach((k, i) => { KEY_TO_GLFW[k] = 65 + i; GLFW_TO_KEY[65 + i] = k; });
FKEYS.forEach((k, i) => { KEY_TO_GLFW[k] = 290 + i; GLFW_TO_KEY[290 + i] = k; });
KEY_TO_GLFW['PageUp'] = 266; GLFW_TO_KEY[266] = 'PageUp';
KEY_TO_GLFW['PageDown'] = 267; GLFW_TO_KEY[267] = 'PageDown';

['#key-vclip-up', '#key-vclip-down'].forEach(sel => {
  const el = $(sel);
  [['', 'Aucune'], ['PageUp', 'Page Up'], ['PageDown', 'Page Down'], ...ALL_KEYS.map(k => [k, k])].forEach(([v, label]) => {
    const opt = document.createElement('option');
    opt.value = v; opt.textContent = label;
    el.appendChild(opt);
  });
});
['#key-boxes', '#key-tracers'].forEach(sel => {
  const el = $(sel);
  ALL_KEYS.forEach(k => {
    const opt = document.createElement('option');
    opt.value = k; opt.textContent = k;
    el.appendChild(opt);
  });
});

// Custom dropdowns : les <select> natifs ouvrent un popup rendu par l'OS, HORS de
// la fenetre, que l'anti-capture (content protection) ne masque pas et qui s'affiche
// non stylise. On les remplace par un menu rendu dans le DOM.
function enhanceSelects() {
  document.querySelectorAll('select').forEach(sel => {
    if (sel.dataset.enhanced) return;
    sel.dataset.enhanced = '1';
    const wrap = document.createElement('div');
    wrap.className = 'csel';
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'csel-btn';
    const menu = document.createElement('div');
    menu.className = 'csel-menu';
    wrap.appendChild(btn); wrap.appendChild(menu);
    sel.parentNode.insertBefore(wrap, sel.nextSibling);
    const sync = () => { const o = sel.options[sel.selectedIndex]; btn.textContent = o ? o.textContent : ''; };
    const build = () => {
      menu.innerHTML = '';
      Array.from(sel.options).forEach(opt => {
        const item = document.createElement('div');
        item.className = 'csel-item' + (opt.value === sel.value ? ' sel' : '');
        item.textContent = opt.textContent;
        item.onclick = (e) => {
          e.stopPropagation();
          sel.value = opt.value; sync();
          wrap.classList.remove('open');
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        };
        menu.appendChild(item);
      });
    };
    btn.onclick = (e) => {
      e.stopPropagation();
      const isOpen = wrap.classList.contains('open');
      document.querySelectorAll('.csel.open').forEach(w => w.classList.remove('open'));
      if (!isOpen) { build(); wrap.classList.add('open'); }
    };
    sel._csync = sync;
    sync();
  });
}
function syncSelects() {
  document.querySelectorAll('select[data-enhanced]').forEach(sel => { if (sel._csync) sel._csync(); });
}
document.addEventListener('click', () => document.querySelectorAll('.csel.open').forEach(w => w.classList.remove('open')));

// ===== Raccourcis par module (globalShortcut cote main) =====
const MODULES = [
  { flag: 'aimlock', label: 'Aimbot', chk: '#chk-aimbot' },
  { flag: 'triggerbot', label: 'Triggerbot', chk: '#chk-triggerbot' },
  { flag: 'show_mobs', label: 'Mob ESP', chk: '#chk-mobs' },
  { flag: 'sound_radar', label: 'Sound radar', chk: '#chk-sound-radar' },
  { flag: 'freecam', label: 'Freecam', chk: '#chk-freecam' },
  { flag: 'show_skeleton', label: 'Squelette', chk: '#chk-skeleton' },
];
const HOTKEY_OPTIONS = [['', 'Aucune'], ...FKEYS.map(k => [k, k]), ...KEYS.map(k => [k, k]),
  ['PageUp', 'Page Up'], ['PageDown', 'Page Down'], ['Insert', 'Insert'], ['Home', 'Home'], ['End', 'End']];

function buildModuleKeys() {
  const grid = $('#module-keys-grid');
  if (!grid) return;
  grid.innerHTML = '';
  MODULES.forEach(m => {
    const selg = document.createElement('div');
    selg.className = 'selg';
    const span = document.createElement('span');
    span.textContent = m.label;
    const sel = document.createElement('select');
    sel.id = 'mk-' + m.flag;
    HOTKEY_OPTIONS.forEach(([v, label]) => {
      const opt = document.createElement('option');
      opt.value = v; opt.textContent = label;
      sel.appendChild(opt);
    });
    sel.value = (config.module_keys && config.module_keys[m.flag]) || '';
    sel.onchange = (e) => {
      if (!config.module_keys) config.module_keys = {};
      config.module_keys[m.flag] = e.target.value;
      saveConfig();
      window.api.setModuleHotkeys(config.module_keys);
    };
    selg.appendChild(span); selg.appendChild(sel);
    grid.appendChild(selg);
  });
}

window.api.onModuleToggle((flag) => {
  config[flag] = !config[flag];
  const m = MODULES.find(x => x.flag === flag);
  if (m) { const chk = $(m.chk); if (chk) chk.checked = config[flag]; }
  sendAndSave();
  updatePreview();
});

// ===== Serveurs autorisés (liste blanche : injection seulement dessus) =====
let injectionAllowed = true;
let isRestrictedBuild = false;
let currentServerName = null;

function renderAllowedList() {
  const container = $('#blocked-list');
  if (!container) return;
  container.innerHTML = '';
  (config.allowed_servers || []).forEach((srv, i) => {
    const tag = document.createElement('span');
    tag.style.cssText = 'display:inline-flex;align-items:center;gap:5px;padding:4px 9px;background:rgba(34,197,94,0.14);border:1px solid rgba(34,197,94,0.4);border-radius:6px;font-size:11px;color:#86efac';
    tag.innerHTML = `${srv} <span style="cursor:pointer;color:#8a8c9e">✕</span>`;
    tag.querySelector('span').onclick = () => {
      config.allowed_servers.splice(i, 1);
      renderAllowedList();
      saveConfig();
      window.api.setAllowedServers(config.allowed_servers);
    };
    container.appendChild(tag);
  });
}

function addAllowedServer() {
  const input = $('#blocked-input');
  const v = (input.value || '').trim().toLowerCase();
  if (v && !config.allowed_servers.includes(v)) {
    config.allowed_servers.push(v);
    renderAllowedList();
    saveConfig();
    window.api.setAllowedServers(config.allowed_servers);
  }
  input.value = '';
}

function updateServerBanner() {
  const banner = $('#server-status-banner');
  const injectBtn = $('#btn-inject');
  const section = $('#allowed-section');
  if (!banner) return;
  if (!isRestrictedBuild) {
    banner.style.display = 'none';
    if (section) section.style.display = 'none';
    if (injectBtn && !injected && !injecting) injectBtn.disabled = false;
    return;
  }
  if (section) section.style.display = '';
  if (injectionAllowed) {
    banner.className = 'srv-banner ok';
    banner.style.display = 'block';
    banner.innerHTML = `✅ Serveur autorisé (<b>${currentServerName || '?'}</b>) — injection possible.`;
    if (injectBtn && !injected && !injecting) injectBtn.disabled = false;
  } else {
    banner.className = 'srv-banner danger';
    banner.style.display = 'block';
    banner.innerHTML = `⛔ Injection autorisée seulement sur les serveurs de la liste.<br>Serveur actuel : <b>${currentServerName || 'aucun'}</b> (non autorisé).`;
    if (injectBtn) injectBtn.disabled = true;
  }
}

window.api.onServerStatus((info) => {
  currentServerName = info.server;
  injectionAllowed = !!info.allowed;
  isRestrictedBuild = info.restricted !== false;
  updateServerBanner();
});

if ($('#btn-add-blocked')) $('#btn-add-blocked').onclick = addAllowedServer;
if ($('#blocked-input')) $('#blocked-input').onkeydown = (e) => { if (e.key === 'Enter') addAllowedServer(); };

const config = {
  dist: 200, boxes: true, tracers: true, skeleton: true,
  aimlock: false, aim_range: 50, aim_smooth: 0.75,
  aim_target: 'closest', aim_jitter: 1.5, aim_fov: 90, aim_wall_check: true, aim_lead: 0.05,
  miss_rate: 10,
  silent_aim: false, antikb: false, antikb_strength: 1.0,
  zoom: false, zoom_key: 67, zoom_factor: 0.35, show_ghost: true,
  step: false, autoclick: false, autoclick_cps: 10,
  key_boxes: 72, key_tracers: 74,
  close_color: '#FF3333', mid_color: '#FFCC00', far_color: '#33FF33',
  close_dist: 10, far_dist: 30, line_width: 2,
  show_names: true, show_health: true, show_dist: true,
  show_skeleton: true, show_crosshair: false,
  box_style: 'corner', tracer_origin: 'bottom',
  aim_sticky: false, aim_priority_hp: false, aim_auto_switch: true,
  show_mobs: false, show_chests: false, fullbright: false,
  show_stats: false, show_target_info: false,
  friends_list: '',
  panic_key: 'F9',
  random_title: false,
  theme: 'default',
  aim_indicator: true,
  sound_radar: false,
  sound_radar_range: 30,
  backwarn: false,
  backwarn_range: 8,
  show_killfeed: false,
  show_weapon: false,
  show_equipment: true,
  low_hp_alert: false,
  hit_sound: false,
  team_enemy_color: '#FF3333',
  team_ally_color: '#44AAFF',
  triggerbot: false,
  triggerbot_delay: 50,
  damage_mult: 1,
  esp_blocks_sel: [],
  esp_blocks: '',
  freecam: false,
  freecam_speed: 1.0,
  vclip_dist: 2,
  vclip_action: '',
  key_vclip_up: 266,
  key_vclip_down: 267,
  borderless_fs: false,
  nofall: false,
  norecoil: false,
  norecoil_strength: 1.0,
  module_keys: {},
  allowed_servers: ['mc.apocalycraft.fr', 'vivo-timely.tun.ply.gg'],
};

let injected = false;
let friendsList = [];

function sendConfig() {
  config.friends_list = friendsList.join(',');
  config.esp_blocks = (config.esp_blocks_sel || []).join('|');
  window.api.sendConfig(config);
}

// ===== Mod block picker =====
const ESP_BLOCKS = window.ESP_BLOCKS || [];
const BLOCK_BY_ID = Object.fromEntries(ESP_BLOCKS.map(b => [b.id, b]));
const BLOCK_GROUPS = [
  ['crate', 'Caisses'], ['weapon', 'Armes & militaire'], ['medical', 'Médical'],
  ['bag', 'Sacs'], ['closet', 'Placards'], ['shelf', 'Étagères & présentoirs'],
  ['airdrop', 'Airdrops & coffres-forts'], ['police', 'Déco police'], ['furniture', 'Mobilier'],
  ['mc_ore', 'Minerais & ressources'], ['mc_storage', 'Rangement & coffres'], ['mc_utility', 'Utilitaires & stations'],
  ['mc_redstone', 'Redstone'], ['mc_access', 'Portes & accès'], ['mc_light', 'Lumière'],
  ['mc_deco', 'Lits, têtes & déco'], ['mc_build', 'Autres blocs (construction)'],
];
const openBlockGroups = new Set(['crate']);

const thumbObserver = new IntersectionObserver((entries) => {
  entries.forEach(en => {
    if (!en.isIntersecting) return;
    const img = en.target;
    thumbObserver.unobserve(img);
    BlockPreview.thumb(img.dataset.id).then(url => { if (url) img.src = url; });
  });
});

let blockViewer = null;
let viewerBlockId = null;
function showInViewer(id) {
  if (!window.BlockPreview || !BlockPreview.has(id) || id === viewerBlockId) return;
  viewerBlockId = id;
  const stage = $('#bp-stage');
  if (!blockViewer) { stage.innerHTML = ''; blockViewer = BlockPreview.createViewer(stage); }
  blockViewer.show(id);
  $('#bp-vn').textContent = BLOCK_BY_ID[id].name;
  $('#bp-vid').textContent = id;
  $$('#bp-list .bp-it.cur').forEach(r => r.classList.remove('cur'));
  const row = $(`#bp-list .bp-it[data-id="${CSS.escape(id)}"]`);
  if (row) row.classList.add('cur');
  syncViewerCheckbox();
}
function syncViewerCheckbox() {
  const vc = $('#bp-vchk');
  if (!vc) return;
  vc.disabled = !viewerBlockId;
  vc.checked = !!viewerBlockId && config.esp_blocks_sel.includes(viewerBlockId);
}

function setBlockSelection(ids, on) {
  const sel = new Set(config.esp_blocks_sel);
  ids.forEach(id => on ? sel.add(id) : sel.delete(id));
  config.esp_blocks_sel = ESP_BLOCKS.map(b => b.id).filter(id => sel.has(id));
  refreshBlockPicker();
  sendAndSave();
}

function buildBlockPicker() {
  const list = $('#bp-list');
  if (!list) return;
  list.innerHTML = '';
  BLOCK_GROUPS.forEach(([key, label]) => {
    const blocks = ESP_BLOCKS.filter(b => b.group === key);
    if (!blocks.length) return;
    const grp = document.createElement('div');
    grp.className = 'bp-grp' + (openBlockGroups.has(key) ? ' open' : '');
    grp.dataset.group = key;

    const head = document.createElement('div');
    head.className = 'bp-gh';
    head.innerHTML = `<span class="bp-chev">▶</span><span class="bp-gt"></span><span class="bp-gc"></span>`
      + `<button class="bp-btn" data-act="all">Tout</button><button class="bp-btn" data-act="none">Rien</button>`;
    head.querySelector('.bp-gt').textContent = label;
    head.onclick = (e) => {
      const act = e.target.dataset && e.target.dataset.act;
      if (act) { setBlockSelection(blocks.map(b => b.id), act === 'all'); return; }
      grp.classList.toggle('open');
      if (grp.classList.contains('open')) openBlockGroups.add(key); else openBlockGroups.delete(key);
    };
    grp.appendChild(head);

    const items = document.createElement('div');
    items.className = 'bp-items';
    blocks.forEach(b => {
      const row = document.createElement('label');
      row.className = 'bp-it';
      row.dataset.search = (b.name + ' ' + b.id).toLowerCase();
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.id = b.id;
      cb.onchange = () => setBlockSelection([b.id], cb.checked);
      const nm = document.createElement('span'); nm.className = 'bp-in'; nm.textContent = b.name;
      const id = document.createElement('span'); id.className = 'bp-id'; id.textContent = b.id.split(':')[1];
      row.dataset.id = b.id;
      if (window.BlockPreview && BlockPreview.has(b.id)) {
        const th = document.createElement('img');
        th.className = 'bp-th';
        th.alt = '';
        th.dataset.id = b.id;
        thumbObserver.observe(th);
        row.append(cb, th, nm, id);
      } else {
        row.append(cb, nm, id);
      }
      row.addEventListener('mouseenter', () => showInViewer(b.id));
      items.appendChild(row);
    });
    grp.appendChild(items);
    list.appendChild(grp);
  });
  filterBlockPicker();
}

function refreshBlockPicker() {
  const sel = new Set(config.esp_blocks_sel);
  $$('#bp-list input[data-id]').forEach(cb => { cb.checked = sel.has(cb.dataset.id); });
  $$('#bp-list .bp-grp').forEach(grp => {
    const cbs = grp.querySelectorAll('input[data-id]');
    const n = [...cbs].filter(cb => cb.checked).length;
    grp.querySelector('.bp-gc').textContent = `${n}/${cbs.length}`;
    grp.classList.toggle('has-sel', n > 0);
  });
  syncViewerCheckbox();
  const total = config.esp_blocks_sel.length;
  const count = $('#bp-count');
  if (count) count.textContent = total + (total > 1 ? ' sélectionnés' : ' sélectionné');
}

function filterBlockPicker() {
  const q = ($('#bp-search')?.value || '').trim().toLowerCase();
  const list = $('#bp-list');
  list.classList.toggle('searching', !!q);
  let shown = 0;
  $$('#bp-list .bp-grp').forEach(grp => {
    let visible = 0;
    grp.querySelectorAll('.bp-it').forEach(row => {
      const hit = !q || row.dataset.search.includes(q);
      row.style.display = hit ? '' : 'none';
      if (hit) visible++;
    });
    grp.style.display = visible ? '' : 'none';
    shown += visible;
  });
  let empty = list.querySelector('.bp-empty');
  if (!shown) {
    if (!empty) { empty = document.createElement('div'); empty.className = 'bp-empty'; list.appendChild(empty); }
    empty.textContent = `Aucun bloc ne correspond à « ${q} »`;
  } else if (empty) empty.remove();
}
function saveConfig() { window.api.saveConfig(config); }
function sendAndSave() { sendConfig(); saveConfig(); }

// ===== Themes (accent + secondary) =====
const THEME_LIST = [
  { key: 'default', label: 'Violet', accent: '#8b5cf6', accent2: '#38bdf8' },
  { key: 'cyan',    label: 'Cyan',   accent: '#06b6d4', accent2: '#3b82f6' },
  { key: 'blue',    label: 'Bleu',   accent: '#3b82f6', accent2: '#22d3ee' },
  { key: 'green',   label: 'Vert',   accent: '#22c55e', accent2: '#84cc16' },
  { key: 'lime',    label: 'Lime',   accent: '#84cc16', accent2: '#22c55e' },
  { key: 'red',     label: 'Rouge',  accent: '#ef4444', accent2: '#f97316' },
  { key: 'orange',  label: 'Orange', accent: '#f59e0b', accent2: '#ef4444' },
  { key: 'pink',    label: 'Rose',   accent: '#ec4899', accent2: '#a855f7' },
  { key: 'purple',  label: 'Purple', accent: '#a855f7', accent2: '#ec4899' },
];
const THEMES = Object.fromEntries(THEME_LIST.map(t => [t.key, t]));

function applyTheme(name) {
  const t = THEMES[name] || THEMES.default;
  document.documentElement.style.setProperty('--accent', t.accent);
  document.documentElement.style.setProperty('--accent2', t.accent2);
}

function buildThemeGrid() {
  const grid = $('#theme-grid');
  if (!grid) return;
  grid.innerHTML = '';
  THEME_LIST.forEach(t => {
    const sw = document.createElement('div');
    sw.className = 'theme-sw' + (config.theme === t.key ? ' active' : '');
    sw.style.background = t.accent;
    sw.innerHTML = `<span>${t.label}</span>`;
    sw.onclick = () => {
      config.theme = t.key;
      applyTheme(t.key);
      $$('.theme-sw').forEach(s => s.classList.remove('active'));
      sw.classList.add('active');
      sendAndSave();
    };
    grid.appendChild(sw);
  });
}

// ===== Range fill visual =====
function updateRangeFill(el) {
  const min = parseFloat(el.min) || 0;
  const max = parseFloat(el.max) || 100;
  const v = parseFloat(el.value);
  const pct = ((v - min) / (max - min)) * 100;
  el.style.setProperty('--fill', pct + '%');
}

// ===== Live ESP preview =====
function updatePreview() {
  const scene = $('#scene');
  if (!scene) return;
  scene.classList.toggle('no-box', !$('#chk-boxes').checked);
  scene.classList.toggle('no-trc', !$('#chk-tracers').checked);
  scene.classList.toggle('no-sk', !$('#chk-skeleton').checked);
  scene.classList.toggle('no-hb', !$('#chk-health').checked);
  scene.classList.toggle('no-nt', !$('#chk-names').checked);
  scene.classList.toggle('no-ds', !$('#chk-dist').checked);
  scene.classList.toggle('no-cr', !$('#chk-crosshair').checked);
  scene.classList.toggle('no-hud', !$('#chk-stats').checked);
  scene.classList.toggle('bright', config.fullbright);
  // live box colors
  const setCol = (cls, color) => scene.querySelectorAll('.box.' + cls).forEach(b => b.style.borderColor = color);
  const setFill = (cls, color) => scene.querySelectorAll('.bxf.' + cls).forEach(b => b.style.background = color);
  setCol('c-close', config.close_color); setFill('c-close', config.close_color);
  setCol('c-mid', config.mid_color); setFill('c-mid', config.mid_color);
  setCol('c-far', config.far_color); setFill('c-far', config.far_color);
}

function applyConfigToUI() {
  $('#chk-boxes').checked = config.boxes;
  $('#chk-tracers').checked = config.tracers;
  $('#chk-skeleton').checked = config.show_skeleton;
  $('#chk-names').checked = config.show_names;
  $('#chk-health').checked = config.show_health;
  $('#chk-dist').checked = config.show_dist;
  $('#chk-crosshair').checked = config.show_crosshair;
  $('#chk-aimbot').checked = config.aimlock;
  $('#chk-mobs').checked = config.show_mobs;
  $('#chk-stats').checked = config.show_stats;
  $('#chk-target-info').checked = config.show_target_info;
  $('#chk-sticky').checked = config.aim_sticky;
  $('#chk-wall-check').checked = config.aim_wall_check;
  $('#chk-autoswitch').checked = config.aim_auto_switch;
  $('#chk-priority-hp').checked = config.aim_priority_hp;
  $('#chk-aim-indicator').checked = config.aim_indicator;
  $('#chk-sound-radar').checked = config.sound_radar;
  if ($('#chk-backwarn')) $('#chk-backwarn').checked = config.backwarn;
  $('#chk-random-title').checked = config.random_title;
  $('#chk-killfeed').checked = config.show_killfeed;
  $('#chk-weapon').checked = config.show_weapon;
  if ($('#chk-equipment')) $('#chk-equipment').checked = config.show_equipment !== false;
  if ($('#chk-ghost')) $('#chk-ghost').checked = config.show_ghost !== false;
  if ($('#chk-zoom')) $('#chk-zoom').checked = config.zoom;
  if ($('#chk-step')) $('#chk-step').checked = config.step;
  if ($('#chk-autoclick')) $('#chk-autoclick').checked = config.autoclick;
  $('#chk-low-hp-alert').checked = config.low_hp_alert;
  $('#chk-hit-sound').checked = config.hit_sound;
  $('#chk-triggerbot').checked = config.triggerbot;
  $('#chk-norecoil').checked = config.norecoil;
  if ($('#chk-silentaim')) $('#chk-silentaim').checked = config.silent_aim;
  if ($('#chk-antikb')) $('#chk-antikb').checked = config.antikb;
  $('#chk-freecam').checked = config.freecam;
  $('#chk-fullbright').checked = config.fullbright;
  $('#col-team-enemy').value = config.team_enemy_color;
  $('#col-team-ally').value = config.team_ally_color;
  $('#col-close').value = config.close_color;
  $('#col-mid').value = config.mid_color;
  $('#col-far').value = config.far_color;
  $('#in-close-d').value = config.close_dist;
  $('#in-far-d').value = config.far_dist;
  $('#sel-boxstyle').value = config.box_style;
  $('#sel-tracer-origin').value = config.tracer_origin;
  $('#sel-panic-key').value = config.panic_key || '';
  $('#key-vclip-up').value = GLFW_TO_KEY[config.key_vclip_up] || '';
  $('#key-vclip-down').value = GLFW_TO_KEY[config.key_vclip_down] || '';
  $('#key-boxes').value = GLFW_TO_KEY[config.key_boxes] || 'H';
  $('#key-tracers').value = GLFW_TO_KEY[config.key_tracers] || 'J';

  // sliders + labels
  const setSlider = (id, valId, value, fmt) => {
    const el = $(id); el.value = value;
    if (valId) $(valId).textContent = fmt ? fmt(value) : value;
    updateRangeFill(el);
  };
  setSlider('#sl-dist', '#val-dist', config.dist, v => Math.round(v));
  setSlider('#sl-lw', '#val-lw', config.line_width);
  setSlider('#sl-range', '#val-range', config.aim_range, v => Math.round(v));
  setSlider('#sl-smooth', '#val-smooth', config.aim_smooth);
  setSlider('#sl-jitter', '#val-jitter', config.aim_jitter);
  setSlider('#sl-fov', '#val-fov', config.aim_fov, v => Math.round(v) + '°');
  setSlider('#sl-lead', '#val-lead', config.aim_lead);
  if ($('#sl-miss')) setSlider('#sl-miss', '#val-miss', config.miss_rate, v => Math.round(v) + '%');
  setSlider('#sl-radar-range', '#val-radar-range', config.sound_radar_range, v => Math.round(v));
  if ($('#sl-backwarn-range')) setSlider('#sl-backwarn-range', '#val-backwarn-range', config.backwarn_range, v => Math.round(v) + ' m');
  setSlider('#sl-tb-delay', '#val-tb-delay', config.triggerbot_delay, v => Math.round(v) + 'ms');
  setSlider('#sl-norecoil', '#val-norecoil', config.norecoil_strength);
  setSlider('#sl-antikb', '#val-antikb', config.antikb_strength);
  setSlider('#sl-autoclick-cps', '#val-autoclick-cps', config.autoclick_cps, v => Math.round(v));
  setSlider('#sl-fc-speed', '#val-fc-speed', config.freecam_speed);
  setSlider('#sl-vclip-dist', '#val-vclip-dist', config.vclip_dist);

  $$('input[name="aim-target"]').forEach(r => {
    const active = r.value === config.aim_target;
    r.checked = active;
    r.parentElement.classList.toggle('active', active);
  });

  friendsList = config.friends_list ? config.friends_list.split(',').filter(Boolean) : [];
  renderFriendsList();
  buildThemeGrid();
  applyTheme(config.theme);
  updatePreview();
  MODULES.forEach(m => { const s = $('#mk-' + m.flag); if (s) s.value = (config.module_keys && config.module_keys[m.flag]) || ''; });
  syncSelects();

  if (config.panic_key) window.api.setPanicKey(config.panic_key);
  if (config.random_title) window.api.setRandomTitle(true);
  window.api.setModuleHotkeys(config.module_keys || {});
  if (!Array.isArray(config.allowed_servers)) config.allowed_servers = [];
  renderAllowedList();
  window.api.setAllowedServers(config.allowed_servers);
}

function renderFriendsList() {
  const container = $('#friend-list');
  container.innerHTML = '';
  friendsList.forEach((name, i) => {
    const tag = document.createElement('span');
    tag.style.cssText = 'display:inline-flex;align-items:center;gap:5px;padding:4px 9px;background:rgba(68,170,255,0.15);border:1px solid rgba(68,170,255,0.3);border-radius:6px;font-size:11px;color:#8ec5ff';
    tag.innerHTML = `${name} <span style="cursor:pointer;color:#8a8c9e" data-idx="${i}">✕</span>`;
    tag.querySelector('span').onclick = () => {
      friendsList.splice(i, 1);
      renderFriendsList();
      sendAndSave();
    };
    container.appendChild(tag);
  });
}

// --- License gate ---
const licenseGate = $('#license-gate');
const licenseInput = $('#license-input');
const licenseBtn = $('#license-btn');
const licenseMsg = $('#license-msg');
const licenseExpiry = $('#license-expiry');

function showLicenseGate(msg) { licenseGate.style.display = 'flex'; if (msg) licenseMsg.textContent = msg; }
function hideLicenseGate() { licenseGate.style.display = 'none'; }
function formatExpiry(dateStr) {
  const d = new Date(dateStr);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function setUserInfo(user) {
  // Anonymat : on n'affiche jamais le pseudo (sinon on sait qui c'est en stream/rec).
  // On montre "Licence #NNNN", numero derive du pseudo (stable, mais non identifiable).
  let n = 0;
  const s = String(user || 'licence');
  for (let i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) % 10000;
  const id = String(n).padStart(4, '0');
  $('#user-name').textContent = 'Licence #' + id;
  $('#user-av').textContent = 'LC';
}

async function initApp() {
  const saved = await window.api.loadConfig();
  if (saved) Object.keys(saved).forEach(k => { if (k in config) config[k] = saved[k]; });
  if (!Array.isArray(config.esp_blocks_sel)) config.esp_blocks_sel = [];
  config.freecam = false;
  config.vclip_action = '';
  // Liste blanche pilotee par le code (plus modifiable par l'utilisateur) : on ignore
  // toute valeur sauvegardee et on force l'adresse actuelle du serveur ApocalypseCraft.
  config.allowed_servers = ['mc.apocalycraft.fr', 'vivo-timely.tun.ply.gg'];
  applyConfigToUI();
  buildBlockPicker();
  refreshBlockPicker();
  sendConfig();
}

licenseBtn.onclick = async () => {
  const key = licenseInput.value.trim().toUpperCase();
  if (!key) { licenseMsg.textContent = 'Entrez une clé'; return; }
  licenseBtn.disabled = true;
  licenseMsg.textContent = 'Vérification...';
  const result = await window.api.activateLicense(key);
  licenseBtn.disabled = false;
  if (result.valid) {
    licenseExpiry.textContent = 'Expire le ' + formatExpiry(result.expires);
    setUserInfo(result.user);
    licenseMsg.textContent = 'Licence activée !';
    licenseMsg.style.color = '#34d399';
    setTimeout(() => { hideLicenseGate(); initApp(); }, 800);
  } else {
    licenseMsg.textContent = result.msg;
    licenseMsg.style.color = '#ef4444';
  }
};
licenseInput.onkeydown = (e) => { if (e.key === 'Enter') licenseBtn.click(); };

async function doLicenseCheck() {
  hideLicenseGate();
  initApp();
}
doLicenseCheck();

window.api.onLicenseExpired(() => {});

// Titlebar
$('#btn-min').onclick = () => window.api.minimize();
$('#btn-close').onclick = () => window.api.close();

// Category navigation
$$('.nav[data-cat]').forEach(nav => {
  nav.onclick = () => {
    const cat = nav.dataset.cat;
    $$('.nav[data-cat]').forEach(n => n.classList.toggle('on', n === nav));
    $$('.cat-panel').forEach(p => p.classList.toggle('on', p.dataset.panel === cat));
  };
});

// Loot ESP : recherche + case de l'aperçu 3D
if ($('#bp-search')) $('#bp-search').oninput = filterBlockPicker;
if ($('#bp-vchk')) $('#bp-vchk').onchange = () => {
  if (viewerBlockId) setBlockSelection([viewerBlockId], $('#bp-vchk').checked);
};

// Injection
let injecting = false;
let ignorePlayerCountUntil = 0;

// Progression de l'installation auto de Java 17 (si absent de la machine).
window.api.onInjectStatus((info) => {
  const status = $('#status');
  if (!status) return;
  if (info.phase === 'java-download') {
    status.textContent = info.percent >= 0
      ? `Installation de Java 17… ${info.percent}%`
      : 'Installation de Java 17…';
    status.className = 'status';
  } else if (info.phase === 'java-ready') {
    status.textContent = 'Java 17 prêt, injection…';
    status.className = 'status';
  } else if (info.phase === 'java-fail') {
    status.textContent = 'Échec de l\'installation de Java 17';
    status.className = 'status error';
  }
});

async function doInject() {
  if (injecting || injected) return;
  if (isRestrictedBuild && !injectionAllowed) {
    const status = $('#status');
    status.textContent = 'Injection indisponible sur ce serveur.';
    status.className = 'status error';
    return;
  }
  injecting = true;
  const btn = $('#btn-inject');
  const label = btn.querySelector('span');
  const status = $('#status');
  btn.disabled = true;
  status.textContent = 'Recherche de Minecraft...';
  status.className = 'status';

  const procs = await window.api.findMc();
  if (!procs || procs.length === 0) {
    status.textContent = 'Minecraft non trouvé';
    status.className = 'status error';
    btn.disabled = false;
    injecting = false;
    return;
  }
  // find_minecraft peut renvoyer plusieurs process java dans un ordre non garanti :
  // on essaie chaque PID jusqu'à ce qu'un marche (évite l'échec quand le 1er n'est pas le jeu).
  let result = { ok: false, msg: 'Aucun process injectable' };
  for (const target of procs) {
    status.textContent = `Injection (PID ${target.pid})...`;
    result = await window.api.inject(target.pid);
    if (result.ok || result.blocked) break;
  }
  if (result.ok) {
    injected = true;
    status.textContent = 'Injecté !';
    status.className = 'status connected';
    $('#inj-dot').parentElement.classList.add('ok');
    btn.classList.add('injected');
    label.textContent = 'Injecté';
    btn.disabled = true;
  } else {
    status.textContent = `Échec : ${result.msg}`;
    status.className = 'status error';
    btn.disabled = false;
  }
  injecting = false;
}
$('#btn-inject').onclick = doInject;

// Toggles
const bindToggle = (id, key, extra) => {
  $(id).onchange = (e) => {
    config[key] = e.target.checked;
    if (extra) extra(e.target.checked);
    sendAndSave();
    updatePreview();
    // Force layout recalculation to prevent Electron rendering glitch
    void document.body.offsetHeight;
  };
};
bindToggle('#chk-boxes', 'boxes');
bindToggle('#chk-tracers', 'tracers');
bindToggle('#chk-skeleton', 'show_skeleton');
bindToggle('#chk-names', 'show_names');
bindToggle('#chk-health', 'show_health');
bindToggle('#chk-dist', 'show_dist');
bindToggle('#chk-crosshair', 'show_crosshair');
bindToggle('#chk-aimbot', 'aimlock');
bindToggle('#chk-mobs', 'show_mobs');
bindToggle('#chk-stats', 'show_stats');
bindToggle('#chk-target-info', 'show_target_info');
bindToggle('#chk-sticky', 'aim_sticky');
bindToggle('#chk-wall-check', 'aim_wall_check');
bindToggle('#chk-autoswitch', 'aim_auto_switch');
bindToggle('#chk-priority-hp', 'aim_priority_hp');
bindToggle('#chk-aim-indicator', 'aim_indicator');
bindToggle('#chk-sound-radar', 'sound_radar');
bindToggle('#chk-backwarn', 'backwarn');
bindToggle('#chk-killfeed', 'show_killfeed');
bindToggle('#chk-weapon', 'show_weapon');
bindToggle('#chk-equipment', 'show_equipment');
bindToggle('#chk-ghost', 'show_ghost');
bindToggle('#chk-zoom', 'zoom');
bindToggle('#chk-step', 'step');
bindToggle('#chk-autoclick', 'autoclick');
bindToggle('#chk-low-hp-alert', 'low_hp_alert');
bindToggle('#chk-hit-sound', 'hit_sound');
bindToggle('#chk-triggerbot', 'triggerbot');
bindToggle('#chk-norecoil', 'norecoil');
bindToggle('#chk-silentaim', 'silent_aim');
bindToggle('#chk-antikb', 'antikb');
bindToggle('#chk-freecam', 'freecam');
bindToggle('#chk-fullbright', 'fullbright');
$('#chk-anticap').onchange = (e) => { window.api.toggleAntiCapture(e.target.checked); };
$('#chk-random-title').onchange = (e) => { config.random_title = e.target.checked; window.api.setRandomTitle(e.target.checked); sendAndSave(); };

$('#col-team-enemy').oninput = (e) => { config.team_enemy_color = e.target.value; sendConfig(); };
$('#col-team-ally').oninput = (e) => { config.team_ally_color = e.target.value; sendConfig(); };
$('#col-team-enemy').onchange = saveConfig;
$('#col-team-ally').onchange = saveConfig;

// Selects
$('#sel-boxstyle').onchange = (e) => { config.box_style = e.target.value; sendAndSave(); };
$('#sel-tracer-origin').onchange = (e) => { config.tracer_origin = e.target.value; sendAndSave(); };
$('#sel-panic-key').onchange = (e) => { config.panic_key = e.target.value; window.api.setPanicKey(e.target.value); sendAndSave(); };

// Sliders
const sliders = [
  ['#sl-dist', '#val-dist', 'dist', v => Math.round(v)],
  ['#sl-lw', '#val-lw', 'line_width', v => v],
  ['#sl-range', '#val-range', 'aim_range', v => Math.round(v)],
  ['#sl-smooth', '#val-smooth', 'aim_smooth', v => v],
  ['#sl-jitter', '#val-jitter', 'aim_jitter', v => v],
  ['#sl-fov', '#val-fov', 'aim_fov', v => Math.round(v) + '°'],
  ['#sl-lead', '#val-lead', 'aim_lead', v => v],
  ['#sl-miss', '#val-miss', 'miss_rate', v => Math.round(v) + '%'],
  ['#sl-radar-range', '#val-radar-range', 'sound_radar_range', v => Math.round(v)],
  ['#sl-backwarn-range', '#val-backwarn-range', 'backwarn_range', v => Math.round(v) + ' m'],
  ['#sl-tb-delay', '#val-tb-delay', 'triggerbot_delay', v => Math.round(v) + 'ms'],
  ['#sl-norecoil', '#val-norecoil', 'norecoil_strength', v => v],
  ['#sl-antikb', '#val-antikb', 'antikb_strength', v => v],
  ['#sl-autoclick-cps', '#val-autoclick-cps', 'autoclick_cps', v => Math.round(v)],
  ['#sl-fc-speed', '#val-fc-speed', 'freecam_speed', v => v],
  ['#sl-vclip-dist', '#val-vclip-dist', 'vclip_dist', v => v],
];
sliders.forEach(([slSel, valSel, key, fmt]) => {
  const sl = $(slSel), val = $(valSel);
  sl.oninput = () => {
    const v = parseFloat(sl.value);
    config[key] = v;
    val.textContent = fmt(v);
    updateRangeFill(sl);
    sendConfig();
  };
  sl.onchange = () => saveConfig();
});

// Colors
$('#col-close').oninput = (e) => { config.close_color = e.target.value; sendConfig(); updatePreview(); };
$('#col-mid').oninput = (e) => { config.mid_color = e.target.value; sendConfig(); updatePreview(); };
$('#col-far').oninput = (e) => { config.far_color = e.target.value; sendConfig(); updatePreview(); };
$('#col-close').onchange = saveConfig;
$('#col-mid').onchange = saveConfig;
$('#col-far').onchange = saveConfig;
$('#in-close-d').onchange = (e) => { config.close_dist = parseInt(e.target.value) || 10; sendAndSave(); };
$('#in-far-d').onchange = (e) => { config.far_dist = parseInt(e.target.value) || 30; sendAndSave(); };

// VClip actions
$('#btn-vclip-up').onclick = () => { config.vclip_action = 'up'; sendConfig(); config.vclip_action = ''; };
$('#btn-vclip-down').onclick = () => { config.vclip_action = 'down'; sendConfig(); config.vclip_action = ''; };
$('#key-vclip-up').onchange = (e) => { config.key_vclip_up = KEY_TO_GLFW[e.target.value] || 0; sendAndSave(); };
$('#key-vclip-down').onchange = (e) => { config.key_vclip_down = KEY_TO_GLFW[e.target.value] || 0; sendAndSave(); };

// Keys
$('#key-boxes').onchange = (e) => { config.key_boxes = KEY_TO_GLFW[e.target.value] || 72; sendAndSave(); };
$('#key-tracers').onchange = (e) => { config.key_tracers = KEY_TO_GLFW[e.target.value] || 74; sendAndSave(); };

// Radio pills (aim target)
$$('input[name="aim-target"]').forEach(radio => {
  radio.onchange = () => {
    $$('input[name="aim-target"]').forEach(r => r.parentElement.classList.remove('active'));
    radio.parentElement.classList.add('active');
    config.aim_target = radio.value;
    sendAndSave();
  };
});

// Friends
$('#btn-add-friend').onclick = () => {
  const input = $('#friend-input');
  const name = input.value.trim();
  if (name && !friendsList.includes(name)) {
    friendsList.push(name);
    renderFriendsList();
    sendAndSave();
  }
  input.value = '';
};
$('#friend-input').onkeydown = (e) => { if (e.key === 'Enter') $('#btn-add-friend').click(); };

// Profiles
async function loadProfiles() {
  const profiles = await window.api.loadProfiles() || {};
  const container = $('#profile-list');
  container.innerHTML = '';
  const names = Object.keys(profiles);
  if (names.length === 0) {
    container.innerHTML = '<span style="font-size:11px;color:#595b6e">Aucun profil enregistré</span>';
    return;
  }
  names.forEach(name => {
    const btn = document.createElement('button');
    btn.className = 'profile-btn';
    btn.textContent = name;
    btn.onclick = () => {
      Object.keys(profiles[name]).forEach(k => { if (k in config) config[k] = profiles[name][k]; });
      applyConfigToUI();
      sendAndSave();
      $('#active-profile-name').textContent = name;
    };
    btn.oncontextmenu = (e) => { e.preventDefault(); window.api.deleteProfile(name); loadProfiles(); };
    container.appendChild(btn);
  });
}
loadProfiles();

$('#btn-save-profile').onclick = () => {
  const name = $('#profile-name').value.trim();
  if (!name) return;
  window.api.saveProfile(name, { ...config });
  $('#profile-name').value = '';
  loadProfiles();
};

// Player count
window.api.onPlayerCount((n) => {
  if (Date.now() < ignorePlayerCountUntil) return;
  $('#stat-players').textContent = n;
  sendConfig();
});

// Panic state
window.api.onPanicState((hidden) => {
  $('#panic-badge').style.display = hidden ? 'block' : 'none';
});

// Auto-update
window.api.onUpdateAvailable((info) => {
  const bar = $('#update-bar');
  bar.style.display = 'flex';
  $('#update-version').textContent = 'v' + info.version;
  $('#update-dismiss').onclick = () => { bar.style.display = 'none'; };
});
window.api.onUpdateProgress((info) => {
  const bar = $('#update-bar');
  bar.style.display = 'flex';
  const fill = $('#update-progress-fill');
  const text = $('#update-text');
  const installBtn = $('#update-install');
  const progressBar = $('#update-progress-bar');
  if (info.status === 'downloading') {
    fill.style.width = info.percent + '%';
    text.innerHTML = `Téléchargement <b>${info.percent}%</b>`;
  } else if (info.status === 'ready') {
    fill.style.width = '100%';
    text.innerHTML = 'Redémarrage...';
    progressBar.style.display = 'none';
    installBtn.style.display = 'none';
  }
});

// initial theme grid (before license, so Apparence looks right if opened)
buildThemeGrid();
applyTheme(config.theme);

buildModuleKeys();
enhanceSelects();

