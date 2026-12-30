// Font kustom untuk Motion Studio.
// Font disimpan di public/fonts. Daftar font ditulis ke src/generated/fonts.json,
// lalu src/fonts.js memuatnya sebelum frame dirender. Nama family = nama file tanpa ekstensi.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export const FONT_EXT = new Set(['.ttf', '.otf', '.woff', '.woff2']);
const FONT_MAGIC = ['\x00\x01\x00\x00', 'OTTO', 'true', 'wOFF', 'wOF2'];
const MAX_PER_ZIP = 40;

export function createFontStore(root) {
  const fontsDir = path.join(root, 'public/fonts');
  const manifestPath = path.join(root, 'src/generated/fonts.json');

  // Cek byte awal file supaya file sembarang tidak ikut tersimpan sebagai font
  const looksLikeFont = (buf) => buf.length > 12 && FONT_MAGIC.includes(buf.toString('latin1', 0, 4));

  // Baca file zip (hasil unduhan dafont) tanpa library tambahan.
  // Ukuran dan posisi data diambil dari central directory, jadi zip dengan data descriptor tetap aman.
  function unzipFonts(buf) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('File zip tidak valid atau rusak.');
    const count = buf.readUInt16LE(eocd + 10);
    let pos = buf.readUInt32LE(eocd + 16);
    const out = [];
    for (let n = 0; n < count && out.length < MAX_PER_ZIP; n++) {
      if (buf.readUInt32LE(pos) !== 0x02014b50) break;
      const method = buf.readUInt16LE(pos + 10);
      const csize = buf.readUInt32LE(pos + 20);
      const nameLen = buf.readUInt16LE(pos + 28);
      const extraLen = buf.readUInt16LE(pos + 30);
      const commentLen = buf.readUInt16LE(pos + 32);
      const local = buf.readUInt32LE(pos + 42);
      const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
      pos += 46 + nameLen + extraLen + commentLen;
      if (name.endsWith('/') || name.includes('__MACOSX')) continue;
      const base = name.split('/').pop();
      if (base.startsWith('.') || !FONT_EXT.has(path.extname(base).toLowerCase())) continue;
      const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(dataStart, dataStart + csize);
      const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
      if (data) out.push({name: base, data});
    }
    return out;
  }

  // Nama file -> nama bersih: tanda kutip dan karakter aneh dibuang supaya aman ditulis di dalam string JSX.
  const stemOf = (fileName) => path.basename(fileName, path.extname(fileName)).replace(/[^\w .()+-]/g, '').replace(/\s+/g, ' ').trim();
  // "Bebas Neue.ttf" -> "Bebas Neue". Akhiran Regular dibuang: "Cookies-Regular.ttf" -> "Cookies".
  const familyOf = (fileName) => {
    const stem = stemOf(fileName);
    return stem.replace(/[-_ ]?regular$/i, '').trim() || stem;
  };

  // family = nama yang dipakai di kode (tanpa akhiran Regular, sama untuk file hasil unggah maupun file yang
  // disalin manual ke public/fonts). alias = nama file apa adanya; ikut didaftarkan supaya kedua penulisan berfungsi.
  async function listFonts() {
    await fs.mkdir(fontsDir, {recursive: true});
    const seen = new Set();
    return (await fs.readdir(fontsDir))
      .filter((n) => FONT_EXT.has(path.extname(n).toLowerCase()))
      .sort((a, b) => a.localeCompare(b))
      .map((file) => {
        const family = familyOf(file);
        const stem = stemOf(file);
        return {family, file, ...(stem && stem !== family ? {alias: stem} : {})};
      })
      .filter((f) => !seen.has(f.family) && seen.add(f.family));
  }

  // Tulis daftar font ke src/generated/fonts.json (dibaca src/fonts.js saat bundling)
  async function syncFonts() {
    const fonts = await listFonts();
    await fs.mkdir(path.dirname(manifestPath), {recursive: true});
    await fs.writeFile(manifestPath, JSON.stringify(fonts, null, 2) + '\n');
    return fonts;
  }

  async function saveFont(rawName, data) {
    if (!looksLikeFont(data)) throw new Error(`"${rawName}" bukan file font yang valid (.ttf, .otf, .woff, .woff2).`);
    const ext = path.extname(rawName).toLowerCase();
    const family = familyOf(rawName);
    if (!family) throw new Error(`Nama file "${rawName}" tidak bisa dipakai. Ganti nama file dengan huruf dan angka.`);
    await fs.mkdir(fontsDir, {recursive: true});
    for (const e of FONT_EXT) if (e !== ext) await fs.rm(path.join(fontsDir, family + e), {force: true});
    await fs.writeFile(path.join(fontsDir, family + ext), data);
    return family;
  }

  // name = nama file asli dari browser, data = isi file (zip atau font)
  async function addUpload(name, data) {
    const ext = path.extname(String(name || '')).toLowerCase();
    if (!data || !data.length) throw new Error('File kosong.');
    let files;
    if (ext === '.zip') files = unzipFonts(data);
    else if (FONT_EXT.has(ext)) files = [{name: path.basename(String(name).replace(/\\/g, '/')), data}];
    else throw new Error('Format tidak didukung. Pakai .zip, .ttf, .otf, .woff atau .woff2.');
    if (!files.length) throw new Error('Tidak ada file font (.ttf, .otf, .woff, .woff2) di dalam zip.');
    const saved = [];
    for (const f of files) saved.push(await saveFont(f.name, f.data));
    return {saved, fonts: await syncFonts()};
  }

  async function removeFont(file) {
    const clean = path.basename(String(file || '').replace(/\\/g, '/'));
    if (!FONT_EXT.has(path.extname(clean).toLowerCase())) throw new Error('Nama file font tidak valid.');
    await fs.rm(path.join(fontsDir, clean), {force: true});
    return syncFonts();
  }

  return {listFonts, syncFonts, addUpload, removeFont, unzipFonts, familyOf};
}

