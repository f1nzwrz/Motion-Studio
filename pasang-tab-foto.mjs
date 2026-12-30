// Memasang tombol "Simpan Foto (PNG/JPG)" di Motion Studio.
// Taruh file ini di folder Motion-studio, lalu jalankan: node pasang-foto.mjs
import fs from 'node:fs';

const SERVER = 'server/index.mjs';
const PAGE = 'public/index.html';
const stop = (m) => { console.error('GAGAL: ' + m + ' Tidak ada file yang diubah.'); process.exit(1); };

if (!fs.existsSync(SERVER) || !fs.existsSync(PAGE)) stop('server/index.mjs atau public/index.html tidak ada. Jalankan dari folder Motion-studio.');
const server = fs.readFileSync(SERVER, 'utf8');
const page = fs.readFileSync(PAGE, 'utf8');
// versi sebelumnya (tombol di bawah Render video) dibuang dulu, lalu diganti tab Foto
if (page.includes("'tFoto'")) stop('Tab Foto sudah terpasang.');
const hasRoute = server.includes("'/api/still'");
const clean = page.replace(/<script>\s*\(\(\) => \{\s*const box = [\s\S]*?<\/script>\s*/, '');
for (const [ok, what] of [
  [server.includes('async function prepare') && server.includes('app.listen(') && server.includes('renderStill'), 'server/index.mjs tidak dikenali.'],
  [page.includes('id="render"') && page.includes('const settings') && page.includes('id="tFont"') && page.includes('id="pCode"') && page.includes('</body>'), 'public/index.html tidak dikenali.'],
]) if (!ok) stop(what);

const route = `// Foto: satu frame disimpan sebagai PNG atau JPG
app.post('/api/still', async (req, res) => {
  try {
    const jpg = req.body.type === 'jpg';
    // JPG tidak bisa transparan
    const body = jpg ? {...req.body, transparent: false, format: 'mp4'} : req.body;
    const {serveUrl, inputProps, composition, bro} = await prepare(body);
    const frame = Math.max(0, Math.min(composition.durationInFrames - 1, Math.round((Number(req.body.second) || 0) * inputProps.fps)));
    const scale = [1, 2, 3].includes(Number(req.body.scale)) ? Number(req.body.scale) : 2;
    const code = await fs.readFile(scenePath, 'utf8');
    const title = (code.match(/^\\s*\\/\\/\\s*Scene\\.jsx\\s*\\|\\s*([^|\\n]+)/i) || [])[1] || 'foto';
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'foto';
    const name = \`\${slug}-\${Date.now()}.\${jpg ? 'jpg' : 'png'}\`;
    await renderStill({composition, serveUrl, inputProps, frame, scale, ...bro,
      imageFormat: jpg ? 'jpeg' : 'png', ...(jpg ? {jpegQuality: 95} : {}),
      output: path.join(outDir, name)});
    res.json({url: \`/out/\${name}\`, name, width: composition.width * scale, height: composition.height * scale});
  } catch (e) {
    res.status(500).json({error: e.message});
  }
});

`;

const ui = `<script>
(() => {
  const q = (id) => document.getElementById(id);
  const tab = document.createElement('button');
  Object.assign(tab, {className: 'tab', id: 'tFoto', type: 'button', textContent: 'Foto'});
  tab.setAttribute('role', 'tab'); tab.setAttribute('aria-selected', 'false');
  (q('tMeta') || q('tFont')).insertAdjacentElement('afterend', tab);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'pFoto'; pane.hidden = true;
  pane.innerHTML = '<div style="display:flex;flex-direction:column;gap:12px;padding:14px;height:100%;box-sizing:border-box;min-height:460px">'
    + '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">'
    + '<label>Detik ke-<br><input id="fotoSec" type="number" min="0" step="0.5" value="1" style="width:80px"></label>'
    + '<label>Jenis<br><select id="fotoType" style="width:auto"><option value="png">PNG</option><option value="jpg">JPG</option></select></label>'
    + '<label>Ukuran<br><select id="fotoScale" style="width:auto"><option value="1">1x (2 MP)</option><option value="2" selected>2x (8 MP)</option><option value="3">3x (18 MP)</option></select></label>'
    + '<button type="button" id="fotoBtn">Buat Foto</button><a id="fotoDl" hidden></a></div>'
    + '<div id="fotoMsg">Rasio, durasi, dan latar mengikuti panel Output di kanan.</div>'
    + '<div style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center"><img id="fotoImg" alt="Hasil foto" hidden style="max-width:100%;max-height:62vh;object-fit:contain"></div></div>';
  q('pCode').parentElement.appendChild(pane);

  const others = ['pCode', 'pAi', 'pFont', 'pMeta'].map(q).filter(Boolean);
  const tabs = [...tab.parentElement.querySelectorAll('.tab')];
  tab.onclick = () => {
    tabs.concat(tab).forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    others.forEach((p) => { p.hidden = true; });
    document.querySelector('main').classList.remove('wide');
    pane.hidden = false;
  };
  // tab lain dibuka (lewat klik atau otomatis): sembunyikan tab Foto
  const watch = new MutationObserver(() => {
    if (others.some((p) => !p.hidden)) { pane.hidden = true; tab.setAttribute('aria-selected', 'false'); }
  });
  others.forEach((p) => watch.observe(p, {attributes: true, attributeFilter: ['hidden']}));

  const send = async (url, body) => {
    const r = await fetch(url, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Gagal');
    return d;
  };
  q('fotoBtn').onclick = async () => {
    q('fotoBtn').disabled = true; q('fotoDl').hidden = true; q('fotoImg').hidden = true; q('fotoMsg').textContent = 'Membuat foto...';
    try {
      await send('/api/generate', {code: q('code').value, ratio: (q('ratio') || {}).value});
      const d = await send('/api/still', {...settings(), type: q('fotoType').value, scale: +q('fotoScale').value, second: +q('fotoSec').value});
      q('fotoImg').src = d.url; q('fotoImg').hidden = false;
      q('fotoDl').href = d.url; q('fotoDl').download = d.name; q('fotoDl').textContent = 'Unduh ' + d.width + 'x' + d.height; q('fotoDl').hidden = false;
      q('fotoMsg').textContent = 'Tersimpan di folder out.';
    } catch (e) { q('fotoMsg').textContent = e.message; }
    q('fotoBtn').disabled = false;
  };
})();
</script>
`;

if (!hasRoute) {
  fs.copyFileSync(SERVER, SERVER + '.bak');
  const at = server.lastIndexOf('app.listen(');
  fs.writeFileSync(SERVER, server.slice(0, at) + route + server.slice(at));
}
fs.copyFileSync(PAGE, PAGE + '.bak');
const end = clean.lastIndexOf('</body>');
fs.writeFileSync(PAGE, clean.slice(0, end) + ui + clean.slice(end));
console.log('Selesai. Matikan app, jalankan lagi, lalu muat ulang halaman. Buka tab Foto.');
