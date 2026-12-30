// Pemeriksa dan perbaikan kode scene tanpa AI: menunjuk baris yang salah dan memperbaiki kesalahan yang umum.
// Semua perbaikan diperiksa ulang dengan esbuild; perbaikan tebakan hanya dipakai kalau kodenya jadi bebas kesalahan.
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const REMOTION_CALLS = ['interpolate', 'interpolateColors', 'spring', 'random', 'useCurrentFrame', 'useVideoConfig', 'staticFile', 'delayRender', 'continueRender'];
const REMOTION_TAGS = ['AbsoluteFill', 'Sequence', 'Series', 'Img', 'Loop', 'Freeze', 'OffthreadVideo'];
const REACT_CALLS = ['useState', 'useMemo', 'useEffect', 'useRef', 'useCallback', 'useLayoutEffect', 'useContext', 'createContext', 'forwardRef'];
const REACT_TAGS = ['Fragment'];

// ganti isi komentar dan string dengan spasi (posisi dan baris tetap sama) supaya pencarian nama tidak salah sasaran
export function strip(code) {
  let out = '', i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i], d = code[i + 1];
    if (c === '/' && d === '/') { while (i < n && code[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && d === '*') {
      const j = code.indexOf('*/', i + 2), e = j < 0 ? n : j + 2;
      out += code.slice(i, e).replace(/[^\n]/g, ' '); i = e; continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      for (; j < n && code[j] !== c; j++) { if (code[j] === '\\') j++; else if (c !== '`' && code[j] === '\n') break; }
      const e = Math.min(n, code[j] === c ? j + 1 : j);
      out += code.slice(i, e).replace(/[^\n]/g, ' '); i = e; continue;
    }
    out += c; i++;
  }
  return out;
}
const lineOf = (code, idx) => code.slice(0, idx).split('\n').length;
const esc = (s) => s.replace(/[$]/g, '\\$&');

