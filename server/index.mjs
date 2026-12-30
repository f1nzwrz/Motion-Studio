import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {renderMedia, renderStill, selectComposition} from '@remotion/renderer';
import {createFontStore, fontNote, fontCheck} from './fonts.mjs';
import {registerMetadata} from './metadata.mjs';
import {registerEditor} from './editor.mjs';
import {registerDoctor, analyze, loadEsbuild} from './doctor.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scenePath = path.join(root, 'src/generated/Scene.jsx');
const outDir = path.join(root, 'out');
await fs.mkdir(outDir, {recursive: true});

// Font kustom: file di public/fonts, daftarnya ditulis ke src/generated/fonts.json
const fonts = createFontStore(root);
await fonts.syncFonts();

// Opsi browser: Chrome sendiri (BROWSER_EXECUTABLE) dan mode GL.
// Scene 3D (three.js) memakai WebGL, jadi defaultnya 'angle' (memakai GPU). Kalau 3D tampil kosong atau crash,
// jalankan app dengan REMOTION_GL=swangle (software, lebih lambat tapi aman).
const browserFor = (uses3d) => {
  const gl = process.env.REMOTION_GL || (uses3d ? 'angle' : null);
  return {
    ...(process.env.BROWSER_EXECUTABLE ? {browserExecutable: process.env.BROWSER_EXECUTABLE} : {}),
    ...(gl ? {chromiumOptions: {gl}} : {}),
  };
};
const cores = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
const uses3dIn = (code) => /@remotion\/three|@react-three\/fiber|from\s+['"]three(\/|['"])/.test(code);

// Kanvas 1920x1080 (16:9) atau 1080x1920 (9:16) -> skala output.
// Skala yang sama berlaku untuk keduanya: 1080 = x1, 2K = x1,333 (2560x1440 atau 1440x2560), 4K = x2 (3840x2160 atau 2160x3840).
const SIZES = {'1080': 1, '2k': 2560 / 1920, '4k': 2};
const RATIOS = {
  landscape: {w: 1920, h: 1080, label: '16:9', tag: '16x9'},
  portrait: {w: 1080, h: 1920, label: '9:16', tag: '9x16'},
};
const ratioOf = (b) => (b && b.ratio === 'portrait' ? 'portrait' : 'landscape');

const FORMATS = {
  mp4: {codec: 'h264', ext: 'mp4', opts: {crf: 16}},
  h265: {codec: 'h265', ext: 'mp4', opts: {crf: 20}},
  mov: {codec: 'prores', ext: 'mov', opts: {proResProfile: 'hq'}},
  'mov-alpha': {codec: 'prores', ext: 'mov', opts: {proResProfile: '4444', pixelFormat: 'yuva444p10le', imageFormat: 'png'}},
  webm: {codec: 'vp9', ext: 'webm', opts: {}},
  'webm-alpha': {codec: 'vp9', ext: 'webm', opts: {crf: 18, pixelFormat: 'yuva420p', imageFormat: 'png'}},
};
// Hanya format ini yang bisa menyimpan transparansi (MP4/H.264 tidak bisa)
const ALPHA_FORMATS = new Set(['mov-alpha', 'webm-alpha']);

// Kualitas render. Remotion memotret setiap frame lalu menyusunnya jadi video.
// Bawaan Remotion: frame JPEG kualitas 80 (lossy) dan warna bt601. Itu membuat hasil terlihat kabur,
// bergaris di gradasi gelap, dan warnanya sedikit meleset dibanding preview (preview selalu PNG).
//   fast = perilaku lama (tercepat, untuk draf)
//   high = frame PNG tanpa kompresi + warna bt709 + preset x264 slow
//   max  = high + preset x264 slower + CRF lebih rendah (file lebih besar, render paling lama)
const QUALITY_LEVELS = new Set(['fast', 'high', 'max']);
const CRF_BY_QUALITY = {h264: {high: 16, max: 14}, h265: {high: 20, max: 18}, vp9: {high: 20, max: 15}};
function qualityOpts(codec, alpha, level) {
  if (level === 'fast') return {};
  const o = {};
  if (!alpha) o.imageFormat = 'png'; // format transparan sudah memakai PNG
  if (!alpha && (codec === 'h264' || codec === 'h265')) o.colorSpace = 'bt709';
  if (codec === 'h264') o.x264Preset = level === 'max' ? 'slower' : 'slow';
  if (!alpha && CRF_BY_QUALITY[codec]) o.crf = CRF_BY_QUALITY[codec][level];
  return o;
}

// Baca kanal alfa dari PNG 8-bit RGBA tanpa library tambahan.
// Hasil: bagian piksel transparan penuh, semi-transparan (tepi lembut), dan solid.
function pngAlpha(buf) {
  let pos = 8, w = 0, h = 0, depth = 0, ctype = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (ctype !== 6 || depth !== 8) return {width: w, height: h, hasAlpha: false, transparent: 0, partial: 0, solid: 1};
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * 4;
  let prev = Buffer.alloc(stride);
  let cur = Buffer.alloc(stride);
  let t = 0, p = 0, o = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? cur[i - 4] : 0;
      const b = prev[i];
      const c = i >= 4 ? prev[i - 4] : 0;
      let x = src[i];
      if (f === 1) x += a;
      else if (f === 2) x += b;
      else if (f === 3) x += (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        x += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = x & 255;
    }
    for (let i = 3; i < stride; i += 4) {
      const al = cur[i];
      if (al === 0) t++; else if (al === 255) o++; else p++;
    }
    [prev, cur] = [cur, prev];
  }
  const n = w * h;
  return {width: w, height: h, hasAlpha: true, transparent: t / n, partial: p / n, solid: o / n};
}

