const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');

// The agent sends physical pixels (GLFW); size the canvas backing store in physical pixels
// so positions stay aligned with Windows display scaling above 100%.
function fitCanvas() {
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(window.innerWidth * dpr);
  cv.height = Math.round(window.innerHeight * dpr);
  cv.style.width = '100vw';
  cv.style.height = '100vh';
}
fitCanvas();
window.addEventListener('resize', fitCanvas);

let lastData = null;
let prevPositions = {};

// ===== Badge de diagnostic (build de test) =====
// Toujours visible en haut a gauche. Prouve que l'overlay rend bien a l'ecran et
// dit si/combien de paquets ESP arrivent de l'agent. A retirer une fois le bug trouve.
const DIAG = false;
let pktCount = 0;
let lastEntities = 0;
let lastPktTs = 0;
function drawDiag() {
  const now = Date.now();
  const age = lastPktTs ? ((now - lastPktTs) / 1000).toFixed(1) + 's' : '--';
  const lines = [
    'ESP overlay actif',
    'paquets: ' + pktCount,
    'entites: ' + lastEntities,
    'dernier: ' + age,
  ];
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.font = 'bold 13px "Segoe UI", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const pad = 8, lh = 17;
  let w = 0;
  for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.fillRect(10, 10, w + pad * 2, lines.length * lh + pad * 2);
  ctx.strokeStyle = pktCount > 0 ? 'rgba(0,221,170,0.9)' : 'rgba(255,90,90,0.9)';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, w + pad * 2, lines.length * lh + pad * 2);
  for (let i = 0; i < lines.length; i++) {
    ctx.fillStyle = i === 0 ? (pktCount > 0 ? '#00DDAA' : '#FF5A5A') : '#FFFFFF';
    ctx.fillText(lines[i], 10 + pad, 10 + pad + i * lh);
  }
  ctx.restore();
}

// Stats tracking
let stats = { playersDetected: 0, totalSeen: 0, startTime: Date.now() };

// Panic mode
let panicHidden = false;

// Hit sound (Web Audio)
let audioCtx = null;
function playHitSound() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.frequency.value = 800;
  osc.type = 'sine';
  gain.gain.setValueAtTime(0.3, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.08);
  osc.start();
  osc.stop(audioCtx.currentTime + 0.08);
}

// Low HP alert tracking
let lowHpAlertNames = new Set();
let prevLowHpNames = new Set();

