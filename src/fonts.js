// Memuat semua font kustom dari public/fonts sebelum frame pertama dirender.
// Daftarnya ditulis otomatis oleh server ke src/generated/fonts.json.
// Scene.jsx tidak perlu import apa pun: cukup tulis nama font di fontFamily.
// Tiap font didaftarkan dengan nama bersih ("Cookies") dan, kalau berbeda, nama file apa adanya ("Cookies-Regular").
import {continueRender, delayRender, staticFile} from 'remotion';
import fonts from './generated/fonts.json';

if (typeof document !== 'undefined' && fonts.length > 0) {
  const handle = delayRender('Loading custom fonts');
  Promise.all(
    fonts.flatMap(({family, file, alias}) =>
      [family, ...(alias ? [alias] : [])].map((name) =>
        new FontFace(name, `url("${staticFile(`fonts/${file}`)}")`)
          .load()
          .then((face) => document.fonts.add(face))
          .catch((err) => console.warn(`Font "${name}" gagal dimuat:`, err))
      )
    )
  ).finally(() => continueRender(handle));
}
