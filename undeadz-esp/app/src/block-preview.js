// Renders the mods' block models (Java block JSON + GeckoLib geo) with three.js:
// small cached thumbnails for the block list, and one interactive viewer.
(function () {
  const THREE = window.THREE;
  const MODELS = window.BLOCK_MODELS || {};
  const TEXTURES = window.BLOCK_TEXTURES || {};
  if (!THREE) { window.BlockPreview = null; return; }

  // Minecraft's directional face shading
  const SHADE = { up: 1.0, down: 0.5, north: 0.8, south: 0.8, east: 0.6, west: 0.6 };

  // Face corners [TL, TR, BR, BL] as seen from outside, in Java block space
  function faceCorners(dir, a, b) {
    switch (dir) {
      case 'north': return [[b[0], b[1], a[2]], [a[0], b[1], a[2]], [a[0], a[1], a[2]], [b[0], a[1], a[2]]];
      case 'south': return [[a[0], b[1], b[2]], [b[0], b[1], b[2]], [b[0], a[1], b[2]], [a[0], a[1], b[2]]];
      case 'east':  return [[b[0], b[1], b[2]], [b[0], b[1], a[2]], [b[0], a[1], a[2]], [b[0], a[1], b[2]]];
      case 'west':  return [[a[0], b[1], a[2]], [a[0], b[1], b[2]], [a[0], a[1], b[2]], [a[0], a[1], a[2]]];
      case 'up':    return [[a[0], b[1], a[2]], [b[0], b[1], a[2]], [b[0], b[1], b[2]], [a[0], b[1], b[2]]];
      case 'down':  return [[a[0], a[1], b[2]], [b[0], a[1], b[2]], [b[0], a[1], a[2]], [a[0], a[1], a[2]]];
    }
    return null;
  }

  function defaultUV(dir, a, b) {
    switch (dir) {
      case 'north': return [16 - b[0], 16 - b[1], 16 - a[0], 16 - a[1]];
      case 'south': return [a[0], 16 - b[1], b[0], 16 - a[1]];
      case 'east':  return [16 - b[2], 16 - b[1], 16 - a[2], 16 - a[1]];
      case 'west':  return [a[2], 16 - b[1], b[2], 16 - a[1]];
      case 'up':    return [a[0], a[2], b[0], b[2]];
      case 'down':  return [a[0], 16 - b[2], b[0], 16 - a[2]];
    }
    return [0, 0, 16, 16];
  }

  // Buckets of triangles per texture index
  function makeBuckets() { return new Map(); }
  function pushQuad(buckets, texIdx, pts, uvs, shade) {
    let b = buckets.get(texIdx);
    if (!b) { b = { pos: [], uv: [], col: [] }; buckets.set(texIdx, b); }
    for (const i of [0, 1, 2, 0, 2, 3]) {
      b.pos.push(pts[i][0], pts[i][1], pts[i][2]);
      b.uv.push(uvs[i][0], uvs[i][1]);
      b.col.push(shade, shade, shade);
    }
  }

  // uv = [u1, v1, u2, v2] in texture pixels-space units; rot in degrees (clockwise)
  function cornerUVs(uv, rot, uScale, vScale) {
    const c = [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]];
    const k = ((Math.round((rot || 0) / 90) % 4) + 4) % 4;
    const out = [];
    for (let i = 0; i < 4; i++) {
      const s = c[(i - k + 4) % 4];
      out.push([s[0] / uScale, 1 - s[1] / vScale]);
    }
    return out;
  }

  function rotateAround(p, origin, axis, deg) {
    const r = deg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
    const x = p[0] - origin[0], y = p[1] - origin[1], z = p[2] - origin[2];
    let nx = x, ny = y, nz = z;
    if (axis === 'x') { ny = y * cs - z * sn; nz = y * sn + z * cs; }
    else if (axis === 'y') { nx = x * cs + z * sn; nz = -x * sn + z * cs; }
    else { nx = x * cs - y * sn; ny = x * sn + y * cs; }
    return [nx + origin[0], ny + origin[1], nz + origin[2]];
  }

  function buildJava(m) {
    const buckets = makeBuckets();
    for (const e of m.el) {
      for (const [dir, f] of Object.entries(e.faces)) {
        let pts = faceCorners(dir, e.f, e.t);
        if (!pts) continue;
        if (e.rot) pts = pts.map(p => rotateAround(p, e.rot.o, e.rot.a, e.rot.d));
        const uvs = cornerUVs(f.uv || defaultUV(dir, e.f, e.t), f.r, 16, 16);
        pushQuad(buckets, f.t, pts, uvs, SHADE[dir]);
      }
    }
    return buckets;
  }

  // Bedrock box-UV layout (Blockbench), rect = [u1, v1, u2, v2]
  function boxUV(dir, u, v, w, h, d) {
    switch (dir) {
      case 'north': return [u + d, v + d, u + d + w, v + d + h];
      case 'east':  return [u, v + d, u + d, v + d + h];
      case 'south': return [u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h];
      case 'west':  return [u + d + w, v + d, u + 2 * d + w, v + d + h];
      case 'up':    return [u + d + w, v + d, u + d, v];
      case 'down':  return [u + d + 2 * w, v, u + d + w, v + d];
    }
    return null;
  }

  // GeckoLib converts Bedrock space to Java space by mirroring X
  function geoMatrix(pivot, rot) {
    const m = new THREE.Matrix4();
    if (!rot) return m;
    const p = new THREE.Vector3(-pivot[0], pivot[1], pivot[2]);
    const d2r = Math.PI / 180;
    m.makeTranslation(p.x, p.y, p.z)
      .multiply(new THREE.Matrix4().makeRotationZ(rot[2] * d2r))
      .multiply(new THREE.Matrix4().makeRotationY(-rot[1] * d2r))
      .multiply(new THREE.Matrix4().makeRotationX(-rot[0] * d2r))
      .multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    return m;
  }

  function buildGeo(m) {
    const buckets = makeBuckets();
    const byName = new Map(m.bones.map(b => [b.n, b]));
    const boneMat = new Map();
    const matOf = (b) => {
      if (boneMat.has(b.n)) return boneMat.get(b.n);
      const parent = b.p && byName.get(b.p);
      const mat = parent ? matOf(parent).clone() : new THREE.Matrix4();
      mat.multiply(geoMatrix(b.pv, b.r));
      boneMat.set(b.n, mat);
      return mat;
    };
    const v = new THREE.Vector3();
    for (const b of m.bones) {
      const bm = matOf(b);
      for (const c of b.c) {
        const inf = c.inf || 0;
        const x1 = -(c.o[0] + c.s[0]), x2 = -c.o[0];
        const a = [x1 - inf, c.o[1] - inf, c.o[2] - inf];
        const bb = [x2 + inf, c.o[1] + c.s[1] + inf, c.o[2] + c.s[2] + inf];
        const cm = bm.clone().multiply(geoMatrix(c.pv || [0, 0, 0], c.r));
        for (const dir of ['north', 'south', 'east', 'west', 'up', 'down']) {
          let rect;
          if (Array.isArray(c.uv)) {
            const fd = c.m ? (dir === 'east' ? 'west' : dir === 'west' ? 'east' : dir) : dir;
            rect = boxUV(fd, c.uv[0], c.uv[1], c.s[0], c.s[1], c.s[2]);
            if (c.m && rect) rect = [rect[2], rect[1], rect[0], rect[3]];
          } else if (c.uv && c.uv[dir]) {
            const f = c.uv[dir];
            const sz = f.uv_size || [0, 0];
            rect = [f.uv[0], f.uv[1], f.uv[0] + sz[0], f.uv[1] + sz[1]];
          }
          if (!rect || (rect[0] === rect[2] && rect[1] === rect[3])) continue;
          const pts = faceCorners(dir, a, bb).map(p => { v.set(p[0], p[1], p[2]).applyMatrix4(cm); return [v.x, v.y, v.z]; });
          const rotDeg = (!Array.isArray(c.uv) && c.uv[dir] && c.uv[dir].uv_rotation) || 0;
          pushQuad(buckets, 0, pts, cornerUVs(rect, rotDeg, m.tw, m.th), SHADE[dir]);
        }
      }
    }
    return buckets;
  }

  const texCache = new Map();
  function loadTexture(key) {
    if (texCache.has(key)) return texCache.get(key);
    const p = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const t = new THREE.Texture(img);
        t.magFilter = THREE.NearestFilter;
        t.minFilter = THREE.NearestFilter;
        t.generateMipmaps = false;
        t.encoding = THREE.sRGBEncoding;
        t.needsUpdate = true;
        resolve(t);
      };
      img.onerror = () => resolve(null);
      img.src = TEXTURES[key];
    });
    texCache.set(key, p);
    return p;
  }

  const bucketCache = new Map();
  async function buildObject(id) {
    const m = MODELS[id];
    if (!m) return null;
    let buckets = bucketCache.get(id);
    if (!buckets) { buckets = m.k === 'geo' ? buildGeo(m) : buildJava(m); bucketCache.set(id, buckets); }
    const texs = await Promise.all(m.tex.map(loadTexture));
    const group = new THREE.Group();
    for (const [ti, b] of buckets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      const mat = new THREE.MeshBasicMaterial({ map: texs[ti] || null, vertexColors: true, alphaTest: 0.1, side: THREE.DoubleSide });
      group.add(new THREE.Mesh(g, mat));
    }
    // Center on the model's bounds; scale to unit size
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const pivot = new THREE.Group();
    group.position.sub(center);
    pivot.add(group);
    pivot.userData.radius = Math.max(size.length() / 2, 0.001);
    return pivot;
  }

  function disposeObject(obj) {
    obj.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }

  function makeCamera() { return new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000); }
  function frame(camera, radius, aspect, zoom) {
    const r = radius * 1.08 / (zoom || 1);
    camera.left = -r * aspect; camera.right = r * aspect; camera.top = r; camera.bottom = -r;
    camera.position.set(0, 0, radius * 4);
    camera.near = 0.1; camera.far = radius * 10;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }
  // Default 3/4 view of the front (models face north, i.e. -Z)
  const DEFAULT_YAW = Math.PI + 0.6, DEFAULT_PITCH = 0.5;

  // ---- Thumbnails (one shared offscreen renderer, results cached as data URLs)
  const THUMB_PX = 112;
  let thumbRenderer = null;
  const thumbCache = new Map();
  let thumbChain = Promise.resolve();
  function thumb(id) {
    if (thumbCache.has(id)) return thumbCache.get(id);
    const p = (thumbChain = thumbChain.then(async () => {
      if (!thumbRenderer) {
        thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        thumbRenderer.setSize(THUMB_PX, THUMB_PX);
        thumbRenderer.outputEncoding = THREE.sRGBEncoding;
      }
      const obj = await buildObject(id);
      if (!obj) return null;
      const scene = new THREE.Scene();
      obj.rotation.set(DEFAULT_PITCH, DEFAULT_YAW, 0, 'XYZ');
      scene.add(obj);
      const cam = makeCamera();
      frame(cam, obj.userData.radius, 1);
      thumbRenderer.render(scene, cam);
      const url = thumbRenderer.domElement.toDataURL('image/png');
      disposeObject(obj);
      return url;
    }).catch(() => null));
    thumbCache.set(id, p);
    return p;
  }

  // ---- Interactive viewer: drag to rotate, wheel to zoom, slow auto-spin when idle
  function createViewer(host) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const cam = makeCamera();
    let obj = null, currentId = null, token = 0;
    let yaw = DEFAULT_YAW, pitch = DEFAULT_PITCH, zoom = 1;
    let dragging = false, lastX = 0, lastY = 0, idleAt = 0, raf = 0;

    function size() {
      const w = host.clientWidth || 1, h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = w + 'px';
      renderer.domElement.style.height = h + 'px';
      if (obj) frame(cam, obj.userData.radius, w / h, zoom);
    }
    function loop(t) {
      raf = requestAnimationFrame(loop);
      if (!obj) return;
      if (!dragging && t - idleAt > 2500) yaw += 0.006;
      obj.rotation.set(pitch, yaw, 0, 'XYZ');
      renderer.render(scene, cam);
    }
    new ResizeObserver(size).observe(host);

    const el = renderer.domElement;
    el.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      yaw += (e.clientX - lastX) * 0.012;
      pitch = Math.max(-1.4, Math.min(1.4, pitch + (e.clientY - lastY) * 0.012));
      lastX = e.clientX; lastY = e.clientY;
    });
    const end = () => { dragging = false; idleAt = performance.now(); };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoom = Math.max(0.6, Math.min(4, zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      size();
    }, { passive: false });
    el.addEventListener('dblclick', () => { yaw = DEFAULT_YAW; pitch = DEFAULT_PITCH; zoom = 1; size(); });

    async function show(id) {
      if (id === currentId) return;
      currentId = id;
      const my = ++token;
      const next = await buildObject(id);
      if (my !== token) { if (next) disposeObject(next); return; }
      if (obj) { scene.remove(obj); disposeObject(obj); }
      obj = next;
      if (obj) { scene.add(obj); zoom = 1; yaw = DEFAULT_YAW; pitch = DEFAULT_PITCH; idleAt = performance.now(); size(); }
      if (!raf) raf = requestAnimationFrame(loop);
    }
    return { show };
  }

  window.BlockPreview = { has: (id) => !!MODELS[id], thumb, createViewer };
})();