// Hit detection: track previous HP of enemies to detect when YOU hit them
let prevEnemyHp = {};

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1,3), 16);
  const g = parseInt(hex.slice(3,5), 16);
  const b = parseInt(hex.slice(5,7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function hexToRGB(hex) {
  return {
    r: parseInt(hex.slice(1,3), 16),
    g: parseInt(hex.slice(3,5), 16),
    b: parseInt(hex.slice(5,7), 16)
  };
}

function lerpColor(c1, c2, t) {
  const a = hexToRGB(c1), b = hexToRGB(c2);
  const r = Math.round(a.r + (b.r - a.r) * t);
  const g = Math.round(a.g + (b.g - a.g) * t);
  const bl = Math.round(a.b + (b.b - a.b) * t);
  // Hex, not rgb(): callers feed this back into hexToRgba()
  const h = (v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(bl)}`;
}

function getColor(dist, closeD, farD, closeC, midC, farC) {
  if (dist <= closeD) return closeC || '#FF3333';
  if (dist >= farD) return farC || '#33FF33';
  const t = (dist - closeD) / (farD - closeD);
  if (t < 0.5) return lerpColor(closeC || '#FF3333', midC || '#FFCC00', t * 2);
  return lerpColor(midC || '#FFCC00', farC || '#33FF33', (t - 0.5) * 2);
}

function getHealthColor(hp, maxHp) {
  if (maxHp <= 0) return '#888';
  const pct = Math.max(0, Math.min(1, hp / maxHp));
  if (pct > 0.6) return lerpColor('#FFCC00', '#33FF88', (pct - 0.6) / 0.4);
  if (pct > 0.25) return lerpColor('#FF4444', '#FFCC00', (pct - 0.25) / 0.35);
  return '#FF2222';
}

// Entity type colors
const TYPE_COLORS = {
  0: null,       // player — use distance color
  1: '#FF8800',  // mob — orange
  2: '#AAFFFF',  // item — cyan
  3: '#44AAFF',  // friend — blue
};


function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h${String(m % 60).padStart(2, '0')}m`;
  return `${m}m${String(s % 60).padStart(2, '0')}s`;
}

function draw() {
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (DIAG && !panicHidden) drawDiag();
  if (panicHidden || !lastData) return;

  const d = lastData;
  const wx = d.wx || 0, wy = d.wy || 0;
  const ww = d.ww || 1920, wh = d.wh || 1080;
  const showB = d.b !== false;
  const showT = d.t !== false;
  const aimOn = d.a || false;
  const silentOn = d.sa || false;
  const aimActive = d.aa || false;
  const players = d.p || [];

  const closeD = d.cd || 10, farD = d.fd || 30;
  const closeC = d.cc || '#FF3333';
  const midC = d.mc || '#FFCC00';
  const farC = d.fc || '#33FF33';
  const lw = d.lw || 2;
  const aimFov = d.af || 90;

  const showNames = d.sn !== false;
  const showHP = d.sh !== false;
  const showDist = d.sd !== false;
  const showSkel = d.ss !== false;
  const boxStyle = d.bs || 'corner';
  const tracerOrigin = d.to || 'bottom';
  const showCrosshair = d.sc || false;
  const showStats = d.st || false;
  const showTargetInfo = d.ti || false;
  const showKillFeed = d.skf || false;
  const showWeapon = d.swp || false;
  const lowHpAlertOn = d.lha || false;
  const hitSoundOn = d.hs || false;
  const aimIndicator = d.ai !== false;
  const soundRadar = d.sr || false;
  const soundRadarRange = d.srr || 30;
  const backWarn = d.bw || false;
  const backWarnRange = d.bwr || 8;
  const killFeed = d.kf || [];
  const teamAllyColor = d.tac || '#44AAFF';

  const newPositions = {};

  // Track closest to crosshair for target info
  let closestToCrosshair = null;
  let closestAngle = Infinity;

  stats.playersDetected = players.filter(p => (p[11] || 0) === 0).length;

  for (const p of players) {
    if (p.length < 7) continue;
    const [rawX1, rawY1, rawX2, rawY2, dist, rawTcx, rawTcy] = p;
    const name = p[7] || '';
    const hp = p[8] !== undefined ? p[8] : -1;
    const maxHp = p[9] !== undefined ? p[9] : -1;
    const armor = p[10] !== undefined ? p[10] : -1;
    const eType = p[11] !== undefined ? p[11] : 0;
    const weapon = p[12] || '';
    const isLowHp = p[13] || false;
    const armorTiers = p[14] || '';
    const ghost = p[15] || false;

    // No screen-space smoothing: positions are already partial-tick interpolated in the
    // agent, and lerping here makes boxes trail behind when the camera rotates.
    const key = name || `${rawX1}_${rawY1}`;
    const x1 = rawX1, y1 = rawY1, x2 = rawX2, y2 = rawY2;
    const tcx = rawTcx, tcy = rawTcy;
    newPositions[key] = { x1, y1, x2, y2, tcx, tcy };

    const ox1 = wx + x1, oy1 = wy + y1;
    const ox2 = wx + x2, oy2 = wy + y2;
    const bw = ox2 - ox1, bh = oy2 - oy1;
    const cx = (ox1 + ox2) / 2;

    // Color based on entity type and team colors
    let color;
    if (eType === 3) color = teamAllyColor;       // friend/ally
    else if (eType === 1) color = '#FF8800';       // mob
    else if (eType === 2) color = '#AAFFFF';       // item
    else if (eType === 4) color = '#00DDAA';       // chest
    else color = getColor(dist, closeD, farD, closeC, midC, farC); // enemy player
    if (ghost) color = '#FF2A2A'; // joueur invisible / vanish qui fuite

    // Track closest player to crosshair for target info
    if (eType === 0 && showTargetInfo) {
      const screenCX = wx + ww / 2;
      const screenCY = wy + wh / 2;
      const dx = (wx + tcx) - screenCX;
      const dy = (wy + tcy) - screenCY;
      const angle = Math.sqrt(dx * dx + dy * dy);
      if (angle < closestAngle) {
        closestAngle = angle;
        closestToCrosshair = { name, hp, maxHp, armor, dist, eType, weapon, ox1, oy1, ox2, oy2 };
      }
    }

    // Box
    if (showB) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.shadowColor = color;
      ctx.shadowBlur = 6;

      if (boxStyle === 'corner') {
        const cl = Math.min(bw, bh) * 0.25;
        ctx.beginPath();
        ctx.moveTo(ox1, oy1 + cl); ctx.lineTo(ox1, oy1); ctx.lineTo(ox1 + cl, oy1);
        ctx.moveTo(ox2 - cl, oy1); ctx.lineTo(ox2, oy1); ctx.lineTo(ox2, oy1 + cl);
        ctx.moveTo(ox2, oy2 - cl); ctx.lineTo(ox2, oy2); ctx.lineTo(ox2 - cl, oy2);
        ctx.moveTo(ox1 + cl, oy2); ctx.lineTo(ox1, oy2); ctx.lineTo(ox1, oy2 - cl);
        ctx.stroke();
      } else if (boxStyle === 'filled') {
        ctx.fillStyle = hexToRgba(color, 0.08);
        ctx.fillRect(ox1, oy1, bw, bh);
        ctx.strokeRect(ox1, oy1, bw, bh);
      } else {
        ctx.strokeRect(ox1, oy1, bw, bh);
      }
      ctx.shadowBlur = 0;
    }

    // Tracer
    if (showT) {
      const originX = wx + ww / 2;
      const originY = tracerOrigin === 'center' ? wy + wh / 2 : wy + wh;
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      ctx.lineTo(wx + tcx, wy + tcy);
      const grad = ctx.createLinearGradient(originX, originY, wx + tcx, wy + tcy);
      grad.addColorStop(0, hexToRgba(color, 0.15));
      grad.addColorStop(1, hexToRgba(color, 0.7));
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.max(1, lw - 0.5);
      ctx.stroke();
    }

    // Skeleton (players and friends only)
    if (showB && showSkel && (eType === 0 || eType === 3)) {
      const slw = Math.max(1, lw - 0.5);
      ctx.strokeStyle = eType === 3 ? 'rgba(68,170,255,0.7)' : 'rgba(255,255,255,0.8)';
      ctx.lineWidth = slw;

      const headR = Math.max(3, bw * 0.13);
      const headY = oy1 + bh * 0.06;
      ctx.beginPath();
      ctx.arc(cx, headY, headR, 0, Math.PI * 2);
      ctx.fillStyle = eType === 3 ? 'rgba(68,170,255,0.1)' : 'rgba(255,255,255,0.15)';
      ctx.fill();
      ctx.stroke();

      const neckY = oy1 + bh * 0.13;
      line(cx, headY + headR, cx, neckY);
      const sl = cx - bw * 0.28, sr = cx + bw * 0.28;
      const shY = oy1 + bh * 0.18;
      line(sl, shY, sr, shY);
      line(cx, neckY, cx, shY);
      const elY = oy1 + bh * 0.38;
      const hlY = oy1 + bh * 0.52;
      line(sl, shY, sl - bw * 0.05, elY);
      line(sr, shY, sr + bw * 0.05, elY);
      line(sl - bw * 0.05, elY, sl, hlY);
      line(sr + bw * 0.05, elY, sr, hlY);
      const spY = oy1 + bh * 0.5;
      line(cx, shY, cx, spY);
      const hipL = cx - bw * 0.15, hipR = cx + bw * 0.15;
      line(hipL, spY, hipR, spY);
      const knY = oy1 + bh * 0.72;
      const ftY = oy1 + bh * 0.98;
      line(hipL, spY, hipL - bw * 0.02, knY);
      line(hipR, spY, hipR + bw * 0.02, knY);
      line(hipL - bw * 0.02, knY, hipL, ftY);
      line(hipR + bw * 0.02, knY, hipR, ftY);
    }

    // Info above box
    let infoY = oy1 - 4;

    // Barre de vie — TAILLE FIXE (ne change pas avec la distance), centree sur le joueur
    if (showHP && hp >= 0 && maxHp > 0) {
      const BARW = 46, BARH = 5;
      const barX = cx - BARW / 2;
      const barY = infoY - BARH;
      const hpPct = Math.max(0, Math.min(1, hp / maxHp));

      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(barX, barY, BARW, BARH);
      ctx.fillStyle = getHealthColor(hp, maxHp);
      ctx.fillRect(barX, barY, BARW * hpPct, BARH);
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX, barY, BARW, BARH);

      ctx.shadowBlur = 0;
      ctx.lineJoin = 'round';
      ctx.textBaseline = 'middle';

      // Nombre de PV : bien gros, a droite de la barre
      ctx.font = 'bold 14px "Segoe UI"';
      ctx.textAlign = 'left';
      const hpTxt = `${Math.ceil(hp)}`;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.95)';
      ctx.strokeText(hpTxt, barX + BARW + 4, barY + BARH / 2);
      ctx.fillStyle = getHealthColor(hp, maxHp);
      ctx.fillText(hpTxt, barX + BARW + 4, barY + BARH / 2);

      // Armure : a gauche de la barre
      if (armor > 0) {
        ctx.font = 'bold 12px "Segoe UI"';
        ctx.textAlign = 'right';
        const arTxt = `🛡${armor}`;
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.95)';
        ctx.strokeText(arTxt, barX - 4, barY + BARH / 2);
        ctx.fillStyle = '#7FD8FF';
        ctx.fillText(arTxt, barX - 4, barY + BARH / 2);
      }

      ctx.textBaseline = 'alphabetic';
      infoY = barY - 5;
    }

    // Name + weapon
    if (showNames && name) {
      ctx.shadowBlur = 0;
      ctx.lineJoin = 'round';
      ctx.font = 'bold 9px "Segoe UI"';
      ctx.textAlign = 'center';
      const label = eType === 3 ? `[AMI] ${name}` : eType === 1 ? `[MOB] ${name}` : eType === 4 ? `[BOX] ${name}` : name;
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.strokeText(label, cx, infoY);
      ctx.fillStyle = eType === 3 ? teamAllyColor : eType === 1 ? '#FF8800' : eType === 4 ? '#00DDAA' : '#FFFFFF';
      ctx.fillText(label, cx, infoY);
      infoY -= 14;
    }

    // Weapon indicator (players, friends and mobs; independent of the name toggle)
    if (showWeapon && weapon) {
      ctx.shadowBlur = 0;
      ctx.lineJoin = 'round';
      ctx.font = 'bold 10px "Segoe UI"';
      ctx.textAlign = 'center';
      const wTxt = `⚔ ${weapon.replace(/_/g, ' ')}`;
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.strokeText(wTxt, cx, infoY);
      ctx.fillStyle = '#FFC864';
      ctx.fillText(wTxt, cx, infoY);
      infoY -= 13;
    }

    // Low HP alert flash
    if (lowHpAlertOn && isLowHp && eType === 0) {
      const pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.01);
      ctx.strokeStyle = `rgba(255,50,50,${0.3 + pulse * 0.5})`;
      ctx.lineWidth = 2;
      ctx.shadowColor = 'rgba(255,50,50,0.8)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.roundRect(ox1 - 3, oy1 - 3, bw + 6, bh + 6, 3);
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.font = 'bold 10px "Segoe UI"';
      ctx.fillStyle = `rgba(255,80,80,${0.6 + pulse * 0.4})`;
      ctx.textAlign = 'center';
      ctx.fillText('⚠ LOW HP', cx, oy2 + 26);

      if (name) lowHpAlertNames.add(name);
    }

    // Distance
    if (showDist) {
      ctx.font = '10px "Segoe UI"';
      ctx.fillStyle = hexToRgba(color, 0.85);
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 3;
      ctx.fillText(`${dist}m`, cx, oy2 + 13);
      ctx.shadowBlur = 0;
    }

    // Alerte joueur invisible / vanish
    if (ghost) {
      ctx.font = 'bold 12px "Segoe UI"';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.95)';
      ctx.strokeText('⚠ INVISIBLE', cx, oy1 - 24);
      ctx.fillStyle = '#FF3B3B';
      ctx.fillText('⚠ INVISIBLE', cx, oy1 - 24);
      ctx.shadowBlur = 0;
    }

    // Equipement (armure par piece : casque/plastron/jambieres/bottes) — Variante A.
    // Couleur = PROTECTION reelle de la piece (marche pour les armures moddees) : plus c'est
    // protecteur, plus ca tire vers le rouge. '_' = pas de piece, 'x' = equipee valeur inconnue.
    if (armorTiers && (eType === 0 || eType === 3)) {
      const defColor = (v) => v <= 2 ? '#9aa0a8' : v <= 4 ? '#63c36a' : v <= 6 ? '#c9d44f'
        : v <= 8 ? '#f5c542' : v <= 10 ? '#f0995b' : '#e24b4a';
      const sz = 8, gp = 2, nSlots = 4;
      const totalW = nSlots * sz + (nSlots - 1) * gp;
      let ex = cx - totalW / 2;
      const ey = oy2 + (showDist ? 22 : 13);
      for (let k = 0; k < nSlots; k++) {
        const c = armorTiers[k] || '_';
        if (c === '_') {
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.lineWidth = 1;
          ctx.strokeRect(ex + 0.5, ey + 0.5, sz, sz);
        } else {
          let col = '#7a8699';
          if (c !== 'x') {
            const v = parseInt(c, 16);
            if (!isNaN(v)) col = defColor(v);
          }
          ctx.fillStyle = col;
          ctx.fillRect(ex, ey, sz, sz);
          ctx.strokeStyle = 'rgba(0,0,0,0.65)';
          ctx.lineWidth = 1;
          ctx.strokeRect(ex + 0.5, ey + 0.5, sz, sz);
        }
        ex += sz + gp;
      }
    }
  }

  prevPositions = newPositions;

  // FOV cone. At 180°+ tan() goes infinite/negative and ctx.arc() throws, killing the frame.
  if ((aimOn || silentOn) && aimFov < 170) {
    const fcx = wx + ww / 2;
    const fcy = wy + wh / 2;
    const halfFovRad = (aimFov / 2) * Math.PI / 180;
    const screenHalfRad = 45 * Math.PI / 180;
    const radius = Math.tan(halfFovRad) / Math.tan(screenHalfRad) * (ww / 2);
    ctx.beginPath();
    ctx.arc(fcx, fcy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0, 212, 255, 0.3)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Aim indicator (pulsing dot when aimbot is actively targeting)
  if (aimActive && aimIndicator) {
    const acx = wx + ww / 2;
    const acy = wy + wh / 2;
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.008);
    const radius = 4 + pulse * 3;
    ctx.beginPath();
    ctx.arc(acx, acy, radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 50, 50, ${0.5 + pulse * 0.5})`;
    ctx.shadowColor = 'rgba(255, 50, 50, 0.8)';
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Small "AIM" text
    ctx.font = 'bold 9px "Segoe UI"';
    ctx.fillStyle = `rgba(255, 80, 80, ${0.6 + pulse * 0.4})`;
    ctx.textAlign = 'center';
    ctx.fillText('AIM', acx, acy - radius - 4);
  }

  // Custom crosshair
  if (showCrosshair) {
    const ccx = wx + ww / 2;
    const ccy = wy + wh / 2;
    const cs = 8;
    ctx.strokeStyle = 'rgba(0, 255, 170, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ccx - cs, ccy); ctx.lineTo(ccx - 3, ccy);
    ctx.moveTo(ccx + 3, ccy); ctx.lineTo(ccx + cs, ccy);
    ctx.moveTo(ccx, ccy - cs); ctx.lineTo(ccx, ccy - 3);
    ctx.moveTo(ccx, ccy + 3); ctx.lineTo(ccx, ccy + cs);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ccx, ccy, 1.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 255, 170, 0.8)';
    ctx.fill();
  }

  // Stats overlay (top-left)
  if (showStats) {
    const sx = wx + 10, sy = wy + 10;
    ctx.font = '11px "Segoe UI"';
    ctx.textAlign = 'left';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 3;

    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(sx, sy, 180, 52);

    ctx.fillStyle = '#00d4ff';
    ctx.fillText(`ApocalypseCraft ESP`, sx + 6, sy + 14);
    ctx.fillStyle = '#ccc';
    ctx.fillText(`Joueurs: ${stats.playersDetected}`, sx + 6, sy + 28);
    ctx.fillText(`Temps: ${formatTime(Date.now() - stats.startTime)}`, sx + 6, sy + 42);
    ctx.shadowBlur = 0;
  }

  // Hit sound: play when an enemy's HP drops (= you hit them)
  if (hitSoundOn) {
    const currentEnemyHp = {};
    for (const p of players) {
      if (p.length < 10) continue;
      const eType = p[11] !== undefined ? p[11] : 0;
      if (eType !== 0) continue;
      const name = p[7] || '';
      const hp = p[8] !== undefined ? p[8] : -1;
      if (!name || hp < 0) continue;
      currentEnemyHp[name] = hp;
      if (prevEnemyHp[name] !== undefined && hp < prevEnemyHp[name] && hp > 0) {
        playHitSound();
      }
    }
    prevEnemyHp = currentEnemyHp;
  }

  // Low HP alert tracking cleanup
  prevLowHpNames = new Set(lowHpAlertNames);
  lowHpAlertNames = new Set();

  // Kill feed (top-right)
  if (showKillFeed && killFeed.length > 0) {
    const kfx = wx + ww - 220, kfy = wy + 15;
    ctx.font = '11px "Segoe UI"';
    ctx.textAlign = 'right';
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 3;
    for (let ki = 0; ki < Math.min(killFeed.length, 8); ki++) {
      const [kfName, kfEvent] = killFeed[ki];
      const y = kfy + ki * 18;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(kfx - 10, y - 12, 220, 16);
      ctx.fillStyle = kfEvent === 'killed' ? '#FF4444' : '#FF8844';
      ctx.fillText(`☠ ${kfName} ${kfEvent === 'killed' ? 'eliminated' : 'left'}`, kfx + 200, y);
    }
    ctx.shadowBlur = 0;
  }

  // Sound radar: directional indicators for nearby off-screen players
  if (soundRadar) {
    const screenCX = wx + ww / 2;
    const screenCY = wy + wh / 2;
    const margin = 40;

    // d.r = [[name, dist, angleDeg (0 = ahead, +90 = right), onScreen]] from the agent,
    // which includes players behind the camera that have no screen position.
    for (const r of (d.r || [])) {
      const [name, dist, angleDeg, onScreenFlag] = r;
      if (onScreenFlag || dist > soundRadarRange) continue;

      const a = angleDeg * Math.PI / 180;
      const dx = Math.sin(a);
      const dy = -Math.cos(a);
      const angle = Math.atan2(dy, dx);

      const halfW = ww / 2 - margin;
      const halfH = wh / 2 - margin;
      let edgeX, edgeY;
      const tanA = Math.abs(Math.tan(angle));
      if (tanA * halfW <= halfH) {
        edgeX = dx > 0 ? screenCX + halfW : screenCX - halfW;
        edgeY = screenCY + (dx > 0 ? 1 : -1) * halfW * Math.tan(angle);
      } else {
        edgeY = dy > 0 ? screenCY + halfH : screenCY - halfH;
        edgeX = screenCX + (dy > 0 ? 1 : -1) * halfH / Math.tan(angle);
      }

      const intensity = 1 - Math.min(1, dist / soundRadarRange);
      const arrowSize = 8 + intensity * 10;
      const r = Math.round(255);
      const g = Math.round(100 + (1 - intensity) * 155);
      const b = Math.round(50);
      const alpha = 0.4 + intensity * 0.5;

      ctx.save();
      ctx.translate(edgeX, edgeY);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(arrowSize, 0);
      ctx.lineTo(-arrowSize * 0.6, -arrowSize * 0.5);
      ctx.lineTo(-arrowSize * 0.3, 0);
      ctx.lineTo(-arrowSize * 0.6, arrowSize * 0.5);
      ctx.closePath();
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.shadowColor = `rgba(${r},${g},${b},0.6)`;
      ctx.shadowBlur = 6;
      ctx.fill();
      ctx.shadowBlur = 0;

      if (name) {
        ctx.rotate(-angle);
        ctx.font = 'bold 9px "Segoe UI"';
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.textAlign = 'center';
        ctx.fillText(`${name} ${dist}m`, 0, -arrowSize - 4);
      }
      ctx.restore();
    }
  }

  // Alerte "derrière toi" : flèche en bas de l'écran pour chaque joueur dans le dos (<= portée).
  // Réutilise d.r (radar agent) : [nom, dist, angleDeg (0=devant, +90=droite), onScreen].
  if (backWarn) {
    const cxl = wx + ww / 2;
    const baseY = wy + wh - 54;
    for (const r of (d.r || [])) {
      const [name, dist, angleDeg, onScreenFlag] = r;
      if (onScreenFlag || dist > backWarnRange) continue;
      if (Math.abs(angleDeg) <= 95) continue; // garder uniquement l'hémisphère ARRIÈRE
      const a = angleDeg * Math.PI / 180;
      const side = Math.sin(a);                 // -1 gauche .. +1 droite ; ~0 = plein dos
      const x = cxl + side * (ww / 2 - 90);
      const intensity = 1 - Math.min(1, dist / backWarnRange);
      const near = dist <= 3;
      const s = (near ? 15 : 11) + intensity * 7;
      const gcol = Math.round(50 + (1 - intensity) * 120);
      const col = `rgba(255,${gcol},60,${0.55 + intensity * 0.45})`;
      ctx.save();
      ctx.translate(x, baseY);
      ctx.beginPath();                          // chevron pointant vers le BAS = derrière toi
      ctx.moveTo(0, s);
      ctx.lineTo(-s * 0.7, -s * 0.55);
      ctx.lineTo(0, -s * 0.15);
      ctx.lineTo(s * 0.7, -s * 0.55);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = near ? 12 : 7;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.font = `bold ${near ? 12 : 10}px "Segoe UI"`;
      ctx.fillStyle = `rgba(255,255,255,${0.65 + intensity * 0.35})`;
      ctx.textAlign = 'center';
      ctx.fillText(`${name ? name + ' ' : ''}${dist}m`, 0, -s - 6);
      ctx.restore();
    }
  }

  // Target info panel (right side, nearest player to crosshair)
  if (showTargetInfo && closestToCrosshair && closestAngle < 300) {
    const t = closestToCrosshair;
    const PAD = 12, PW = 210;
    const panelH = t.weapon ? 76 : 54;
    const px = wx + ww - PW - 16, py = wy + wh / 2 - panelH / 2;

    ctx.fillStyle = 'rgba(0,0,0,0.78)';
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(px, py, PW, panelH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;

    // Pseudo (gauche) + distance (droite)
    ctx.textAlign = 'left';
    ctx.font = 'bold 15px "Segoe UI"';
    ctx.fillStyle = '#fff';
    ctx.fillText(t.name || '???', px + PAD, py + 24);

    ctx.textAlign = 'right';
    ctx.font = '11px "Segoe UI"';
    ctx.fillStyle = '#cfcfcf';
    ctx.fillText(`${t.dist}m`, px + PW - PAD, py + 23);

    // Barre de vie
    if (t.hp >= 0 && t.maxHp > 0) {
      const barX = px + PAD, barY = py + 34, barW = PW - 2 * PAD, barH = 13;
      const ratio = Math.max(0, Math.min(1, t.hp / t.maxHp));
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, barH, 4);
      ctx.fill();
      ctx.fillStyle = getHealthColor(t.hp, t.maxHp);
      ctx.beginPath();
      ctx.roundRect(barX, barY, Math.max(4, barW * ratio), barH, 4);
      ctx.fill();
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      ctx.textAlign = 'center';
      ctx.font = 'bold 11px "Segoe UI"';
      ctx.fillStyle = '#fff';
      ctx.fillText(`❤ ${Math.ceil(t.hp)} / ${Math.ceil(t.maxHp)}`, px + PW / 2, barY + 10);
    }

    // Arme en main
    if (t.weapon) {
      ctx.textAlign = 'left';
      ctx.font = '12px "Segoe UI"';
      ctx.fillStyle = '#FFD080';
      ctx.fillText(`⚔ ${t.weapon.replace(/_/g, ' ')}`, px + PAD, py + 68);
    }

    ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
  }
}

function line(x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

let drawScheduled = false;
window.overlay.onEspData((data) => {
  lastData = data;
  pktCount++;
  lastPktTs = Date.now();
  lastEntities = (data && data.p ? data.p.length : 0);
  if (drawScheduled) return;
  drawScheduled = true;
  requestAnimationFrame(() => { drawScheduled = false; draw(); });
});

// Rafraichit le badge meme quand aucun paquet n'arrive (prouve que l'overlay rend).
if (DIAG) {
  setInterval(() => {
    if (drawScheduled) return;
    drawScheduled = true;
    requestAnimationFrame(() => { drawScheduled = false; draw(); });
  }, 500);
}

// Panic key listener
window.overlay.onPanic && window.overlay.onPanic((hidden) => {
  panicHidden = hidden;
  if (hidden) {
    ctx.clearRect(0, 0, cv.width, cv.height);
  }
});