const systemFor = (ratio) => `Kamu adalah motion designer & programmer Remotion senior.
Tulis SATU file React (JSX) untuk Remotion yang membuat motion graphic sesuai permintaan.
Aturan wajib:
- Output HANYA kode, tanpa penjelasan dan tanpa markdown.
- export default function Scene({transparent}) { ... }
- Import hanya dari 'react' dan 'remotion' (AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig, interpolate, spring, Easing, random).
${ratio === 'portrait'
  ? `- Kanvas VERTIKAL 9:16: lebar 1080 px, tinggi 1920 px. Semua ukuran dalam px untuk kanvas itu. Susun komposisi ke bawah: objek utama di tengah atas, ruang kosong di atas dan di bawah, teks minimal 120 px dari tepi kiri dan kanan dan 250 px dari tepi atas dan bawah. Jangan menulis 1920 sebagai lebar. Baris pertama kode: // CANVAS: 1080x1920`
  : `- Kanvas 1920x1080 px (16:9). Semua ukuran dalam px untuk kanvas itu. Baris pertama kode: // CANVAS: 1920x1080`}
- Timing dalam detik: const t = frame / fps. Pakai durationInFrames dari useVideoConfig() agar animasi pas di durasi yang diminta.
- Animasi hanya dari useCurrentFrame/interpolate/spring. Dilarang CSS transition, CSS animation, setTimeout, Math.random (pakai random('seed')).
- Tanpa gambar/aset eksternal dan tanpa fetch. Pakai SVG, div, dan font sistem.
- Jika transparent === true, jangan beri background apa pun pada AbsoluteFill terluar.
- Kualitas: easing halus, hierarki visual jelas, palet warna terbatas, ada transisi masuk dan keluar.`;


// Ukuran PNG dari header IHDR
function pngSize(buf) {
  return buf.length > 24 && buf.toString('ascii', 12, 16) === 'IHDR' ? {w: buf.readUInt32BE(16), h: buf.readUInt32BE(20)} : null;
}

// Kanvas yang ditulis scene: baris "// CANVAS: 1080x1920" (prompt v11), atau viewBox besar pada svg.
// Hasil: 'portrait', 'landscape', atau null kalau scene tidak menyebut kanvasnya.
function detectCanvas(code) {
  const c = code.match(/\/\/\s*CANVAS\s*:\s*(\d{3,5})\s*[x\u00d7]\s*(\d{3,5})/i);
  const sizes = c ? [[+c[1], +c[2]]] : [...code.matchAll(/viewBox\s*=\s*["']0 0 (\d{3,5}) (\d{3,5})["']/g)].map((m) => [+m[1], +m[2]]).filter(([w, h]) => Math.max(w, h) >= 1000);
  const kinds = new Set(sizes.map(([w, h]) => (h > w ? 'portrait' : w > h ? 'landscape' : 'square')));
  return kinds.size === 1 && !kinds.has('square') ? [...kinds][0] : null;
}

// Peringatan sebelum preview atau render: rasio tidak cocok dengan kanvas scene, dan nama font yang tidak ketemu
function sceneWarnings(code, ratio, installedFonts) {
  const w = [];
  const canvas = detectCanvas(code);
  const want = RATIOS[ratio];
  if (canvas && canvas !== ratio) {
    const has = RATIOS[canvas];
    w.push(`Scene ini ditulis untuk kanvas ${has.label} (${has.w}×${has.h}), tetapi rasio ${want.label} dipilih. Isinya akan terpotong atau menyisakan ruang kosong. ${canvas === 'landscape' ? 'Untuk video vertikal, buat ulang scene dengan master prompt v11 dan tulis "vertical 9:16" di perintah.' : 'Pilih rasio 16:9, atau buat ulang scene untuk 16:9.'}`);
  } else if (!canvas && ratio === 'portrait') {
    w.push('Scene ini tidak punya penanda "// CANVAS: 1080x1920", jadi kemungkinan ditulis untuk 16:9 dan akan terpotong di 9:16. Lihat preview dulu sebelum render.');
  }
  w.push(...fontCheck(code, installedFonts));
  return w;
}

// Cek kode sebelum menimpa Scene.jsx, supaya kode rusak tidak merusak scene yang masih jalan
const BASE_IMPORTS = new Set(['react', 'react/jsx-runtime', 'remotion']);
const pkgOf = (m) => (m.startsWith('@') ? m.split('/').slice(0, 2).join('/') : m.split('/')[0]);
const installed = (name) => fs.access(path.join(root, 'node_modules', name)).then(() => true, () => false);
async function checkScene(code) {
  // kesalahan kode ditunjuk per baris sebelum render, supaya tidak menunggu pesan panjang dari Remotion
  const bad = process.env.CODE_CHECK === 'off' ? [] : (await analyze(code, await loadEsbuild(root))).filter((i) => i.level === 'error' && i.line !== 0); // CODE_CHECK=off mematikan gerbang ini
  if (bad.length) {
    throw new Error(`Kode punya ${bad.length} kesalahan:\n` + bad.slice(0, 3).map((i) => `• Baris ${i.line}: ${i.message}`).join('\n') + (bad.length > 3 ? `\n• dan ${bad.length - 3} lainnya` : '') + '\nKlik "Periksa kode" di tab Kode untuk perbaikan otomatis.');
  }
  if (code.includes('```')) throw new Error('Kode masih mengandung tanda ``` (pagar markdown). Salin hanya isi code block.');
  const mods = [...new Set([...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]))];
  const missing = [];
  for (const m of mods) {
    if (BASE_IMPORTS.has(m) || m.startsWith('.')) continue;
    if (!(await installed(pkgOf(m)))) missing.push(pkgOf(m));
  }
  if (missing.length) {
    const list = [...new Set(missing)];
    let hint = '';
    if (list.some((m) => ['three', '@react-three/fiber', '@remotion/three'].includes(m))) {
      let v = '';
      try { v = '@' + JSON.parse(await fs.readFile(path.join(root, 'node_modules/remotion/package.json'), 'utf8')).version; } catch { /* versi tidak terbaca */ }
      hint = `\nUntuk scene 3D, hentikan app lalu jalankan: npm install --save-exact three @react-three/fiber @remotion/three${v}`;
    }
    throw new Error(`Kode memakai paket yang belum terpasang: ${list.join(', ')}.${hint}`);
  }
  if (/export\s+default|as\s+default/.test(code)) return {code};
  const m = code.match(/\b(?:function|const)\s+(Scene)\b/) || code.match(/export\s+(?:function|const)\s+([A-Z]\w*)/);
  if (m) return {code: `${code}\n\nexport default ${m[1]};`, notice: 'Kode tidak punya "export default". Sudah diperbaiki otomatis.'};
  const lines = code.split('\n');
  const tail = (lines.filter((l) => l.trim()).pop() || '').trim().slice(0, 60);
  throw new Error(
    `Kode harus punya: export default function Scene({transparent = false}) { ... }\n` +
    `Yang diterima: ${lines.length} baris, baris terakhir: "${tail}".\n` +
    `Kemungkinan kode terpotong saat disalin. Gunakan tombol "Buka file .jsx" atau salin sampai baris paling akhir.`
  );
}

// Nama file render dari tema di baris pertama scene: "// Scene.jsx | pixel glitch block fill | APP SETTINGS: ..." -> pixel-glitch-block-fill
function sceneSlug(code) {
  const m = code.match(/^\s*\/\/\s*Scene\.jsx\s*\|\s*([^|\n]+)/i);
  if (!m) return '';
  let s = '';
  for (const w of m[1].toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    if (s && (s + '-' + w).length > 60) break;
    s = s ? s + '-' + w : w;
  }
  return s;
}
const exists = (p) => fs.access(p).then(() => true, () => false);

const app = express();
app.use(express.json({limit: '2mb'}));
app.use('/out', express.static(outDir));
app.use(express.static(path.join(root, 'public')));
registerMetadata(app, {root, outDir}); // tab Metadata (CSV microstock)
registerEditor(app, {root}); // tab Edit: pratinjau langsung dan editor parameter
registerDoctor(app, {root}); // tombol Periksa kode: cari dan perbaiki kesalahan kode tanpa AI

const ok = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    res.status(500).json({error: e.message});
  }
};

app.get('/api/code', ok(async (_req, res) => {
  const code = await fs.readFile(scenePath, 'utf8');
  res.json({code, canvas: detectCanvas(code)});
}));

// Dua mode: {prompt} -> minta AI, atau {code} -> simpan kode tempelan manual
app.post('/api/generate', ok(async (req, res) => {
  let code = req.body.code;
  if (!code) {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('ANTHROPIC_API_KEY belum diatur. Atau tempel kode manual lalu klik "Simpan kode".');
    const openai = process.env.API_FORMAT === 'openai';
    const base = process.env.API_BASE || 'https://api.anthropic.com';
    const model = process.env.MODEL || 'claude-sonnet-5-5';
    const sys = systemFor(ratioOf(req.body)) + fontNote(await fonts.listFonts());
    const user = `${req.body.prompt}\n\nDurasi ${req.body.durationSec} detik, ${req.body.fps} fps.`;
    if (openai) {
      const rs = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {'content-type': 'application/json', authorization: `Bearer ${key}`},
        body: JSON.stringify({model, max_tokens: Number(process.env.MAX_TOKENS) || 32000, stream: true, ...(process.env.NO_THINK ? {thinking: {type: 'disabled'}} : {}), messages: [{role: 'system', content: sys}, {role: 'user', content: user}]}),
      });
      if (!rs.ok) {
        const t = await rs.text();
        let m; try { m = JSON.parse(t).error?.message; } catch {}
        throw new Error(m || `HTTP ${rs.status} dari ${base}: ${t.slice(0, 200)}`);
      }
      const dec = new TextDecoder();
      let buf = '', out = '', all = '', reason = 0, fin = '';
      const eat = (ln) => {
        if (!ln.startsWith('data:')) return;
        const p = ln.slice(5).trim();
        if (!p || p === '[DONE]') return;
        try {
          const c = JSON.parse(p).choices?.[0];
          out += c?.delta?.content || '';
          reason += (c?.delta?.reasoning_content || c?.delta?.reasoning || '').length;
          if (c?.finish_reason) fin = c.finish_reason;
        } catch {}
      };
      for await (const chunk of rs.body) {
        const s = dec.decode(chunk, {stream: true});
        if (all.length < 4000000) all += s;
        buf += s;
        const lines = buf.split('\n');
        buf = lines.pop();
        lines.forEach(eat);
      }
      eat(buf);
      if (!out.trim()) {
        // Mungkin balasan JSON biasa (bukan stream)
        try { out = JSON.parse(all).choices?.[0]?.message?.content || ''; } catch {}
      }
      if (!out.trim()) {
        throw new Error(`Balasan kosong dari model (finish: ${fin || '-'}, teks reasoning: ${reason} karakter). Awal balasan server: ${all.slice(0, 300)}`);
      }
      code = out;
    } else {
      const r = await fetch(`${base}/v1/messages`, {
        method: 'POST',
        headers: {'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01'},
        body: JSON.stringify({model, max_tokens: 8000, system: sys, messages: [{role: 'user', content: user}]}),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || 'Gagal memanggil API');
      code = d.content.map((b) => b.text || '').join('');
    }
  }
  code = code.replace(/^```[a-z]*\n?|\n?```\s*$/g, '').trim();
  const checked = await checkScene(code);
  await fs.writeFile(scenePath, checked.code + '\n');
  res.json({
    code: checked.code,
    notice: checked.notice,
    canvas: detectCanvas(checked.code),
    warnings: sceneWarnings(checked.code, ratioOf(req.body), await fonts.listFonts()),
  });
}));

// Font kustom: daftar, tambah (.zip dari dafont atau .ttf/.otf/.woff/.woff2), hapus
app.get('/api/fonts', ok(async (_req, res) => res.json({fonts: await fonts.syncFonts()})));
app.post('/api/fonts', express.raw({type: () => true, limit: '60mb'}), ok(async (req, res) => {
  res.json(await fonts.addUpload(req.query.name, req.body));
}));
app.delete('/api/fonts', ok(async (req, res) => res.json({fonts: await fonts.removeFont(req.query.file)})));

const propsFrom = (b) => ({
  fps: Number(b.fps) || 30,
  durationSec: Number(b.durationSec) || 5,
  transparent: b.transparent === true || ALPHA_FORMATS.has(b.format),
});

async function prepare(b) {
  const ratio = ratioOf(b);
  const dim = RATIOS[ratio];
  // Daftar font disinkronkan lagi tiap kali: font yang disalin manual ke public/fonts ikut terbaca tanpa restart
  const installedFonts = await fonts.syncFonts();
  // src/entry.js memuat font kustom (src/fonts.js) lebih dulu, lalu src/index.js seperti biasa
  const serveUrl = await bundle({entryPoint: path.join(root, 'src/entry.js'), publicDir: path.join(root, 'public')});
  const inputProps = propsFrom(b);
  const code = await fs.readFile(scenePath, 'utf8');
  const uses3d = uses3dIn(code);
  const bro = browserFor(uses3d);
  const resolved = await selectComposition({serveUrl, id: 'Main', inputProps, ...bro});
  // Ukuran kanvas ditentukan pilihan rasio di app: Remotion memakai width/height objek ini untuk viewport dan frame,
  // jadi useVideoConfig() di dalam scene juga menerima 1920x1080 atau 1080x1920. Skala 2K/4K tetap dikalikan setelahnya.
  const composition = {...resolved, width: dim.w, height: dim.h};
  return {serveUrl, inputProps, composition, bro, uses3d, ratio, dim, warnings: sceneWarnings(code, ratio, installedFonts)};
}

// Periksa 8 frame yang tersebar di seluruh durasi: apakah scene benar-benar tanpa background?
async function checkAlpha({serveUrl, composition, inputProps, bro}) {
  const n = 8;
  const last = composition.durationInFrames - 1;
  const samples = [];
  for (let i = 0; i < n; i++) {
    const frame = Math.round((last * (i + 0.5)) / n);
    const file = path.join(outDir, `.alpha-check-${i}.png`);
    await renderStill({composition, serveUrl, inputProps, frame, scale: 0.25, imageFormat: 'png', output: file, ...bro});
    const stat = pngAlpha(await fs.readFile(file));
    await fs.rm(file, {force: true});
    samples.push({second: Math.round((frame / inputProps.fps) * 10) / 10, transparent: stat.hasAlpha ? stat.transparent : 0, partial: stat.partial});
  }
  const opaque = samples.filter((s) => s.transparent < 0.005);
  const empty = samples.filter((s) => s.transparent > 0.999);
  if (opaque.length === samples.length) {
    throw new Error('Scene ini tidak transparan: di semua frame yang diperiksa seluruh layar tertutup (background, wipe, atau overlay penuh). Minta AI membuat scene yang menghormati prop transparent (mode ALPHA), lalu coba lagi.');
  }
  if (empty.length === samples.length) throw new Error('Semua frame yang diperiksa kosong. Scene tidak menggambar apa pun saat mode transparan.');
  const warnings = [];
  if (opaque.length) warnings.push(`Layar tertutup penuh (tidak transparan) pada detik: ${opaque.map((s) => s.second).join(', ')}. Biasanya transisi atau overlay layar penuh.`);
  if (empty.length >= 3) warnings.push(`Frame kosong pada detik: ${empty.map((s) => s.second).join(', ')}.`);
  const avg = samples.reduce((a, s) => a + s.transparent, 0) / samples.length;
  return {average: avg, samples, warnings};
}

// Preview 1 frame (cepat, setengah resolusi)
app.post('/api/preview', ok(async (req, res) => {
  const {serveUrl, inputProps, composition, bro, dim, ratio, warnings} = await prepare(req.body);
  const frame = Math.min(composition.durationInFrames - 1, Math.round((Number(req.body.second) || 0) * inputProps.fps));
  const file = path.join(outDir, 'preview.png');
  await renderStill({composition, serveUrl, inputProps, frame, scale: 0.5, imageFormat: 'png', output: file, ...bro});
  const png = await fs.readFile(file);
  const stats = inputProps.transparent ? pngAlpha(png) : null;
  // Pastikan Remotion benar-benar memakai ukuran dari pilihan rasio
  const got = pngSize(png);
  const want = {w: Math.round(dim.w * 0.5), h: Math.round(dim.h * 0.5)};
  if (got && (got.w !== want.w || got.h !== want.h)) {
    warnings.push(`Ukuran frame preview ${got.w}×${got.h}, seharusnya ${want.w}×${want.h} untuk ${RATIOS[ratio].label}. Remotion tidak menerapkan ukuran dari app. Buka src/Root.jsx dan kirim isinya supaya bisa disesuaikan (calculateMetadata perlu mengembalikan width dan height).`);
  }
  res.json({url: `/out/preview.png?t=${Date.now()}`, stats, warnings, size: got});
}));

let job = {status: 'idle'};
app.get('/api/job', (_req, res) => res.json(job));

app.post('/api/render', (req, res) => {
  if (job.status === 'rendering') return res.status(409).json({error: 'Render sebelumnya masih berjalan.'});
  const f = FORMATS[req.body.format] || FORMATS.mp4;
  const wantsAlpha = req.body.transparent === true || ALPHA_FORMATS.has(req.body.format);
  if (wantsAlpha && !ALPHA_FORMATS.has(req.body.format)) {
    return res.status(400).json({error: 'Format ini tidak bisa menyimpan transparansi. Pilih MOV ProRes 4444 atau WebM VP9 (transparan).'});
  }
  const size = SIZES[req.body.size] ? req.body.size : '1080';
  const ratio = ratioOf(req.body);

  // Bitrate manual (Mbps). Kosong = otomatis (CRF). Tidak berlaku untuk ProRes.
  const mbps = Number(req.body.bitrate);
  const useBitrate = mbps >= 1 && mbps <= 500 && ['h264', 'h265', 'vp9'].includes(f.codec);
  const quality = QUALITY_LEVELS.has(req.body.quality) ? req.body.quality : 'high';
  const opts = {...f.opts, ...qualityOpts(f.codec, ALPHA_FORMATS.has(req.body.format), quality)};
  if (useBitrate) {
    delete opts.crf; // CRF dan bitrate tidak boleh dipakai bersamaan
    opts.videoBitrate = `${Math.round(mbps * 1000)}K`;
  }

  const tag = (useBitrate ? `-${mbps}mbps` : '') + `-${quality}`;
  const suffix = `-${size}-${RATIOS[ratio].tag}-${Number(req.body.fps) || 30}fps${tag}${wantsAlpha ? '-alpha' : ''}.${f.ext}`;
  let name = '';
  job = {status: 'rendering', stage: 'Menyiapkan kode...', progress: 0};
  res.json({ok: true});

  (async () => {
    try {
      // Nama file dari tema scene; kalau tidak ada tema, pakai motion-<waktu>. Nama yang sudah ada diberi -2, -3, dst.
      const base = sceneSlug(await fs.readFile(scenePath, 'utf8')) || `motion-${Date.now()}`;
      name = base + suffix;
      for (let n = 2; await exists(path.join(outDir, name)); n++) name = `${base}-${n}${suffix}`;
      const {serveUrl, inputProps, composition, bro, uses3d, warnings} = await prepare(req.body);
      job.warnings = warnings;
      let report = null;
      if (inputProps.transparent) {
        job.stage = 'Memeriksa transparansi...';
        report = await checkAlpha({serveUrl, composition, inputProps, bro});
      }
      job.stage = 'Merender frame...';
      await renderMedia({
        composition, serveUrl, inputProps, ...bro,
        concurrency: process.env.REMOTION_CONCURRENCY ? Number(process.env.REMOTION_CONCURRENCY) : uses3d ? Math.max(1, Math.min(2, cores)) : null,
        codec: f.codec,
        scale: SIZES[size],
        outputLocation: path.join(outDir, name),
        ...opts,
        onProgress: ({progress}) => { job.progress = progress; },
      });
      job = {status: 'done', progress: 1, file: `/out/${name}`, report, ratio, warnings};
    } catch (e) {
      job = {status: 'error', error: e.message};
    }
  })();
});

// Foto: satu frame disimpan sebagai PNG atau JPG
app.post('/api/still', async (req, res) => {
  try {
    const jpg = req.body.type === 'jpg';
    // JPG tidak bisa transparan
    const body = jpg ? {...req.body, transparent: false, format: 'mp4'} : req.body;
    const {serveUrl, inputProps, composition, bro} = await prepare(body);
    const frame = Math.max(0, Math.min(composition.durationInFrames - 1, Math.round((Number(req.body.second) || 0) * inputProps.fps)));
    const scale = [1, 2, 3].includes(Number(req.body.scale)) ? Number(req.body.scale) : 2;
    const code = await fs.readFile(scenePath, 'utf8');
    const title = (code.match(/^\s*\/\/\s*Scene\.jsx\s*\|\s*([^|\n]+)/i) || [])[1] || 'foto';
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'foto';
    const name = `${slug}-${Date.now()}.${jpg ? 'jpg' : 'png'}`;
    await renderStill({composition, serveUrl, inputProps, frame, scale, ...bro,
      imageFormat: jpg ? 'jpeg' : 'png', ...(jpg ? {jpegQuality: 95} : {}),
      output: path.join(outDir, name)});
    res.json({url: `/out/${name}`, name, width: composition.width * scale, height: composition.height * scale});
  } catch (e) {
    res.status(500).json({error: e.message});
  }
});

app.listen(3000, '127.0.0.1', () => console.log('Motion Studio: http://localhost:3000'));
