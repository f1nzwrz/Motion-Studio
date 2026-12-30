// Motion Studio: generator metadata microstock (Adobe Stock + Shutterstock) dari video di folder out/.
// Alur: ambil beberapa frame dengan ffmpeg -> kirim ke Gemini (Google AI Studio) bersama brief di
// prompts/MASTER_METADATA_VIDEO.txt -> urai Title / Keywords / Category -> validasi -> CSV.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';

// Urutan = nomor kategori CSV Adobe Stock (1-21). Cocokkan sekali dengan dialog upload-CSV di akunmu.
export const ADOBE_CATS = [
  'Animals', 'Buildings and Architecture', 'Business', 'Drinks', 'The Environment', 'States of Mind', 'Food',
  'Graphic Resources', 'Hobbies and Leisure', 'Industry', 'Landscapes', 'Lifestyle', 'People', 'Plants and Flowers',
  'Culture and Religion', 'Science', 'Social Issues', 'Sports', 'Technology', 'Transport', 'Travel',
];
// Kategori Shutterstock yang tersedia untuk video (Abstract, Beauty/Fashion, Celebrities, Interiors,
// Miscellaneous, Parks/Outdoor, Vintage tidak tersedia untuk video).
export const SS_CATS = [
  'Animals/Wildlife', 'Arts', 'Backgrounds/Textures', 'Buildings/Landmarks', 'Business/Finance', 'Education',
  'Food and Drink', 'Healthcare/Medical', 'Holidays', 'Industrial', 'Nature', 'Objects', 'People', 'Religion',
  'Science', 'Signs/Symbols', 'Sports/Recreation', 'Technology', 'Transportation',
];
const SS_FROM_ADOBE = {
  'Animals': 'Animals/Wildlife', 'Buildings and Architecture': 'Buildings/Landmarks', 'Business': 'Business/Finance',
  'Drinks': 'Food and Drink', 'The Environment': 'Nature', 'States of Mind': 'People', 'Food': 'Food and Drink',
  'Graphic Resources': 'Backgrounds/Textures', 'Hobbies and Leisure': 'Sports/Recreation', 'Industry': 'Industrial',
  'Landscapes': 'Nature', 'Lifestyle': 'People', 'People': 'People', 'Plants and Flowers': 'Nature',
  'Culture and Religion': 'Religion', 'Science': 'Science', 'Social Issues': 'People', 'Sports': 'Sports/Recreation',
  'Technology': 'Technology', 'Transport': 'Transportation', 'Travel': 'Buildings/Landmarks',
};
// Model dengan paket gratis di Google AI Studio (daftar dari halaman harga Gemini API, bisa berubah).
export const FREE_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];

const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.m4v']);
// Kata yang dilarang brief di keyword (jargon prompt dan kata isian)
const BANNED = new Set(['video', 'footage', 'clip', 'b-roll', 'broll', '4k', '8k', 'hd', 'uhd', 'ultra detailed', 'masterpiece',
  'trending', 'best quality', 'sharp focus', 'high resolution', 'cinematic', 'photorealistic', 'hyperrealistic', 'ai generated']);
const TAIL = ['no people', 'nobody'];
const TITLE_IDEAL = 70, TITLE_MAX = 200, KW_MIN = 25, KW_MAX = 35, KW_HARD = 49;

// ---------- proses luar (ffmpeg) ----------
function run(bin, args, timeout = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, {windowsHide: true});
    const out = []; let err = '';
    const timer = setTimeout(() => { p.kill(); reject(new Error(`${path.basename(bin)} terlalu lama`)); }, timeout);
    p.stdout.on('data', (c) => out.push(c));
    p.stderr.on('data', (c) => { if (err.length < 20000) err += c.toString(); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => { clearTimeout(timer); resolve({code, out: Buffer.concat(out), err}); });
  });
}