// ----- esbuild -----
export async function loadEsbuild(root) {
  try { return await import(pathToFileURL(createRequire(path.join(root, 'package.json')).resolve('esbuild')).href); } catch { return null; }
}
async function syntax(esbuild, code) {
  if (!esbuild) return [];
  try {
    await esbuild.transform(code, {loader: 'jsx', jsx: 'automatic', logLevel: 'silent'});
    return [];
  } catch (e) {
    return (e.errors || []).map((x) => ({
      line: x.location ? x.location.line : 0, col: x.location ? x.location.column : 0, text: x.text,
      notes: (x.notes || []).map((n) => ({text: n.text, line: n.location ? n.location.line : 0})),
    }));
  }
}
function explain(e) {
  const t = e.text, note = e.notes.find((n) => n.line);
  let m;
  if ((m = t.match(/before a closing "([^"]+)" tag/))) return `Tag <${m[1]}> dibuka${note ? ` di baris ${note.line}` : ''} tetapi tidak pernah ditutup. Kode terputus, atau </${m[1]}> hilang.`;
  if (/Unexpected end of file|found end of file/.test(t)) return 'Kode terputus: ada kurung atau kurawal yang belum ditutup' + (note ? ` (${note.text.replace(/^The /, '').replace(/ is here$/, '')} di baris ${note.line} belum punya pasangan)` : '') + '.';
  if ((m = t.match(/^Unexpected "(.+)"$/))) return `Karakter "${m[1]}" tidak seharusnya di sini. Biasanya ada tanda kurung atau kurawal yang kurang atau berlebih di baris sebelumnya.`;
  if ((m = t.match(/^Expected "(.+?)" but found "(.*)"$/))) return `Seharusnya ada "${m[1]}" tetapi ditemukan "${m[2]}". Cek tanda tutup di baris ini dan baris sebelumnya.`;
  if ((m = t.match(/^The symbol "(.+)" has already been declared$/))) return `Nama "${m[1]}" dideklarasikan dua kali${note ? ` (yang pertama di baris ${note.line})` : ''}. Hapus salah satu atau ganti namanya.`;
  if (/Adjacent JSX elements/.test(t)) return 'Ada beberapa elemen JSX sejajar tanpa pembungkus. Bungkus dengan <> ... </>.';
  if (/Unterminated string/.test(t)) return 'String belum ditutup: tanda kutip pembuka tidak punya pasangan di baris yang sama.';
  if (/is not valid inside a JSX element/.test(t)) return 'Ada karakter { atau } di dalam teks JSX. Tulis sebagai {"{"} atau {"}"}.';
  if (/Expected identifier/.test(t)) return 'Ada nama (variabel atau fungsi) yang hilang atau salah tulis di sini.';
  return t;
}

// ----- impor dan export -----
const localNames = (code) => {
  const set = new Set();
  for (const m of code.matchAll(/^[ \t]*import\s+([^;'"]*?)\s*from\s*['"][^'"]+['"]/gm)) {
    const head = m[1];
    const def = head.match(/^([A-Za-z_$][\w$]*)/); if (def) set.add(def[1]);
    const star = head.match(/\*\s*as\s+([A-Za-z_$][\w$]*)/); if (star) set.add(star[1]);
    const named = head.match(/\{([^}]*)\}/);
    if (named) for (const s of named[1].split(',')) { const p = s.trim().split(/\s+as\s+/); if (p[p.length - 1]) set.add(p[p.length - 1].trim()); }
  }
  return set;
};
const declared = (stripped, name) => new RegExp(`\\b(?:const|let|var|function|class)\\s+${esc(name)}\\b`).test(stripped);
const count = (stripped, re) => (stripped.match(re) || []).length;

function findMissing(code) {
  const s = strip(code), have = localNames(code), out = [];
  const add = (mod, name, idx, kind) => out.push({mod, name, line: lineOf(code, idx), kind});
  const scan = (list, mod, calls) => {
    for (const name of list) {
      if (have.has(name) || declared(s, name)) continue;
      const re = calls ? new RegExp(`(?<![\\w$.])${esc(name)}\\s*\\(`, 'g') : new RegExp(`<${esc(name)}(?![\\w$.])`, 'g');
      const m = re.exec(s);
      if (m) add(mod, name, m.index, calls ? 'call' : 'tag');
    }
  };
  scan(REMOTION_CALLS, 'remotion', true); scan(REMOTION_TAGS, 'remotion', false);
  scan(REACT_CALLS, 'react', true); scan(REACT_TAGS, 'react', false);
  if (!have.has('React') && !declared(s, 'React')) { const m = /(?<![\w$.])React\./.exec(s); if (m) add('react', 'React', m.index, 'default'); }
  const easing = /(?<![\w$.])Easing\./.exec(s);
  if (easing && !have.has('Easing') && !declared(s, 'Easing')) add('remotion', 'Easing', easing.index, 'call');
  return out;
}
function findUndefinedTags(code) {
  const s = strip(code), have = localNames(code), out = [], seen = new Set();
  for (const m of s.matchAll(/<([A-Z][\w$]*)(?![\w$.])/g)) {
    const name = m[1];
    if (seen.has(name) || have.has(name) || declared(s, name) || REMOTION_TAGS.includes(name) || REACT_TAGS.includes(name)) continue;
    seen.add(name);
    const all = count(s, new RegExp(`(?<![\\w$])${esc(name)}(?![\\w$])`, 'g'));
    const tags = count(s, new RegExp(`</?${esc(name)}(?![\\w$])`, 'g'));
    if (all === tags) out.push({name, line: lineOf(code, m.index)});
  }
  return out;
}
function ensureImports(code, missing) {
  const byMod = {};
  for (const m of missing) (byMod[m.mod] ||= []).push(m);
  for (const [mod, list] of Object.entries(byMod)) {
    const named = list.filter((x) => x.kind !== 'default').map((x) => x.name);
    const wantDefault = list.some((x) => x.kind === 'default');
    const reNamed = new RegExp(`import\\s+(?:([A-Za-z_$][\\w$]*)\\s*,\\s*)?\\{([^}]*)\\}\\s*from\\s*(['"])${mod}\\3;?`);
    const reDef = new RegExp(`import\\s+([A-Za-z_$][\\w$]*)\\s+from\\s*(['"])${mod}\\2;?`);
    let m;
    if ((m = code.match(reNamed))) {
      const names = [...new Set([...m[2].split(',').map((x) => x.trim()).filter(Boolean), ...named])];
      const def = m[1] || (wantDefault ? 'React' : '');
      code = code.replace(m[0], `import ${def ? def + ', ' : ''}{${names.join(', ')}} from ${m[3]}${mod}${m[3]};`);
    } else if ((m = code.match(reDef))) {
      code = named.length ? code.replace(m[0], `import ${m[1]}, {${named.join(', ')}} from ${m[2]}${mod}${m[2]};`) : code;
    } else {
      const spec = wantDefault && named.length ? `React, {${named.join(', ')}}` : wantDefault ? 'React' : `{${named.join(', ')}}`;
      const line = `import ${spec} from '${mod}';`;
      const imps = [...code.matchAll(/^[ \t]*import\s[^;]*?from\s*['"][^'"]+['"];?[ \t]*$/gm)];
      if (imps.length) { const last = imps[imps.length - 1], at = last.index + last[0].length; code = code.slice(0, at) + '\n' + line + code.slice(at); }
      else {
        const lines = code.split('\n'); let k = 0;
        while (k < lines.length && (lines[k].trim() === '' || /^\s*(\/\/|\/\*|\*)/.test(lines[k]))) k++;
        lines.splice(k, 0, line); code = lines.join('\n');
      }
    }
  }
  return code;
}
function ensureExport(code) {
  if (/export\s+default|as\s+default/.test(code)) return {code};
  const m = code.match(/\bfunction\s+(Scene)\b/) || code.match(/\bconst\s+(Scene)\s*=/) || code.match(/export\s+(?:function|const)\s+([A-Z]\w*)/);
  if (!m) return {code};
  return {code: `${code.replace(/\s+$/, '')}\n\nexport default ${m[1]};\n`, name: m[1]};
}

// ----- tanda kurung yang kurang -----
function closersNeeded(code) {
  const s = strip(code), stack = [], pair = {'(': ')', '[': ']', '{': '}'};
  for (const c of s) {
    if (pair[c]) stack.push(c);
    else if (c === ')' || c === ']' || c === '}') { if (pair[stack[stack.length - 1]] === c) stack.pop(); else return null; }
  }
  return stack.reverse().map((c) => pair[c]);
}
// kode terpotong di akhir: tambahkan penutup tag JSX dan kurung satu per satu, tiap langkah dicek ulang oleh esbuild
async function closeAtEof(esbuild, code) {
  const base = code.replace(/\s+$/, '');
  let tail = '';
  for (let k = 0; k < 14; k++) {
    const errs = await syntax(esbuild, base + tail);
    if (!errs.length) return tail;
    const e = errs[0];
    let m;
    if ((m = e.text.match(/before a closing "([^"]+)" tag/))) tail += `\n</${m[1]}>`;
    else if ((m = e.text.match(/^Expected "([)\]}>])" but found end of file/))) tail += `\n${m[1]}`;
    else if (e.text === 'Unexpected end of file') {
      const need = closersNeeded(base + tail);
      if (!need || !need.length) return null;
      tail += `\n${need[0]}`;
    } else return null;
  }
  return null;
}
async function repairBrackets(esbuild, code, applied) {
  let errs = await syntax(esbuild, code);
  if (!errs.length) return code;
  const start = code;
  if (errs.some((e) => /end of file/.test(e.text))) {
    const tail = await closeAtEof(esbuild, code);
    if (tail) { applied.push(`Menambahkan penutup yang kurang di akhir kode: ${tail.trim().split('\n').join(' ')} (perkiraan, periksa bagian akhir kode).`); return code.replace(/\s+$/, '') + tail + '\n'; }
  }
  for (let round = 0; round < 4 && errs.length; round++) {
    const L = errs[0].line;
    if (!L) break;
    const lines = code.split('\n');
    const want = (errs[0].text.match(/^Expected "(.)"/) || [])[1];
    const order = [...new Set([want, '}', ')', ']', ';'].filter(Boolean))];
    let best = null;
    for (let d = 1; d <= 8 && !best; d++) {
      const idx = L - 1 - d;
      if (idx < 0) break;
      for (const ch of order) {
        const cand = lines.slice(); cand[idx] = cand[idx].replace(/\s*$/, '') + ch;
        const next = cand.join('\n'), e2 = await syntax(esbuild, next);
        if (!e2.length || (e2[0].line > L && e2.length <= errs.length)) { best = {next, e2, ch, line: idx + 1}; break; }
      }
    }
    if (!best) break;
    code = best.next; errs = best.e2;
    applied.push(`Menambahkan "${best.ch}" di akhir baris ${best.line} (perkiraan, periksa baris itu).`);
  }
  if (errs.length) { applied.length = applied.length - applied.filter((a) => /perkiraan/.test(a)).length; return start; }
  return code;
}
// huruf kutip pintar dan karakter tak terlihat hasil salin dari chat
async function repairChars(esbuild, code, applied) {
  const before = code;
  code = code.replace(/[​‌‍﻿⁠]/g, '').replace(/ /g, ' ');
  if (code !== before) applied.push('Menghapus karakter tak terlihat (spasi lebar nol atau spasi non-breaking) hasil salin.');
  for (let n = 0; n < 60; n++) {
    const [e] = await syntax(esbuild, code);
    if (!e || !e.line) break;
    const ln = code.split('\n')[e.line - 1] || '';
    const m = e.text.match(/^Unexpected "([“”‘’])"/) || (/^Unexpected/.test(e.text) && /[“”‘’]/.exec(ln.slice(Math.max(0, e.col - 1))));
    if (!m) break;
    const ch = typeof m[1] === 'string' && m[1].length === 1 && /[“”‘’]/.test(m[1]) ? m[1] : m[0];
    const plain = /[“”]/.test(ch) ? '"' : "'";
    const pair = {'“': '”', '‘': '’'}[ch];
    let at = ln.indexOf(ch, Math.max(0, e.col - 2)); if (at < 0) at = ln.indexOf(ch);
    let fixedLine = ln.slice(0, at) + plain + ln.slice(at + 1);
    if (pair) { const j = fixedLine.indexOf(pair, at + 1); if (j > 0) fixedLine = fixedLine.slice(0, j) + plain + fixedLine.slice(j + 1); }
    const fixed = code.split('\n'); fixed[e.line - 1] = fixedLine;
    code = fixed.join('\n');
    applied.push(`Mengganti kutip pintar di baris ${e.line} dengan kutip biasa.`);
  }
  return code;
}
function repairWrapper(code, applied) {
  const lines = code.split('\n');
  const fence = lines.filter((l) => /^\s*```[\w-]*\s*$/.test(l)).length;
  let out = lines.filter((l) => !/^\s*```[\w-]*\s*$/.test(l));
  if (fence) applied.push(`Menghapus ${fence} baris pagar markdown (\`\`\`).`);
  const first = out.findIndex((l) => /^\s*(\/\/|\/\*|import\s|export\s|const\s|let\s|var\s|function\s|['"]use )/.test(l));
  if (first > 0) { applied.push(`Menghapus ${first} baris teks pembuka sebelum kode (baris 1-${first}).`); out = out.slice(first); }
  return out.join('\n');
}

export async function analyze(code, esbuild) {
  const issues = [];
  if (/^\s*```/m.test(code)) issues.push({level: 'error', line: lineOf(code, code.search(/^\s*```/m)), message: 'Ada pagar markdown (```). Salin hanya isi code block.', fixable: true});
  for (const e of await syntax(esbuild, code)) issues.push({level: 'error', line: e.line, col: e.col, message: explain(e), raw: e.text, fixable: false});
  for (const m of findMissing(code)) {
    issues.push({level: 'error', line: m.line, message: m.kind === 'default' ? 'React dipakai (React.xxx) tetapi belum diimpor.' : `"${m.name}" dipakai tetapi belum diimpor dari '${m.mod}'.`, fixable: true});
  }
  for (const t of findUndefinedTags(code)) issues.push({level: 'error', line: t.line, message: `Komponen <${t.name}> dipakai tetapi tidak didefinisikan atau diimpor.`, fixable: false});
  if (!/export\s+default|as\s+default/.test(code) && !issues.some((i) => i.line === 0)) {
    const fixable = !!ensureExport(code).name;
    issues.push({level: 'error', line: 0, message: 'Tidak ada "export default". Scene harus diakhiri dengan export default function Scene(...).', fixable});
  }
  return issues.sort((a, b) => (a.line || 1e9) - (b.line || 1e9));
}

export async function autofix(code, esbuild) {
  const applied = [];
  code = repairWrapper(code, applied);
  code = await repairChars(esbuild, code, applied);
  const missing = findMissing(code);
  if (missing.length) { code = ensureImports(code, missing); applied.push(`Menambahkan impor yang kurang: ${[...new Set(missing.map((m) => m.name))].join(', ')}.`); }
  const ex = ensureExport(code);
  if (ex.name) { code = ex.code; applied.push(`Menambahkan "export default ${ex.name};" di akhir kode.`); }
  code = await repairBrackets(esbuild, code, applied);
  return {code, applied};
}

export function registerDoctor(app, {root}) {
  app.post('/api/check', async (req, res) => {
    try {
      const b = req.body || {};
      if (typeof b.code !== 'string') return res.status(400).json({error: 'Kode kosong.'});
      const esbuild = await loadEsbuild(root);
      let code = b.code, applied = [];
      if (b.fix) ({code, applied} = await autofix(code, esbuild));
      const issues = await analyze(code, esbuild);
      res.json({ok: !issues.some((i) => i.level === 'error'), issues, code: b.fix ? code : undefined, applied, changed: code !== b.code, engine: !!esbuild});
    } catch (e) {
      res.status(500).json({error: (e && e.message) || String(e)});
    }
  });
}
