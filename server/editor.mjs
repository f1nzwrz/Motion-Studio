// Pratinjau langsung untuk tab Edit: scene dikompilasi dengan esbuild lalu diputar di browser memakai @remotion/player.
// Render akhir tetap lewat Remotion (renderMedia), jadi hasil video memakai kode yang sama persis.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const DIM = {landscape: [1920, 1080], portrait: [1080, 1920]};

// Titik masuk bundle. __scene__ diganti kode scene dari editor, FONTS diisi dari src/generated/fonts.json.
const ENTRY = `
import * as React from 'react';
import {createRoot} from 'react-dom/client';
import {Player} from '@remotion/player';
import Scene from '__scene__';
const FONTS = __FONTS__;
const loadFonts = () => (window.__msFonts ||= Promise.all(FONTS.flatMap(({family, file, alias}) =>
  [family, ...(alias ? [alias] : [])].map((name) =>
    new FontFace(name, 'url("/fonts/' + encodeURI(file) + '")').load().then((f) => document.fonts.add(f)).catch(() => {})))));
window.MS = {
  frame: () => (window.__msRef && window.__msRef.current ? window.__msRef.current.getCurrentFrame() : 0),
  async mount(el, cfg) {
    await loadFonts();
    if (window.__msRoot) { try { window.__msRoot.unmount(); } catch (e) {} }
    el.textContent = '';
    const host = document.createElement('div');
    host.style.cssText = 'width:100%;height:100%;display:flex;align-items:center;justify-content:center';
    el.appendChild(host);
    const fps = cfg.fps, frames = Math.max(1, Math.round(cfg.durationSec * fps));
    const ref = React.createRef();
    window.__msRef = ref;
    window.__msRoot = createRoot(host);
    window.__msRoot.render(React.createElement(Player, {
      ref, component: Scene, inputProps: {fps, durationSec: cfg.durationSec, transparent: !!cfg.transparent},
      durationInFrames: frames, fps, compositionWidth: cfg.dim[0], compositionHeight: cfg.dim[1],
      controls: true, loop: true, clickToPlay: true, spaceKeyToPlayOrPause: true, showVolumeControls: false, allowFullscreen: false,
      initialFrame: Math.max(0, Math.min(frames - 1, cfg.frame || 0)),
      style: {width: '100%'},
      errorFallback: ({error}) => React.createElement('div', {style: {color: '#ff8a80', font: '13px system-ui', padding: 16, whiteSpace: 'pre-wrap'}}, 'Scene error: ' + (error && error.message)),
      onError: (e) => parent.postMessage({type: 'ms-error', message: String((e && e.message) || e)}, '*'),
    }));
  },
};
`;

const FRAME_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}#r{width:100%;height:100%}</style></head>
<body><div id="r"></div>
<script>
var process = window.process || {env: {NODE_ENV: 'production'}};
const send = (m) => parent.postMessage(m, '*');
window.addEventListener('error', (e) => send({type: 'ms-error', message: e.message}));
window.addEventListener('message', (e) => {
  const m = e.data;
  if (e.origin !== location.origin || !m || m.type !== 'ms-load') return;
  let frame = 0;
  try { frame = window.MS ? window.MS.frame() : 0; } catch (err) {}
  document.querySelectorAll('script[data-ms]').forEach((s) => s.remove());
  const s = document.createElement('script');
  s.dataset.ms = '1';
  s.src = m.url;
  s.onload = () => window.MS.mount(document.getElementById('r'), Object.assign({}, m.cfg, {frame: m.keep ? frame : 0}))
    .then(() => send({type: 'ms-ready'}), (err) => send({type: 'ms-error', message: String((err && err.message) || err)}));
  s.onerror = () => send({type: 'ms-error', message: 'Bundel pratinjau gagal dimuat.'});
  document.body.appendChild(s);
});
send({type: 'ms-hello'});
</script></body></html>`;

const pkgVersion = async (root, name) => {
  try { return JSON.parse(await fs.readFile(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version; } catch { return ''; }
};

export function registerEditor(app, {root}) {
  const bundles = new Map();
  let seq = 0;

  app.get('/api/editor/status', async (_req, res) => {
    const missing = [];
    for (const n of ['esbuild', '@remotion/player', 'react-dom']) if (!(await pkgVersion(root, n))) missing.push(n);
    const remotion = await pkgVersion(root, 'remotion');
    const cmd = [];
    if (missing.includes('@remotion/player')) cmd.push(`@remotion/player${remotion ? '@' + remotion : ''}`);
    if (missing.includes('esbuild')) cmd.push('esbuild');
    if (missing.includes('react-dom')) cmd.push('react-dom');
    res.json({ready: missing.length === 0, missing, remotion, hint: cmd.length ? `npm install --save-exact ${cmd.join(' ')}` : ''});
  });

  app.post('/api/editor/build', async (req, res) => {
    try {
      const b = req.body || {};
      if (typeof b.code !== 'string' || !b.code.trim()) return res.status(400).json({error: 'Kode scene kosong.'});
      let esbuild;
      // dicari dari folder proyek, bukan dari lokasi file ini
      try { esbuild = await import(pathToFileURL(createRequire(path.join(root, 'package.json')).resolve('esbuild')).href); } catch { return res.status(400).json({error: 'Paket esbuild tidak ditemukan. Jalankan: npm install esbuild'}); }
      const dim = DIM[b.ratio] || DIM.landscape;
      const fps = Math.min(120, Math.max(1, Number(b.fps) || 30));
      const durationSec = Math.min(600, Math.max(0.1, Number(b.durationSec) || 5));
      let fonts = [];
      try { fonts = JSON.parse(await fs.readFile(path.join(root, 'src/generated/fonts.json'), 'utf8')); } catch { /* belum ada font kustom */ }
      const result = await esbuild.build({
        stdin: {contents: ENTRY.replace('__FONTS__', JSON.stringify(fonts)), resolveDir: root, sourcefile: 'editor-entry.js', loader: 'js'},
        bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2020', jsx: 'automatic', logLevel: 'silent',
        absWorkingDir: root, define: {'process.env.NODE_ENV': '"production"'},
        plugins: [{
          name: 'scene',
          setup(build) {
            build.onResolve({filter: /^__scene__$/}, () => ({path: 'Scene.jsx', namespace: 'scene'}));
            build.onLoad({filter: /.*/, namespace: 'scene'}, () => ({contents: b.code, loader: 'jsx', resolveDir: root}));
          },
        }],
      });
      const id = ++seq;
      bundles.set(id, result.outputFiles[0].text);
      for (const k of [...bundles.keys()]) if (k < id - 2) bundles.delete(k);
      res.json({url: `/editor/bundle.js?v=${id}`, cfg: {dim, fps, durationSec, transparent: b.transparent === true}});
    } catch (e) {
      const first = e && e.errors && e.errors[0];
      const msg = first ? `Kode scene tidak bisa dikompilasi${first.location ? ` (baris ${first.location.line})` : ''}: ${first.text}` : (e && e.message) || String(e);
      res.status(400).json({error: msg});
    }
  });

  app.get('/editor/bundle.js', (req, res) => {
    const js = bundles.get(Number(req.query && req.query.v));
    if (!js) { res.statusCode = 404; return res.end('bundel tidak ada'); }
    res.setHeader('content-type', 'text/javascript; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(js);
  });

  app.get('/editor/frame.html', (_req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(FRAME_HTML);
  });
}
