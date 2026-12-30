# Motion Studio

Aplikasi lokal untuk membuat video animasi pendek dengan Remotion, dijalankan lewat antarmuka web.

## Fitur

- Render animasi secara lokal dari kode scene (`Scene.jsx`)
- Antarmuka web satu halaman
- Alur kerja: periksa kode, lihat frame, render video
- Format keluaran: MP4 (H.264, H.265), MOV (ProRes 422 HQ, ProRes 4444 dengan alpha), dan WebM (VP9)

## Teknologi

Remotion, Node.js, Express

## Struktur folder

```
src/       komposisi Remotion (entry: src/index.js, id: Main)
server/    server Express (server/index.mjs)
public/    antarmuka web (index.html)
```

## Cara menjalankan

Butuh Node.js.

```bash
npm install
node server/index.mjs
```

Lalu buka alamat yang muncul di terminal.

Jika memakai fitur yang membutuhkan API key, simpan key di file `.env` dan jangan diunggah. File font tidak disertakan di repository ini.

## Pembuat

Alvin Rizky Saputra - [Portofolio](https://f1nzwrz.github.io/Portofolio/)
