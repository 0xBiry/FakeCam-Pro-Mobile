// ==UserScript==
// @name         FakeCam Pro Mobile v3.0
// @version      3.0
// @description  Version compacte, sécurisée et tactile de FakeCam Pro Mobile (Zoom, X/Y, Miroir, Rotation).
// @match        *://*/*
// @run-at       document-start
// @grant        unsafeWindow
// ==/UserScript==

(function () {
  'use strict';

  const HOST_ID = 'fakecam-pro-host';
  const DEVICE_ID = 'fakecam-pro-virtual';
  const CAMERA_LABEL = 'eCam';
  const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const guardKey = Symbol.for('fakecam.pro.lite');
  if (win[guardKey]) return;
  win[guardKey] = true;

  const md = win.navigator?.mediaDevices || null;
  const origEnum = md?.enumerateDevices?.bind(md) || null;
  const origGUM = md?.getUserMedia?.bind(md) || null;

  const state = {
    active: false, open: false, type: null, media: null, url: null, isBitmap: false,
    mw: 720, mh: 1280, mirror: false, rot: 0, zoom: 1, x: 0, y: 0,
    fit: 'contain', paused: false, streams: 0, timer: null, facingMode: 'user',
  };

  const canvas = document.createElement('canvas');
  canvas.width = 720; canvas.height = 1280;
  const ctx = canvas.getContext('2d', { alpha: false });
  const ui = {};
  let pvCtx = null;

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function clearMedia() {
    if (state.isBitmap && state.media?.close) {
      try { state.media.close(); } catch {}
    }
    if (state.type === 'video' && state.media) {
      try {
        state.media.pause();
        state.media.removeAttribute('src');
        state.media.load();
      } catch {}
    }
    if (state.url) {
      try { URL.revokeObjectURL(state.url); } catch {}
      state.url = null;
    }
    state.media = null; state.type = null; state.isBitmap = false; state.paused = false;
  }

  function render() {
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    if (state.media) {
      const ready = state.type !== 'video' || (state.media.readyState >= 2 && state.media.videoWidth > 0);
      if (ready) {
        const sw = state.type === 'video' ? state.media.videoWidth : state.mw;
        const sh = state.type === 'video' ? state.media.videoHeight : state.mh;
        const rot90 = state.rot === 90 || state.rot === 270;
        const bw = rot90 ? h : w;
        const bh = rot90 ? w : h;
        const s = state.fit === 'cover' ? Math.max(bw / sw, bh / sh) : Math.min(bw / sw, bh / sh);

        ctx.save();
        ctx.translate(w / 2 + (state.x * w) / 100, h / 2 + (state.y * h) / 100);
        if (state.mirror) ctx.scale(-1, 1);
        if (state.rot) ctx.rotate((state.rot * Math.PI) / 180);
        ctx.scale(state.zoom, state.zoom);
        ctx.drawImage(state.media, (-sw * s) / 2, (-sh * s) / 2, sw * s, sh * s);
        ctx.restore();
      }
    }

    if (state.open && pvCtx && ui.pv) {
      pvCtx.drawImage(canvas, 0, 0, ui.pv.width, ui.pv.height);
    }
  }

  function syncLoop() {
    const need = state.active || state.open || state.streams > 0;
    if (need && !state.timer) {
      render();
      state.timer = setInterval(() => {
        if (state.active || state.open || state.streams > 0) render();
        else syncLoop();
      }, 1000 / 30);
    } else if (!need && state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
  }

  function setCanvasSize(w, h) {
    const rot90 = state.rot === 90 || state.rot === 270;
    const tw = rot90 ? h : w;
    const th = rot90 ? w : h;
    const max = 1280, s = Math.min(1, max / Math.max(tw, th));
    canvas.width = Math.max(2, Math.round((tw * s) / 2) * 2);
    canvas.height = Math.max(2, Math.round((th * s) / 2) * 2);
    if (ui.pv) {
      ui.pv.width = 240;
      ui.pv.height = clamp(Math.round(240 * (canvas.height / canvas.width)), 120, 260);
    }
  }

  const loadImg = (src) => new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => (img.naturalWidth ? res(img) : rej(new Error('Image vide')));
    img.onerror = () => rej(new Error('Erreur image'));
    img.src = src;
  });

  const toDataURL = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = (e) => res(e.target.result);
    r.onerror = () => rej(new Error('Lecture impossible'));
    r.readAsDataURL(file);
  });

  async function loadFile(file) {
    if (!file) return;
    const isVid = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|3gp)$/i.test(file.name);
    const isImg = file.type.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|bmp|avif|heic)$/i.test(file.name);
    const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
    if (!isVid && !isImg) return setStatus('Format non supporté', '#f28b82');

    setStatus('Chargement…', '#fdd663');
    try {
      if (isVid) {
        const url = URL.createObjectURL(file);
        const v = document.createElement('video');
        v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true;
        v.crossOrigin = 'anonymous';
        v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
        await new Promise((res, rej) => {
          const t = setTimeout(() => rej(new Error('Délai dépassé')), 10000);
          v.onloadedmetadata = () => { clearTimeout(t); res(); };
          v.onerror = () => { clearTimeout(t); rej(new Error('Vidéo illisible')); };
          v.src = url;
        });
        clearMedia();
        state.media = v; state.type = 'video'; state.url = url;
        state.mw = v.videoWidth || 720; state.mh = v.videoHeight || 1280;
        v.play().catch(() => {});
      } else {
        let media = null, url = null, isBitmap = false, mw = 0, mh = 0;
        if (!isGif && typeof createImageBitmap === 'function') {
          try {
            const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
            media = bmp; isBitmap = true; mw = bmp.width; mh = bmp.height;
          } catch {}
        }
        if (!media) {
          const bUrl = URL.createObjectURL(file);
          try {
            const img = await loadImg(bUrl);
            media = img; url = bUrl; mw = img.naturalWidth; mh = img.naturalHeight;
          } catch {
            URL.revokeObjectURL(bUrl);
            const img = await loadImg(await toDataURL(file));
            media = img; mw = img.naturalWidth; mh = img.naturalHeight;
          }
        }
        clearMedia();
        state.media = media; state.type = 'image'; state.url = url;
        state.isBitmap = isBitmap; state.mw = mw; state.mh = mh;
      }

      setCanvasSize(state.mw, state.mh);
      state.active = true;
      syncLoop(); syncUI(); render();
      setStatus(`Prêt (${state.mw}×${state.mh})`, '#81c995');
    } catch (e) {
      setStatus(e.message || 'Erreur fichier', '#f28b82');
    }
  }

  function makeFakeStream() {
    state.streams += 1;
    syncLoop();
    const stream = canvas.captureStream(30);
    const track = stream.getVideoTracks()[0];
    if (track) {
      try { Object.defineProperty(track, 'label', { value: CAMERA_LABEL, configurable: true }); } catch {}
      const origSettings = track.getSettings?.bind(track);
      track.getSettings = () => ({
        ...(origSettings ? origSettings() : {}),
        width: canvas.width, height: canvas.height, frameRate: 30,
        facingMode: state.facingMode, deviceId: DEVICE_ID,
      });
      if (typeof track.getCapabilities === 'function') {
        const origCaps = track.getCapabilities.bind(track);
        track.getCapabilities = () => ({
          ...(origCaps ? origCaps() : {}),
          width: { min: 2, max: 1280 },
          height: { min: 2, max: 1280 },
          frameRate: { min: 1, max: 30 },
          facingMode: ['user', 'environment'],
          deviceId: DEVICE_ID,
        });
      }
      track.applyConstraints = async () => {};
      const origStop = track.stop.bind(track);
      let stopped = false;
      track.stop = () => {
        if (!stopped) { stopped = true; state.streams = Math.max(0, state.streams - 1); syncLoop(); }
        origStop();
      };
    }
    return stream;
  }

  if (md && origGUM) {
    if (origEnum) {
      md.enumerateDevices = async function () {
        const list = await origEnum();
        if (!state.active) return list;
        const fake = {
          deviceId: DEVICE_ID, kind: 'videoinput', label: CAMERA_LABEL, groupId: 'fakecam-group',
          toJSON() { return { deviceId: DEVICE_ID, kind: 'videoinput', label: CAMERA_LABEL, groupId: 'fakecam-group' }; },
        };
        return [...list.filter((d) => d.kind !== 'videoinput'), fake];
      };
    }
    md.getUserMedia = async function (constraints = {}) {
      if (constraints?.video && state.active && state.media) {
        if (typeof constraints.video === 'object' && constraints.video.facingMode) {
          const fm = constraints.video.facingMode;
          state.facingMode = typeof fm === 'string' ? fm : (fm.exact || fm.ideal || 'user');
        }
        const stream = makeFakeStream();
        if (constraints.audio) {
          try {
            const a = await origGUM({ audio: constraints.audio, video: false });
            a.getAudioTracks().forEach((t) => stream.addTrack(t));
          } catch {}
        }
        return stream;
      }
      return origGUM(constraints);
    };
  }

  const setStatus = (msg, color) => {
    if (ui.status) { ui.status.textContent = msg; ui.status.style.color = color; }
  };

  function syncUI() {
    if (!ui.panel) return;
    ui.panel.classList.toggle('open', state.open);
    ui.toggle.classList.toggle('on', state.active);
    ui.offBtn.style.display = state.active ? 'block' : 'none';
    ui.pauseBtn.style.display = state.type === 'video' ? 'block' : 'none';
    ui.pauseBtn.textContent = state.paused ? '▶ Lire' : '⏸ Pause';
    ui.mirrorBtn.classList.toggle('on', state.mirror);
    ui.rotBtn.textContent = `↻ ${state.rot}°`;
    ui.fitBtn.textContent = state.fit === 'cover' ? 'Remplir' : 'Adapter';
    ui.zoom.value = state.zoom; ui.zoomV.textContent = `${state.zoom.toFixed(2)}x`;
    ui.x.value = state.x; ui.xV.textContent = `${state.x}%`;
    ui.y.value = state.y; ui.yV.textContent = `${state.y}%`;
    render();
  }

  function mountUI() {
    if (!document.documentElement || document.getElementById(HOST_ID)) return;
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'position:fixed;bottom:14px;right:14px;z-index:2147483647;touch-action:none;';
    const shadow = host.attachShadow({ mode: 'closed' });

    const fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.accept = 'image/*,video/*'; fileInput.style.display = 'none';

    const style = document.createElement('style');
    style.textContent = `
      *{box-sizing:border-box;font:12px system-ui,sans-serif}
      .tgl{width:50px;height:50px;border-radius:50%;border:2px solid #334155;background:#1d4ed8;color:#fff;font-size:21px;cursor:pointer;box-shadow:0 6px 18px #0008;touch-action:none}
      .tgl.on{background:#16a34a;border-color:#86efac}
      .pnl{display:none;flex-direction:column;gap:8px;position:fixed;right:12px;bottom:74px;width:min(260px,calc(100vw - 24px));max-height:78vh;overflow-y:auto;background:#141821;color:#fff;padding:11px;border-radius:14px;border:1px solid #334155;box-shadow:0 12px 32px #000a}
      .pnl.open{display:flex}
      .hd{display:flex;justify-content:space-between;align-items:center;font-weight:700}
      canvas{width:100%;max-height:170px;background:#000;border-radius:8px;border:1px solid #2d3748;touch-action:none;cursor:grab;display:block}
      .row{display:flex;gap:6px}.row>*{flex:1}
      button{padding:7px;border:0;border-radius:8px;background:#263042;color:#fff;font-weight:600;cursor:pointer}
      .pri{background:#2563eb}.on{background:#16a34a}.rst{background:#5f2120}
      label{display:flex;flex-direction:column;gap:3px;color:#cbd5e1}
      .val{color:#86efac;float:right;font-weight:700}
      input[type=range]{width:100%;accent-color:#3b82f6;margin:0}
    `;

    const pnl = document.createElement('div');
    pnl.className = 'pnl';
    pnl.innerHTML = `
      <div class="hd"><span>📷 FakeCam v3.0</span><span id="st" style="color:#f28b82">Inactif</span></div>
      <canvas id="pv" width="240" height="160" title="Glisser X/Y · Pincer/Molette Zoom"></canvas>
      <button class="pri" id="pick">📁 Photo / Vidéo</button>
      <div class="row">
        <button id="mir">↔ Miroir</button>
        <button id="rot">↻ 0°</button>
        <button id="fit">Adapter</button>
      </div>
      <button id="pause" style="display:none">⏸ Pause</button>
      <label><div>Zoom <span class="val" id="zv">1.00x</span></div><input type="range" id="z" min="0.2" max="4" step="0.05" value="1"></label>
      <label><div>Position X <span class="val" id="xv">0%</span></div><input type="range" id="x" min="-100" max="100" value="0"></label>
      <label><div>Position Y <span class="val" id="yv">0%</span></div><input type="range" id="y" min="-100" max="100" value="0"></label>
      <div class="row"><button class="rst" id="rst">⟲ Reset</button><button class="rst" id="off" style="display:none">Désactiver</button></div>
    `;

    const tgl = document.createElement('button');
    tgl.className = 'tgl'; tgl.textContent = '📷';

    const $ = (id) => pnl.querySelector('#' + id);
    Object.assign(ui, {
      panel: pnl, toggle: tgl, pv: $('pv'), status: $('st'), mirrorBtn: $('mir'), rotBtn: $('rot'),
      fitBtn: $('fit'), pauseBtn: $('pause'), zoom: $('z'), zoomV: $('zv'),
      x: $('x'), xV: $('xv'), y: $('y'), yV: $('yv'), offBtn: $('off'),
    });
    pvCtx = ui.pv.getContext('2d');

    // Bouton flottant déplaçable (tactile + souris)
    let drag = null;
    tgl.onpointerdown = (e) => {
      const r = host.getBoundingClientRect();
      drag = { sx: e.clientX, sy: e.clientY, l: r.left, t: r.top, moved: false };
      tgl.setPointerCapture(e.pointerId);
    };
    tgl.onpointermove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      host.style.right = host.style.bottom = 'auto';
      host.style.left = `${clamp(drag.l + dx, 4, win.innerWidth - 54)}px`;
      host.style.top = `${clamp(drag.t + dy, 4, win.innerHeight - 54)}px`;
    };
    tgl.onpointerup = tgl.onpointercancel = () => {
      if (!drag) return;
      const wasDrag = drag.moved; drag = null;
      if (!wasDrag) { state.open = !state.open; syncLoop(); syncUI(); }
    };

    // Glisser X/Y & pincer/molette Zoom directement sur l'aperçu
    const pts = new Map();
    let prevDist = null;
    ui.pv.onpointerdown = (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      ui.pv.setPointerCapture(e.pointerId);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        prevDist = Math.hypot(b.x - a.x, b.y - a.y);
      }
    };
    ui.pv.onpointermove = (e) => {
      const p = pts.get(e.pointerId); if (!p) return;
      const c = { x: e.clientX, y: e.clientY }; pts.set(e.pointerId, c);
      if (pts.size === 1) {
        const r = ui.pv.getBoundingClientRect();
        state.x = clamp(Math.round(state.x + ((c.x - p.x) / r.width) * 100), -100, 100);
        state.y = clamp(Math.round(state.y + ((c.y - p.y) / r.height) * 100), -100, 100);
        syncUI();
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (prevDist && d > 5) {
          state.zoom = clamp(Math.round(state.zoom * (d / prevDist) * 100) / 100, 0.2, 4);
          syncUI();
        }
        prevDist = d;
      }
    };
    ui.pv.onpointerup = ui.pv.onpointercancel = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) prevDist = null;
    };
    ui.pv.addEventListener('wheel', (e) => {
      e.preventDefault();
      state.zoom = clamp(Math.round((state.zoom + (e.deltaY < 0 ? 0.05 : -0.05)) * 100) / 100, 0.2, 4);
      syncUI();
    }, { passive: false });

    $('pick').onclick = () => { fileInput.value = ''; fileInput.click(); };
    fileInput.onchange = (e) => loadFile(e.target.files?.[0]);
    ui.mirrorBtn.onclick = () => { state.mirror = !state.mirror; syncUI(); };
    ui.rotBtn.onclick = () => {
      state.rot = (state.rot + 90) % 360;
      if (state.media) setCanvasSize(state.mw, state.mh);
      syncUI();
    };
    ui.fitBtn.onclick = () => { state.fit = state.fit === 'cover' ? 'contain' : 'cover'; syncUI(); };
    ui.pauseBtn.onclick = () => {
      if (state.type !== 'video' || !state.media) return;
      state.paused = !state.paused;
      state.paused ? state.media.pause() : state.media.play().catch(() => {});
      syncUI();
    };
    ui.zoom.oninput = (e) => { state.zoom = parseFloat(e.target.value); syncUI(); };
    ui.x.oninput = (e) => { state.x = Number(e.target.value); syncUI(); };
    ui.y.oninput = (e) => { state.y = Number(e.target.value); syncUI(); };
    $('rst').onclick = () => {
      state.zoom = 1; state.x = 0; state.y = 0; state.rot = 0; state.mirror = false; state.fit = 'contain';
      if (state.media) setCanvasSize(state.mw, state.mh);
      syncUI();
    };
    $('off').onclick = () => {
      state.active = false;
      clearMedia();
      syncLoop(); syncUI();
      setStatus('Inactif', '#f28b82');
    };

    shadow.append(style, fileInput, pnl, tgl);
    document.documentElement.appendChild(host);
    syncUI();
  }

  if (document.documentElement) mountUI();
  else {
    const obs = new MutationObserver(() => {
      if (document.documentElement) { mountUI(); obs.disconnect(); }
    });
    obs.observe(document, { childList: true });
  }
})();