// Kalimat tambahan untuk prompt AI bawaan app
export const fontNote = (fonts) => (fonts.length
  ? `\n- Font kustom tersedia (sudah dimuat app, cukup tulis namanya di font-family dengan fallback font sistem, jangan import atau memuat file font): ${fonts.map((f) => `'${f.family}'`).join(', ')}.`
  : '');

// ===== Pemeriksa nama font di kode scene =====
// Font yang tidak ketemu tidak menimbulkan error: browser diam-diam memakai font cadangan. Karena itu nama font
// di kode diperiksa terhadap daftar font terpasang dan hasilnya ditampilkan sebagai peringatan.
const SYSTEM_FONTS = new Set([
  'arial', 'arial black', 'arial narrow', 'segoe ui', 'segoe ui black', 'impact', 'helvetica', 'helvetica neue', 'georgia',
  'times new roman', 'times', 'palatino linotype', 'palatino', 'book antiqua', 'verdana', 'tahoma', 'trebuchet ms',
  'courier new', 'courier', 'consolas', 'menlo', 'monaco', 'lucida console', 'comic sans ms', 'cambria', 'calibri',
  'candara', 'century gothic', 'franklin gothic medium', 'gill sans', 'optima', 'futura', 'rockwell', 'didot', 'baskerville',
  'roboto', 'inter', 'system-ui', '-apple-system', 'blinkmacsystemfont', 'ui-sans-serif', 'ui-serif', 'ui-monospace',
  'sans-serif', 'serif', 'monospace', 'cursive', 'fantasy',
]);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Ambil tumpukan font dari "const FONT... = '...'" dan dari atribut fontFamily="..." / fontFamily: '...'
function fontStacks(code) {
  const out = [];
  const re = /(?:\bFONT\w*\s*=|\bfontFamily\s*[:=])\s*\{?\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`)/g;
  for (const m of code.matchAll(re)) {
    const str = m[1] ?? m[2] ?? m[3] ?? '';
    if (str.includes('${')) continue;
    const names = [...str.matchAll(/'([^']+)'|"([^"]+)"|([^,'"]+)/g)].map((x) => (x[1] ?? x[2] ?? x[3]).trim()).filter(Boolean);
    if (names.length) out.push(names);
  }
  return out;
}

export function fontCheck(code, fonts) {
  const names = new Map(); // nama yang dikenal -> nama family resmi
  for (const f of fonts) { names.set(f.family, f.family); if (f.alias) names.set(f.alias, f.family); }
  const warnings = [];
  const seen = new Set();
  const warn = (key, msg) => { if (!seen.has(key)) { seen.add(key); warnings.push(msg); } };
  const installedList = fonts.length ? fonts.map((f) => `"${f.family}"`).join(', ') : '';
  for (const stack of fontStacks(code)) {
    const [first, ...rest] = stack;
    if (names.has(first)) continue;
    const later = rest.find((n) => names.has(n));
    if (later) {
      warn(first, `Font kustom "${later}" ada di urutan setelah "${first}" di tumpukan font, jadi "${first}" yang dipakai kalau tersedia. Tulis '${later}' paling depan supaya dipakai.`);
      continue;
    }
    if (SYSTEM_FONTS.has(first.toLowerCase())) continue;
    const close = fonts.find((f) => norm(f.family) === norm(first) || (f.alias && norm(f.alias) === norm(first)));
    if (close) {
      warn(first, `Font "${first}" di kode tidak cocok dengan font terpasang "${close.family}". Nama harus sama persis, termasuk huruf besar dan kecil. Tulis '${close.family}'.`);
      continue;
    }
    if (!fonts.length) {
      warn(first, `Font "${first}" tidak ditemukan karena belum ada font kustom yang terpasang. Tambahkan file font-nya di panel "Font kustom" lebih dulu. Sampai nama itu cocok, yang tampil adalah font cadangan di tumpukan tersebut. (Abaikan pesan ini kalau "${first}" font bawaan komputer.)`);
    } else {
      warn(first, `Font "${first}" tidak ditemukan di font terpasang (${installedList}). Sampai nama itu cocok, yang tampil adalah font cadangan di tumpukan tersebut. (Abaikan pesan ini kalau "${first}" font bawaan komputer.)`);
    }
  }
  return warnings;
}