let ffCache = null;
async function findFfmpeg(root) {
  if (ffCache) return ffCache;
  const list = [];
  if (process.env.FFMPEG_PATH) list.push(process.env.FFMPEG_PATH);
  list.push('ffmpeg');
  try { // binary bawaan Remotion
    const dir = path.join(root, 'node_modules', '@remotion');
    for (const d of await fs.readdir(dir)) {
      if (d.startsWith('compositor-')) for (const f of ['ffmpeg.exe', 'ffmpeg']) list.push(path.join(dir, d, f));
    }
  } catch { /* folder tidak ada */ }
  for (const bin of list) {
    try { if ((await run(bin, ['-version'], 8000)).code === 0) return (ffCache = bin); } catch { /* coba berikutnya */ }
  }
  throw new Error('ffmpeg tidak ditemukan. Pasang ffmpeg (ffmpeg.org) dan pastikan ada di PATH, atau set FFMPEG_PATH ke ffmpeg.exe.');
}

async function durationOf(bin, file) {
  const r = await run(bin, ['-hide_banner', '-i', file], 20000);
  const m = r.err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]) : 10;
}

// Frame disimpan di out/meta-frames/<nama>-<mtime>/f1.jpg ... (dipakai ulang; juga untuk thumbnail UI)
async function getFrames({root, outDir}, name, count) {
  const file = path.join(outDir, name);
  const st = await fs.stat(file);
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_');
  const key = `${safe}-${Math.round(st.mtimeMs)}`;
  const dir = path.join(outDir, 'meta-frames', key);
  const want = Array.from({length: count}, (_, i) => path.join(dir, `f${i + 1}.jpg`));
  let have = true;
  for (const f of want) { try { await fs.access(f); } catch { have = false; } }
  if (!have) {
    const bin = await findFfmpeg(root);
    await fs.mkdir(dir, {recursive: true});
    const dur = await durationOf(bin, file);
    const vf = "scale=w='if(gt(iw,ih),768,-2)':h='if(gt(iw,ih),-2,768)'";
    for (let i = 0; i < count; i++) {
      const t = Math.max(0, dur * (0.08 + (0.84 * i) / Math.max(1, count - 1))).toFixed(2);
      const r = await run(bin, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', t, '-i', file, '-frames:v', '1', '-vf', vf, '-q:v', '3', want[i]]);
      if (r.code !== 0) throw new Error(`Gagal mengambil frame dari ${name}: ${r.err.trim().slice(0, 200)}`);
    }
  }
  const bufs = await Promise.all(want.map((f) => fs.readFile(f)));
  return {bufs, urls: want.map((_, i) => `/out/meta-frames/${encodeURIComponent(key)}/f${i + 1}.jpg`)};
}

// ---------- Gemini ----------
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Satu atau beberapa key (GEMINI_API_KEYS=key1,key2 atau GEMINI_API_KEY). Dipakai bergiliran; key yang kena batas
// diistirahatkan dan pekerjaan pindah ke key lain; key yang ditolak (tidak valid) dibuang.
export function parseKeys(env = process.env) {
  return [...new Set(String(env.GEMINI_API_KEYS || env.GEMINI_API_KEY || '').split(/[\s,;]+/).filter(Boolean))];
}
export function makePool(keys) {
  const cool = new Map(); let i = 0;
  return {
    size: keys.length,
    async acquire() {
      for (;;) {
        const now = Date.now();
        for (let n = 0; n < keys.length; n++) {
          const k = keys[(i + n) % keys.length];
          if ((cool.get(k) || 0) <= now) { i = (i + n + 1) % keys.length; return k; }
        }
        const wait = Math.min(...keys.map((k) => cool.get(k) || 0)) - now;
        if (wait > 120000) throw new Error('Semua key sedang kena batas atau ditolak (jatah harian habis atau key tidak valid). Coba lagi nanti atau tambahkan key lain.');
        await sleep(Math.max(300, wait));
      }
    },
    rest(k, ms) { cool.set(k, Date.now() + ms); },
  };
}

async function callGemini({pool, model, system, text, images}) {
  const base = process.env.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta';
  const body = {
    systemInstruction: {parts: [{text: system}]},
    contents: [{role: 'user', parts: [{text}, ...images.map((b) => ({inlineData: {mimeType: 'image/jpeg', data: b.toString('base64')}}))]}],
    generationConfig: {
      maxOutputTokens: 8192,
      ...(/^gemini-3/.test(model) ? {thinkingConfig: {thinkingLevel: process.env.GEMINI_THINKING || 'LOW'}} : {}),
    },
  };
  const retry = process.env.GEMINI_RETRY_MS ? Number(process.env.GEMINI_RETRY_MS) : 15000;
  let lastErr = '';
  for (let attempt = 0; attempt < 2 + 3 * pool.size; attempt++) {
    const key = await pool.acquire();
    const r = await fetch(`${base}/models/${model}:generateContent`, {
      method: 'POST', headers: {'content-type': 'application/json', 'x-goog-api-key': key}, body: JSON.stringify(body),
    });
    const raw = await r.text();
    let d; try { d = JSON.parse(raw); } catch { d = null; }
    if (r.ok && d) {
      const block = d.promptFeedback?.blockReason;
      const parts = d.candidates?.[0]?.content?.parts || [];
      const out = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
      if (!out.trim()) throw new Error(block ? `Gemini menolak gambar (${block}).` : `Balasan kosong dari Gemini (finish: ${d.candidates?.[0]?.finishReason || '-'}).`);
      return out;
    }
    const msg = d?.error?.message || `HTTP ${r.status}: ${raw.slice(0, 200)}`;
    lastErr = msg;
    if (r.status === 429 || r.status === 500 || r.status === 503) { // kena batas atau sibuk: istirahatkan key ini, coba key lain
      pool.rest(key, /per.?day|daily/i.test(msg) ? 6 * 3600000 : retry * Math.min(3, 1 + Math.floor(attempt / Math.max(1, pool.size))));
      continue;
    }
    if (r.status === 400 && /api key|API_KEY/i.test(msg) || r.status === 401 || r.status === 403) { pool.rest(key, 24 * 3600000); continue; } // key ditolak
    break;
  }
  throw new Error(lastErr);
}

// ---------- urai dan validasi ----------
function grab(text, label) {
  const m = text.match(new RegExp(`^[ \\t>*#-]*${label}\\s*:\\s*\\**\\s*(.+?)\\s*$`, 'im'));
  return m ? m[1].replace(/^\*+|\*+$/g, '').trim() : '';
}
export function parseReply(reply) {
  const t = reply.replace(/```[a-z]*/gi, '').replace(/\r/g, '').replace(/\*\*/g, '');
  return {title: grab(t, 'Title'), keywords: grab(t, 'Keywords'), category: grab(t, 'Category'), ss: grab(t, 'SS Categories'), illustration: grab(t, 'Illustration')};
}
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim();
function matchCat(value, list) {
  const v = norm(value || '');
  if (!v) return null;
  return list.find((c) => norm(c) === v) || list.find((c) => v.includes(norm(c)) || norm(c).includes(v)) || null;
}

export function cleanTitle(s) {
  let t = (s || '').replace(/[,;|"“”‘’`#]/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
  if (t.length > TITLE_MAX) t = t.slice(0, TITLE_MAX).replace(/\s+\S*$/, '');
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}
export function cleanKeywords(input, limit = KW_MAX) {
  const arr = Array.isArray(input) ? input : String(input || '').split(',');
  const seen = new Set(); const list = [];
  for (const k0 of arr) {
    const k = k0.toLowerCase().replace(/[“”"`#]/g, '').replace(/\s+/g, ' ').trim();
    if (!k || BANNED.has(k) || seen.has(k)) continue;
    seen.add(k); list.push(k);
  }
  // "no people" dan "nobody" selalu di paling akhir (aturan brief)
  const tail = TAIL.filter((t) => seen.has(t)); const body = list.filter((k) => !TAIL.includes(k));
  const room = Math.max(0, limit - tail.length);
  return {list: [...body.slice(0, room), ...tail], trimmed: body.length > room};
}

// Rapikan hasil model (atau hasil sunting di UI) dan kumpulkan peringatan
export function normalizeRow(raw, opts = {}) {
  const warnings = [];
  const title = cleanTitle(raw.title);
  if (!title) warnings.push('Judul kosong.');
  else if (title.length > TITLE_IDEAL) warnings.push(`Judul ${title.length} karakter (ideal maks ${TITLE_IDEAL}).`);
  const limit = opts.keepAll ? KW_HARD : KW_MAX;
  const kw = cleanKeywords(raw.keywords, limit);
  if (kw.trimmed) warnings.push(`Keyword melebihi ${limit}, kelebihannya dibuang.`);
  if (kw.list.length < KW_MIN) warnings.push(`Keyword hanya ${kw.list.length} (brief minta ${KW_MIN}-${KW_MAX}).`);
  let adobe = matchCat(raw.adobeCategory ?? raw.category, ADOBE_CATS);
  if (!adobe) { warnings.push('Kategori Adobe tidak dikenal, dipilih Graphic Resources. Periksa.'); adobe = 'Graphic Resources'; }
  let ss = String(raw.ssCategories ?? raw.ss ?? '').split(',').map((c) => matchCat(c, SS_CATS)).filter(Boolean);
  ss = [...new Set(ss)].slice(0, 2);
  if (!ss.length) ss = [SS_FROM_ADOBE[adobe]];
  let ill = String(raw.illustration || '').trim().toLowerCase();
  if (ill !== 'yes' && ill !== 'no') ill = kw.list.some((k) => ['2d', '3d', 'animation', 'cartoon', 'motion graphic', 'illustration', 'vector', 'abstract'].includes(k)) ? 'yes' : 'no';
  return {title, keywords: kw.list.join(', '), kwCount: kw.list.length, adobeCategory: adobe, ssCategories: ss.join(', '), illustration: ill, warnings};
}

// ---------- CSV ----------
const q = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// Nama file ekspor = judul/deskripsi (huruf kecil, tanda hubung), maks 30 karakter termasuk ekstensi (batas Adobe).
// Kata isian dan kata umum di awal judul dibuang supaya bagian yang membedakan antar klip yang masuk ke 30 karakter.
const NAME_DROP = new Set(['of', 'the', 'a', 'an', 'and', 'with', 'in', 'on', 'for', 'to', 'at', 'from', 'by', 'seamless', 'loop', 'animation', 'shot', 'view']);
export const NAME_MAX = 30;
export function slugName(title, ext, max = NAME_MAX) {
  const room = max - ext.length;
  const all = String(title || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const kept = all.filter((w) => !NAME_DROP.has(w));
  const words = kept.length >= 2 ? kept : all;
  let s = words.join('-');
  if (s.length > room) {
    let cut = s.slice(0, room);
    if (s[room] !== '-') { const i = cut.lastIndexOf('-'); if (i >= room * 0.5) cut = cut.slice(0, i); }
    s = cut.replace(/-+$/, '');
  }
  return (s || 'clip') + ext;
}
export function exportNames(rows, max = NAME_MAX) {
  const used = new Set();
  return rows.map((r) => {
    const ext = path.extname(r.file).toLowerCase();
    let name = slugName(r.title, ext, max);
    for (let n = 2; used.has(name); n++) {
      const suf = `-${n}`;
      name = slugName(r.title, ext, max - suf.length).slice(0, -ext.length) + suf + ext;
    }
    used.add(name);
    return name;
  });
}
export function buildCsv(market, rows, names) {
  const lines = [];
  if (market === 'adobe') {
    lines.push('Filename,Title,Keywords,Category,Releases');
    rows.forEach((r, i) => lines.push([names[i], r.title, r.keywords, ADOBE_CATS.indexOf(r.adobeCategory) + 1, ''].map(q).join(',')));
  } else {
    lines.push('Filename,Description,Keywords,Categories,Editorial,Mature content,illustration');
    rows.forEach((r, i) => lines.push([names[i], r.title, r.keywords.split(',').map((k) => k.trim()).join(','), r.ssCategories.split(',').map((c) => c.trim()).join(','), 'no', 'no', r.illustration].map(q).join(',')));
  }
  return lines.join('\r\n') + '\r\n';
}

// ---------- prompt ----------
const EXTRA = `

# EXTRA OUTPUT (app requirement, overrides "Output metadata only")
Reply with exactly ONE block for clip [1] in the OUTPUT FORMAT above (no code fences), then add exactly two more lines after "Category:":
SS Categories: <1 or 2 names from this list, exactly spelled, comma-separated: ${SS_CATS.join(', ')}. For abstract / motion graphic / background loops use Backgrounds/Textures, Technology or Arts as fits>
Illustration: <yes if the clip is drawn, vector, 2D, 3D rendered or motion graphics; no if live-action>`;

// Nama file yang bermakna (mis. "pixel-glitch-block-fill-isometric-orbit-1080-16x9-30fps-high.mp4" atau "Cube Wall Rising from Below.mp4")
// dibaca sebagai deskripsi dari kamu. Nama lama motion-<angka>-... tidak dipakai.
export function descFromName(name) {
  if (/^motion-\d+/i.test(name)) return '';
  const base = name.replace(/\.[^.]+$/, '').replace(/[-_ ]*(1080|2k|4k)[-_ ](16x9|9x16)[-_ ]\d+fps([-_ ][a-z0-9]+)*$/i, '').replace(/-\d$/, '');
  const words = base.split(/[^A-Za-z0-9]+/).filter(Boolean);
  return words.length >= 2 ? words.join(' ').toLowerCase() : '';
}
function hintsFromName(name) {
  const h = [];
  if (/-alpha\.[a-z0-9]+$/i.test(name)) h.push('the clip has an alpha channel (transparent background)');
  if (/9x16/i.test(name)) h.push('it is a vertical 9:16 video');
  return h;
}

// ---------- rute ----------
export function registerMetadata(app, {root, outDir}) {
  const promptFile = path.join(root, 'prompts', 'MASTER_METADATA_VIDEO.txt');
  const ok = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(500).json({error: e.message}); } };
  const defModel = () => process.env.GEMINI_MODEL || FREE_MODELS[0];
  let job = {status: 'idle'};
  let cancel = false;

  app.get('/api/meta/status', ok(async (_req, res) => {
    let ff = null; try { ff = await findFfmpeg(root); } catch { /* dilaporkan di bawah */ }
    let prompt = true; try { await fs.access(promptFile); } catch { prompt = false; }
    res.json({hasKey: parseKeys().length > 0, keyCount: parseKeys().length, model: defModel(), models: FREE_MODELS, ffmpeg: ff, prompt, adobeCats: ADOBE_CATS, ssCats: SS_CATS});
  }));

  app.get('/api/meta/files', ok(async (_req, res) => {
    const out = [];
    for (const e of await fs.readdir(outDir, {withFileTypes: true})) {
      if (!e.isFile() || !VIDEO_EXT.has(path.extname(e.name).toLowerCase()) || e.name.startsWith('.')) continue;
      const st = await fs.stat(path.join(outDir, e.name));
      out.push({name: e.name, size: st.size, mtime: st.mtimeMs, hints: hintsFromName(e.name)});
    }
    out.sort((a, b) => b.mtime - a.mtime);
    res.json({files: out});
  }));

  app.get('/api/meta/job', (_req, res) => res.json(job));
  app.post('/api/meta/cancel', (_req, res) => { cancel = true; res.json({ok: true}); });

  app.post('/api/meta/start', ok(async (req, res) => {
    if (job.status === 'running') return res.status(409).json({error: 'Generate sebelumnya masih berjalan.'});
    const keys = parseKeys();
    if (!keys.length) return res.status(400).json({error: 'GEMINI_API_KEY belum diatur. Buat key di aistudio.google.com/apikey lalu set GEMINI_API_KEY (atau GEMINI_API_KEYS=key1,key2 untuk beberapa key) sebelum menjalankan server.'});
    const pool = makePool(keys);
    let system;
    try { system = (await fs.readFile(promptFile, 'utf8')) + EXTRA; } catch { return res.status(400).json({error: 'File prompts/MASTER_METADATA_VIDEO.txt tidak ditemukan.'}); }
    const items = (req.body.files || []).map((f) => ({name: path.basename(String(f.name || '')), note: String(f.note || '').slice(0, 300)})).filter((f) => f.name);
    if (!items.length) return res.status(400).json({error: 'Pilih minimal satu file.'});
    for (const it of items) { try { await fs.access(path.join(outDir, it.name)); } catch { return res.status(400).json({error: `File tidak ada di out: ${it.name}`}); } }
    const model = /^[a-z0-9.-]+$/i.test(req.body.model || '') ? req.body.model : defModel();
    const count = Math.min(6, Math.max(2, Number(req.body.frames) || 4));
    const globalNote = String(req.body.globalNote || '').slice(0, 300);
    cancel = false;
    job = {status: 'running', done: 0, total: items.length, current: '', rows: [], model};
    res.json({ok: true});

    const workers = Math.max(1, Math.min(items.length, Number(process.env.META_CONCURRENCY) || Math.min(keys.length, 3)));
    const queue = [...items]; const active = new Set();
    const work = async () => {
      for (let it; !cancel && (it = queue.shift());) {
        active.add(it.name); job.current = [...active].join(', ');
        const row = {file: it.name};
        try {
          const fr = await getFrames({root, outDir}, it.name, count);
          row.thumb = fr.urls[Math.floor(fr.urls.length / 2)];
          const desc = descFromName(it.name);
          const stated = [...hintsFromName(it.name), desc ? `its file name describes it as "${desc}" (my own words)` : '', globalNote, it.note].filter(Boolean);
          const text = `Clip [1]. The ${fr.bufs.length} images are stills from ONE video clip, in time order.\n` +
            (stated.length ? `Facts I state about this clip (treat them as my description, they allow technique, medium and loop terms): ${stated.join('; ')}.\n` : 'I state nothing else about this clip; do not guess movement terms.\n') +
            'Write the metadata now.';
          const reply = await callGemini({pool, model, system, text, images: fr.bufs});
          const p = parseReply(reply);
          if (!p.title || !p.keywords) throw new Error(`Format balasan tidak dikenali: ${reply.slice(0, 160).replace(/\s+/g, ' ')}`);
          Object.assign(row, normalizeRow({title: p.title, keywords: p.keywords, category: p.category, ss: p.ss, illustration: p.illustration}));
        } catch (e) {
          row.error = e.message;
        }
        active.delete(it.name); job.current = [...active].join(', ');
        job.rows.push(row);
        job.done += 1;
        // jeda kecil per pekerja supaya tidak menabrak batas per menit paket gratis
        await sleep(process.env.META_DELAY_MS ? Number(process.env.META_DELAY_MS) : 2500);
      }
    };
    (async () => {
      await Promise.all(Array.from({length: workers}, work));
      job.status = cancel ? 'cancelled' : 'done';
      job.current = '';
    })();
  }));

  // Ekspor: rapikan ulang baris dari UI (sudah disunting), bangun CSV, opsional salin file dengan nama pendek
  app.post('/api/meta/export', ok(async (req, res) => {
    const market = req.body.market === 'shutterstock' ? 'shutterstock' : 'adobe';
    const src = (req.body.rows || []).filter((r) => r && r.file && !r.error);
    if (!src.length) throw new Error('Tidak ada baris untuk diekspor.');
    const rows = src.map((r) => ({file: path.basename(String(r.file)), ...normalizeRow(r, {keepAll: true})}));
    const bad = rows.filter((r) => !r.title || r.kwCount < 1).map((r) => r.file);
    if (bad.length) throw new Error(`Judul atau keyword kosong pada: ${bad.join(', ')}`);
    const names = exportNames(rows);
    if (market === 'shutterstock') {
      const few = rows.filter((r) => r.kwCount < 7).map((r) => r.file);
      if (few.length) throw new Error(`Shutterstock butuh minimal 7 keyword. Kurang pada: ${few.join(', ')}`);
    }
    const csv = buildCsv(market, rows, names);
    const result = {csv, csvName: market === 'adobe' ? 'adobe-stock-metadata.csv' : 'shutterstock-metadata.csv', names};
    if (req.body.copy) {
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
      const dir = path.join(outDir, 'export', `${stamp}-${market}`);
      await fs.mkdir(dir, {recursive: true});
      for (let i = 0; i < rows.length; i++) await fs.copyFile(path.join(outDir, rows[i].file), path.join(dir, names[i]));
      await fs.writeFile(path.join(dir, result.csvName), csv, 'utf8');
      result.folder = dir;
    }
    res.json(result);
  }));
}
