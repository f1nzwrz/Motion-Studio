// Memindahkan folder sementara Remotion (frame, pre-encode.mp4, audio) ke folder .tmp di dalam proyek.
// Harus diimpor PALING PERTAMA di server/index.mjs, sebelum Remotion dimuat.
// Remotion memakai os.tmpdir(), yang di Windows membaca variabel TEMP lalu TMP.
// Alasan: folder Temp bawaan Windows (C:\Users\...\AppData\Local\Temp) bisa dibersihkan antivirus atau
// aplikasi pembersih saat render panjang, dan di C: ruangnya sering sempit untuk frame 4K.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const TMP_DIR = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), '.tmp');
// Hanya app ini yang memakai folder ini, jadi sisa render lama aman dibuang saat app mulai.
fs.rmSync(TMP_DIR, {recursive: true, force: true});
fs.mkdirSync(TMP_DIR, {recursive: true});
process.env.TEMP = process.env.TMP = process.env.TMPDIR = TMP_DIR;
