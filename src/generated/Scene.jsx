import React from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const PALETTE = {
  bg: '#0B0B0D',     // latar, dasar
  panel: '#1C1C21',  // jendela & panel, sekunder
  accent: '#FF7A1A', // tombol, sorotan, giroskop, aksen
  text: '#F4F1EA',   // teks judul & baris kode, sekunder
  check: '#34D399',  // centang & status selesai, aksen
};

const FONT_TITLE = "'Montserrat-Bold', 'Inter_28pt-Bold', 'Segoe UI', Arial, sans-serif";
const VW = 1920;
const VH = 1080;
const TOTAL_SECONDS = 20;

// Geometri jendela aplikasi (65.0% tinggi frame, tengah bawah ruang judul)
const WIN_W = 1320;
const WIN_H = 702;
const WIN_X = (VW - WIN_W) / 2; // 300
const WIN_Y = 266;              // 266..968

// Panel kiri (Editor) & panel kanan (Output / Pratinjau)
const EDITOR = { x: 24, y: 74, w: 690, h: 522 };
const OUTPUT = { x: 734, y: 74, w: 562, h: 522 };
const PREVIEW = { x: 754, y: 94, w: 522, h: 294 }; // rasio 16:9
const SCRUB = { x: 798, y: 411, w: 468, h: 8 };
const PROG = { x: 754, y: 466, w: 464, h: 16 };
const PROG_CHK = { cx: 1252, cy: 474 };

// Strip status/pemeriksaan di bawah editor (gaya kotak notif Motion Studio)
const CHECK_BAR = { x: 42, y: 526, w: 654, h: 52 };

// 4 tombol aksi bawah (polos tanpa label teks)
const BTN_OPEN = { x: 24, y: 622, w: 174, h: 52, cx: 111, cy: 648 };
const BTN_CHECK = { x: 214, y: 622, w: 174, h: 52, cx: 301, cy: 648 };
const BTN_FRAME = { x: 734, y: 622, w: 166, h: 52, cx: 817, cy: 648 };
const BTN_RENDER = { x: 916, y: 618, w: 380, h: 60, cx: 1106, cy: 648 };

// 10 baris kode abstrak (indentasi + segmen syntax polos tanpa huruf)
const CODE_LINES = [
  { indent: 0, segs: [{ w: 72, c: 'accent' }, { w: 108, c: 'text' }, { w: 64, c: 'muted' }] },
  { indent: 0, segs: [{ w: 60, c: 'accent' }, { w: 162, c: 'text' }, { w: 52, c: 'ok' }] },
  { indent: 0, segs: [{ w: 88, c: 'accent' }, { w: 132, c: 'text' }, { w: 76, c: 'muted' }] },
  { indent: 1, segs: [{ w: 64, c: 'muted' }, { w: 190, c: 'text' }, { w: 60, c: 'accent' }] },
  { indent: 1, segs: [{ w: 94, c: 'ok' }, { w: 138, c: 'text' }, { w: 86, c: 'muted' }] },
  { indent: 1, segs: [{ w: 54, c: 'accent' }, { w: 118, c: 'text' }, { w: 146, c: 'muted' }] },
  { indent: 2, segs: [{ w: 110, c: 'text' }, { w: 76, c: 'accent' }, { w: 98, c: 'ok' }] },
  { indent: 2, segs: [{ w: 82, c: 'muted' }, { w: 158, c: 'text' }, { w: 62, c: 'accent' }] },
  { indent: 1, segs: [{ w: 68, c: 'accent' }, { w: 176, c: 'text' }, { w: 46, c: 'muted' }] },
  { indent: 0, segs: [{ w: 48, c: 'muted' }, { w: 120, c: 'accent' }] },
];

// 5 judul langkah (transisi 0.5s di tiap batas, tidak ada teks lain)
const TITLES = [
  { text: 'Motion Studio', start: 0, end: 3 },
  { text: 'Buka file .jsx', start: 3, end: 7 },
  { text: 'Periksa kode', start: 7, end: 11 },
  { text: 'Lihat frame', start: 11, end: 15 },
  { text: 'Render video', start: 15, end: 20 },
];

const DUST_DOTS = [
  { x: -162, y: -74, r: 2.2, ax: 6, ay: 8, ph: 0.4 },
  { x: 168, y: -62, r: 1.8, ax: 5, ay: 7, ph: 1.9 },
  { x: -136, y: 78, r: 2.0, ax: 7, ay: 5, ph: 3.1 },
  { x: 144, y: 82, r: 2.4, ax: 6, ay: 6, ph: 4.3 },
  { x: -196, y: 12, r: 1.6, ax: 4, ay: 9, ph: 2.2 },
  { x: 194, y: 16, r: 1.9, ax: 5, ay: 8, ph: 5.0 },
  { x: -68, y: -108, r: 1.7, ax: 8, ay: 4, ph: 1.1 },
  { x: 84, y: -102, r: 2.1, ax: 7, ay: 5, ph: 3.7 },
];

const clamp01 = (v) => Math.max(0, Math.min(1, v));

const prog = (t, start, end, easing = Easing.inOut(Easing.cubic)) =>
  interpolate(t, [start, end], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing,
  });

const sampleKeyframes = (t, keys, easing = Easing.inOut(Easing.cubic)) => {
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t <= b.t) {
      if (b.t === a.t) return b.v;
      const p = prog(t, a.t, b.t, easing);
      return a.v + (b.v - a.v) * p;
    }
  }
  return keys[keys.length - 1].v;
};

const samplePress = (t, clickTimes) => {
  let press = 0;
  for (const tc of clickTimes) {
    if (t >= tc - 0.06 && t <= tc + 0.16) {
      const val =
        t < tc
          ? prog(t, tc - 0.06, tc, Easing.out(Easing.quad))
          : 1 - prog(t, tc, tc + 0.16, Easing.out(Easing.cubic));
      press = Math.max(press, val);
    }
  }
  return press;
};

const getTokenColor = (role) => {
  if (role === 'accent') return PALETTE.accent;
  if (role === 'ok') return PALETTE.check;
  if (role === 'muted') return 'rgba(244, 241, 234, 0.36)';
  return PALETTE.text;
};

const ClickRipple = ({ cx, cy, t, clickTime, color = PALETTE.accent, maxR = 46 }) => {
  const dur = 0.48;
  if (t < clickTime || t > clickTime + dur) return null;
  const p = (t - clickTime) / dur;
  const r = 10 + (maxR - 10) * Easing.out(Easing.cubic)(p);
  return (
    <g pointerEvents="none">
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={3.5 * (1 - p * 0.45)}
        opacity={(1 - p) * 0.9}
      />
      <circle cx={cx} cy={cy} r={r * 0.46} fill={color} opacity={(1 - p) * 0.22} />
    </g>
  );
};

// Ikon vektor polos untuk 4 tombol bawah
const IconFolder = ({ color }) => (
  <path
    d="M -11 -7 L -3 -7 L 0 -4 L 11 -4 L 11 8 L -11 8 Z"
    fill="none"
    stroke={color}
    strokeWidth={2.4}
    strokeLinejoin="round"
    strokeLinecap="round"
  />
);

const IconCodeCheck = ({ color }) => (
  <g fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
    <path d="M -5 -7 L -11 0 L -5 7" />
    <path d="M 5 -7 L 11 0 L 5 7" />
    <path d="M 2 -8 L -2 8" />
  </g>
);

const IconPreviewFrame = ({ color }) => (
  <g fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
    <rect x={-11} y={-8} width={22} height={16} rx={3} />
    <polygon points="-2,-4 5,0 -2,4" fill={color} stroke="none" />
  </g>
);

const IconRender = ({ color, isDone, drawP }) => {
  if (isDone) {
    return (
      <path
        d="M -10 1 L -3 8 L 11 -7"
        fill="none"
        stroke={color}
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={30}
        strokeDashoffset={30 * (1 - drawP)}
      />
    );
  }
  return <polygon points="-6,-9 10,0 -6,9" fill={color} />;
};

const PlainActionButton = ({ btn, fill, stroke, barColor, scale, icon, barPadR = 26, barH = 10 }) => (
  <g
    transform={`translate(${btn.cx}, ${btn.cy}) scale(${scale.toFixed(4)}) translate(${-btn.cx}, ${-btn.cy})`}
  >
    <rect
      x={btn.x}
      y={btn.y}
      width={btn.w}
      height={btn.h}
      rx={12}
      fill={fill}
      stroke={stroke}
      strokeWidth={1.8}
    />
    <g transform={`translate(${btn.x + 36}, ${btn.cy})`}>{icon}</g>
    <rect
      x={btn.x + 62}
      y={btn.cy - barH / 2}
      width={btn.w - 62 - barPadR}
      height={barH}
      rx={barH / 2}
      fill={barColor}
    />
  </g>
);

// Pratinjau giroskop oranye (statis di "Lihat frame", berputar hidup saat "Render video" selesai)
const GyroPreviewArtwork = ({ cx, cy, revealP, playT }) => {
  if (revealP <= 0.01) return null;

  const isPlaying = playT > 0.01;
  const spin = playT * 1.45;
  const pulse = isPlaying ? 1 + 0.09 * Math.sin(playT * Math.PI * 2.1) : 1;

  // Sudut & proyeksi elips 3 cincin bersarang
  const r1Deg = -18 + playT * 26;
  const r1Ry = 88 * (0.42 + 0.44 * Math.abs(Math.cos(0.45 + spin * 0.72)));

  const r2Deg = 32 - playT * 42;
  const r2Ry = 65 * (0.36 + 0.48 * Math.abs(Math.sin(0.9 + spin * 0.95)));

  const r3Deg = -64 + playT * 58;
  const r3Ry = 44 * (0.40 + 0.46 * Math.abs(Math.cos(1.3 + spin * 1.25)));

  // 2 satelit mengorbit di jalur orbit tipis
  const satA = 0.8 + playT * 2.6;
  const satB = 3.6 - playT * 2.2;
  const satC = 2.1 + playT * 2.6;

  return (
    <g
      transform={`translate(${cx}, ${cy}) scale(${(0.84 + 0.16 * revealP).toFixed(4)})`}
      opacity={clamp01(revealP)}
    >
      {/* Debu ambient halus di dalam viewport */}
      {DUST_DOTS.map((d, i) => {
        const dx = d.x + Math.cos(playT * 1.6 + d.ph) * d.ax;
        const dy = d.y + Math.sin(playT * 1.3 + d.ph) * d.ay;
        return (
          <circle
            key={i}
            cx={dx}
            cy={dy}
            r={d.r}
            fill={PALETTE.text}
            opacity={0.32 + 0.28 * Math.sin(playT * 2.4 + d.ph)}
          />
        );
      })}

      {/* 2 jalur orbit miring tipis */}
      <g transform="rotate(-22)">
        <ellipse
          cx={0}
          cy={0}
          rx={122}
          ry={38}
          fill="none"
          stroke="rgba(244, 241, 234, 0.2)"
          strokeWidth={1.6}
        />
        <circle
          cx={122 * Math.cos(satA)}
          cy={38 * Math.sin(satA)}
          r={5.5}
          fill={PALETTE.text}
        />
        <circle
          cx={122 * Math.cos(satC)}
          cy={38 * Math.sin(satC)}
          r={3.8}
          fill={PALETTE.accent}
        />
      </g>

      <g transform="rotate(26)">
        <ellipse
          cx={0}
          cy={0}
          rx={110}
          ry={40}
          fill="none"
          stroke="rgba(244, 241, 234, 0.16)"
          strokeWidth={1.4}
          strokeDasharray="6 5"
        />
        <rect
          x={110 * Math.cos(satB) - 5}
          y={40 * Math.sin(satB) - 5}
          width={10}
          height={10}
          rx={2.5}
          fill={PALETTE.panel}
          stroke={PALETTE.text}
          strokeWidth={1.5}
          transform={`rotate(${(playT * 90).toFixed(1)}, ${(110 * Math.cos(satB)).toFixed(1)}, ${(40 * Math.sin(satB)).toFixed(1)})`}
        />
      </g>

      {/* Halo flat lembut di belakang inti */}
      <circle cx={0} cy={0} r={42 * pulse} fill={PALETTE.accent} opacity={0.14} />
      <circle cx={0} cy={0} r={28 * pulse} fill={PALETTE.accent} opacity={0.22} />

      {/* Cincin luar + 2 pin poros */}
      <g transform={`rotate(${r1Deg.toFixed(2)})`}>
        <ellipse cx={0} cy={0} rx={88} ry={r1Ry} fill="none" stroke={PALETTE.accent} strokeWidth={7.5} />
        <circle cx={-88} cy={0} r={3.6} fill={PALETTE.text} />
        <circle cx={88} cy={0} r={3.6} fill={PALETTE.text} />
      </g>

      {/* Cincin tengah + 2 pin poros */}
      <g transform={`rotate(${r2Deg.toFixed(2)})`}>
        <ellipse cx={0} cy={0} rx={65} ry={r2Ry} fill="none" stroke={PALETTE.accent} strokeWidth={6.5} opacity={0.92} />
        <circle cx={-65} cy={0} r={3.2} fill={PALETTE.text} />
        <circle cx={65} cy={0} r={3.2} fill={PALETTE.text} />
      </g>

      {/* Cincin dalam + 2 pin poros */}
      <g transform={`rotate(${r3Deg.toFixed(2)})`}>
        <ellipse cx={0} cy={0} rx={44} ry={r3Ry} fill="none" stroke={PALETTE.accent} strokeWidth={5.2} opacity={0.86} />
        <circle cx={0} cy={-r3Ry} r={2.8} fill={PALETTE.text} />
        <circle cx={0} cy={r3Ry} r={2.8} fill={PALETTE.text} />
      </g>

      {/* Inti bercahaya tengah */}
      <circle cx={0} cy={0} r={18 * pulse} fill={PALETTE.accent} />
      <circle cx={-5 * pulse} cy={-5 * pulse} r={5.5 * pulse} fill={PALETTE.text} opacity={0.88} />

      {/* Sudut crop frame tipis (menandakan bingkai pratinjau) */}
      <g stroke={isPlaying ? PALETTE.check : 'rgba(244, 241, 234, 0.35)'} strokeWidth={2.2} fill="none">
        <path d="M -236 -104 L -236 -122 L -218 -122" />
        <path d="M 218 -122 L 236 -122 L 236 -104" />
        <path d="M -236 104 L -236 122 L -218 122" />
        <path d="M 218 122 L 236 122 L 236 104" />
      </g>
    </g>
  );
};

// Kursor flat vektor (ujung lancip tepat di 0,0)
const VectorCursor = ({ x, y, scale, opacity }) => {
  if (opacity <= 0.01) return null;
  return (
    <g
      transform={`translate(${x.toFixed(2)}, ${y.toFixed(2)}) scale(${scale.toFixed(4)})`}
      opacity={opacity}
    >
      <path
        d="M 0 0 L 0 34 L 9 26 L 16 40 L 22 37 L 15 23 L 26 23 Z"
        fill={PALETTE.text}
        stroke={PALETTE.bg}
        strokeWidth={2.8}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </g>
  );
};

export default function Scene() {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();

  const t = Math.max(0, Math.min(TOTAL_SECONDS, frame / fps));

  // 1) Masuk & keluar jendela aplikasi (0-0.95s masuk, 18.95-19.85s keluar)
  const winEnter = prog(t, 0, 0.95, Easing.out(Easing.cubic));
  const winExit = prog(t, 18.95, 19.85, Easing.in(Easing.cubic));
  const winOffsetY = (1 - winEnter) * 860 + winExit * 860;
  const winOpacity = clamp01(prog(t, 0, 0.35) * (1 - prog(t, 19.25, 19.85)));
  const winScaleIO = 0.96 + 0.04 * winEnter - 0.04 * winExit;

  // 2) Kamera frontal dengan zoom halus ke area aktif
// 2) Kamera frontal terpusat dengan zoom halus ke area aktif
  const camScale = sampleKeyframes(t, [
    { t: 0.0, v: 1.0 },
    { t: 2.95, v: 1.0 },
    { t: 3.75, v: 1.06 }, // Zoom halus editor (Buka file .jsx) - tetap di tengah
    { t: 6.75, v: 1.06 },
    { t: 7.45, v: 1.07 }, // Fokus pindai kode (Periksa kode) - tetap di tengah
    { t: 10.65, v: 1.07 },
    { t: 11.7, v: 1.24 }, // Zoom ke panel kanan (Lihat frame) - pratinjau di tengah
    { t: 14.55, v: 1.24 },
    { t: 15.45, v: 1.03 }, // Mundur halus untuk Render + video diputar
    { t: 18.55, v: 1.03 },
    { t: 19.0, v: 1.0 },
    { t: 20.0, v: 1.0 },
  ]);

  const camFocusX = sampleKeyframes(t, [
    { t: 0.0, v: 660 },
    { t: 2.95, v: 660 },
    { t: 3.75, v: 660 },
    { t: 6.75, v: 660 },
    { t: 7.45, v: 660 },
    { t: 10.65, v: 660 },
    { t: 11.7, v: 1015 }, // Tepat di tengah kotak pratinjau giroskop
    { t: 14.55, v: 1015 },
    { t: 15.45, v: 660 },
    { t: 18.55, v: 660 },
    { t: 19.0, v: 660 },
    { t: 20.0, v: 660 },
  ]);

  const camFocusY = sampleKeyframes(t, [
    { t: 0.0, v: 351 },
    { t: 2.95, v: 351 },
    { t: 3.75, v: 351 },
    { t: 6.75, v: 351 },
    { t: 7.45, v: 351 },
    { t: 10.65, v: 351 },
    { t: 11.7, v: 345 },
    { t: 14.55, v: 345 },
    { t: 15.45, v: 351 },
    { t: 18.55, v: 351 },
    { t: 19.0, v: 351 },
    { t: 20.0, v: 351 },
  ]);

  const camScreenY = sampleKeyframes(t, [
    { t: 0.0, v: 617 },
    { t: 2.95, v: 617 },
    { t: 3.75, v: 612 },
    { t: 10.65, v: 612 },
    { t: 11.7, v: 610 },
    { t: 14.55, v: 610 },
    { t: 15.45, v: 617 },
    { t: 20.0, v: 617 },
  ]);

  // 3) Jalur kursor dalam koordinat lokal jendela
  const cursorX = sampleKeyframes(t, [
    { t: 0.0, v: 880 },
    { t: 2.25, v: 880 },
    { t: 3.05, v: 500 },
    { t: 3.88, v: BTN_OPEN.cx },
    { t: 4.35, v: BTN_OPEN.cx },
    { t: 5.55, v: 265 },
    { t: 6.85, v: 265 },
    { t: 7.72, v: BTN_CHECK.cx },
    { t: 8.15, v: BTN_CHECK.cx },
    { t: 9.2, v: 465 },
    { t: 10.75, v: 640 },
    { t: 11.95, v: BTN_FRAME.cx },
    { t: 12.4, v: BTN_FRAME.cx },
    { t: 13.45, v: 1015 },
    { t: 14.65, v: 1030 },
    { t: 15.72, v: BTN_RENDER.cx },
    { t: 16.25, v: BTN_RENDER.cx },
    { t: 17.55, v: 1020 },
    { t: 20.0, v: 1020 },
  ]);

  const cursorY = sampleKeyframes(t, [
    { t: 0.0, v: 430 },
    { t: 2.25, v: 430 },
    { t: 3.05, v: 510 },
    { t: 3.88, v: BTN_OPEN.cy },
    { t: 4.35, v: BTN_OPEN.cy },
    { t: 5.55, v: 455 },
    { t: 6.85, v: 515 },
    { t: 7.72, v: BTN_CHECK.cy },
    { t: 8.15, v: BTN_CHECK.cy },
    { t: 9.2, v: 548 },
    { t: 10.75, v: 470 },
    { t: 11.95, v: BTN_FRAME.cy },
    { t: 12.4, v: BTN_FRAME.cy },
    { t: 13.45, v: 365 },
    { t: 14.65, v: 465 },
    { t: 15.72, v: BTN_RENDER.cy },
    { t: 16.25, v: BTN_RENDER.cy },
    { t: 17.55, v: 490 },
    { t: 20.0, v: 490 },
  ]);

  const clickTimes = [4.02, 7.86, 12.1, 15.88];
  const cursorPress = samplePress(t, clickTimes);
  const cursorScale = (camScale > 1.15 ? 0.9 : 1.0) * (1 - cursorPress * 0.14);
  const cursorOpacity = clamp01(prog(t, 2.3, 2.7) * (1 - prog(t, 18.25, 18.75)));

  // 4) Status 4 tombol aksi bawah
  const openActive = t >= 3.7 && t <= 6.2;
  const openDone = t > 6.2;
  const openScale = 1 - samplePress(t, [4.02]) * 0.06;

  const checkActive = t >= 7.55 && t < 9.55;
  const checkDone = t >= 9.55;
  const checkScale = 1 - samplePress(t, [7.86]) * 0.06;

  const frameActive = t >= 11.8 && t <= 14.8;
  const frameDone = t > 14.8;
  const frameScale = 1 - samplePress(t, [12.1]) * 0.06;

  const renderWorking = t >= 15.85 && t < 17.3;
  const renderDone = t >= 17.3;
  const renderScale = 1 - samplePress(t, [15.88]) * 0.05;

  // 5) Pindai kode (8.05s -> 9.55s) & centang editor
  const scanActive = t >= 8.05 && t <= 9.58;
  const scanP = prog(t, 8.05, 9.55, Easing.inOut(Easing.sin));
  const scanY = 104 + scanP * 392; // Melintasi 10 baris kode
  const editorChkP = prog(t, 9.55, 9.9, Easing.out(Easing.back(1.45)));
  const editorChkStroke = prog(t, 9.68, 10.05, Easing.out(Easing.cubic));

  // Denyut panah penghubung editor -> panel pratinjau (hook kode jadi video)
  const bridgePulse = Math.max(
    clamp01(prog(t, 9.75, 10.1) * (1 - prog(t, 10.25, 10.7))),
    clamp01(prog(t, 12.1, 12.32) * (1 - prog(t, 12.55, 12.95)))
  );

  // 6) Pratinjau giroskop & pemutaran video setelah render selesai
  const previewReveal = prog(t, 12.25, 12.95, Easing.out(Easing.back(1.2)));
  const renderProg = sampleKeyframes(t, [
    { t: 0, v: 0 },
    { t: 16.05, v: 0 },
    { t: 16.65, v: 0.42 },
    { t: 17.3, v: 1.0 },
    { t: 20, v: 1.0 },
  ]);
  const renderChkP = prog(t, 17.3, 17.65, Easing.out(Easing.back(1.5)));
  const renderChkStroke = prog(t, 17.42, 17.8, Easing.out(Easing.cubic));

  const playT = Math.max(0, t - 17.3);
  const isPlaying = t >= 17.3;
  const scrubP = prog(t, 17.3, 19.05, Easing.linear);

  const caretOn = t >= 6.35 && t <= 7.75 && Math.floor((t - 6.35) * 4) % 2 === 0;

  return (
    <AbsoluteFill style={{ backgroundColor: PALETTE.bg, overflow: 'hidden' }}>
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${VW} ${VH}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ position: 'absolute', inset: 0 }}
      >
        <defs>
          <clipPath id="editorWellClip">
            <rect x={EDITOR.x} y={EDITOR.y} width={EDITOR.w} height={EDITOR.h} rx={16} />
          </clipPath>
          <clipPath id="previewClip">
            <rect x={PREVIEW.x} y={PREVIEW.y} width={PREVIEW.w} height={PREVIEW.h} rx={12} />
          </clipPath>
          <clipPath id="renderProgClip">
            <rect x={PROG.x} y={PROG.y} width={PROG.w} height={PROG.h} rx={PROG.h / 2} />
          </clipPath>
          <linearGradient id="scanTrailGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={PALETTE.accent} stopOpacity="0" />
            <stop offset="100%" stopColor={PALETTE.accent} stopOpacity="0.26" />
          </linearGradient>
          <linearGradient id="topMaskGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={PALETTE.bg} stopOpacity="1" />
            <stop offset="72%" stopColor={PALETTE.bg} stopOpacity="1" />
            <stop offset="100%" stopColor={PALETTE.bg} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Kamera frontal + zoom halus ke area aktif */}
          <g
            transform={`translate(960, ${camScreenY.toFixed(2)}) scale(${camScale.toFixed(4)}) translate(${(-(WIN_X + camFocusX)).toFixed(2)}, ${(-(WIN_Y + camFocusY)).toFixed(2)})`}
        >
          <g
            transform={`translate(${WIN_X + WIN_W / 2}, ${WIN_Y + WIN_H / 2 + winOffsetY}) scale(${winScaleIO.toFixed(4)}) translate(${-WIN_W / 2}, ${-WIN_H / 2})`}
            opacity={winOpacity}
          >
            {/* Bayangan flat lembut */}
            <rect x={14} y={22} width={WIN_W} height={WIN_H} rx={24} fill="rgba(0, 0, 0, 0.56)" />

            {/* Badan utama jendela Motion Studio */}
            <rect
              x={0}
              y={0}
              width={WIN_W}
              height={WIN_H}
              rx={22}
              fill={PALETTE.panel}
              stroke="rgba(244, 241, 234, 0.14)"
              strokeWidth={1.6}
            />

            {/* Header / tab strip atas (gaya Motion Studio polos tanpa teks) */}
            <path
              d={`M 0 22 Q 0 0 22 0 L ${WIN_W - 22} 0 Q ${WIN_W} 0 ${WIN_W} 22 L ${WIN_W} 56 L 0 56 Z`}
              fill="rgba(11, 11, 13, 0.55)"
            />
            <line
              x1={0}
              y1={56}
              x2={WIN_W}
              y2={56}
              stroke="rgba(244, 241, 234, 0.08)"
              strokeWidth={1.4}
            />
            {[32, 54, 76].map((cx, i) => (
              <circle
                key={i}
                cx={cx}
                cy={28}
                r={6.5}
                fill={i === 0 ? PALETTE.accent : i === 1 ? 'rgba(244, 241, 234, 0.25)' : PALETTE.check}
              />
            ))}
            {/* 4 pil tab abstrak, tab pertama bergaris bawah oranye */}
            {[
              { x: 118, w: 68, active: true },
              { x: 204, w: 54, active: false },
              { x: 276, w: 62, active: false },
              { x: 356, w: 52, active: false },
            ].map((tab, i) => (
              <g key={i}>
                <rect
                  x={tab.x}
                  y={23}
                  width={tab.w}
                  height={10}
                  rx={5}
                  fill={tab.active ? PALETTE.text : 'rgba(244, 241, 234, 0.24)'}
                />
                {tab.active && (
                  <rect x={tab.x - 4} y={52} width={tab.w + 8} height={4} rx={2} fill={PALETTE.accent} />
                )}
              </g>
            ))}

            {/* ===================== PANEL KIRI: EDITOR ===================== */}
            <rect
              x={EDITOR.x}
              y={EDITOR.y}
              width={EDITOR.w}
              height={EDITOR.h}
              rx={16}
              fill={PALETTE.bg}
              stroke={scanActive ? PALETTE.accent : checkDone ? 'rgba(52, 211, 153, 0.45)' : 'rgba(244, 241, 234, 0.1)'}
              strokeWidth={scanActive ? 2.2 : 1.4}
            />

            {/* Gutter kiri editor */}
            <line
              x1={EDITOR.x + 48}
              y1={EDITOR.y + 18}
              x2={EDITOR.x + 48}
              y2={CHECK_BAR.y - 16}
              stroke="rgba(244, 241, 234, 0.08)"
              strokeWidth={1.2}
            />

            <g clipPath="url(#editorWellClip)">
              {/* Placeholder halus saat editor masih kosong (0-4.2s) */}
              {t < 4.5 && (
                <g opacity={1 - prog(t, 4.1, 4.45)}>
                  {[0, 1, 2, 3, 4].map((k) => (
                    <rect
                      key={k}
                      x={EDITOR.x + 68}
                      y={114 + k * 42}
                      width={[220, 320, 180, 260, 140][k]}
                      height={10}
                      rx={5}
                      fill="rgba(244, 241, 234, 0.05)"
                    />
                  ))}
                </g>
              )}

              {/* 10 baris kode abstrak */}
              {CODE_LINES.map((line, i) => {
                const startT = 4.2 + i * 0.19;
                const enterP = prog(t, startT, startT + 0.34, Easing.out(Easing.cubic));
                const rowY = 104 + i * 39;
                const slideX = (1 - enterP) * -18;
                const passedScan = t >= 8.05 + (i / 10) * 1.45 + 0.08;
                const scanningNow = scanActive && Math.abs(scanY - (rowY + 6)) < 22;

                if (enterP <= 0.005) return null;

                let curX = EDITOR.x + 68 + line.indent * 34;

                return (
                  <g key={i} opacity={enterP}>
                    {/* Sorotan lembut pada baris yang sedang dipindai */}
                    {scanningNow && (
                      <rect
                        x={EDITOR.x + 4}
                        y={rowY - 10}
                        width={EDITOR.w - 8}
                        height={32}
                        fill={PALETTE.accent}
                        opacity={0.1}
                      />
                    )}

                    {/* Titik/bar nomor baris abstrak di gutter */}
                    {passedScan ? (
                      <circle cx={EDITOR.x + 25} cy={rowY + 6} r={4.2} fill={PALETTE.check} />
                    ) : (
                      <rect
                        x={EDITOR.x + 17}
                        y={rowY + 2}
                        width={16}
                        height={8}
                        rx={4}
                        fill={scanningNow ? PALETTE.accent : 'rgba(244, 241, 234, 0.2)'}
                      />
                    )}

                    {/* Segmen kode abstrak */}
                    <g transform={`translate(${slideX.toFixed(2)}, 0)`}>
                      {line.segs.map((seg, sIdx) => {
                        const xPos = curX;
                        curX += seg.w + 14;
                        return (
                          <rect
                            key={sIdx}
                            x={xPos}
                            y={rowY}
                            width={seg.w * (0.35 + 0.65 * enterP)}
                            height={12}
                            rx={6}
                            fill={getTokenColor(seg.c)}
                            opacity={seg.c === 'text' ? 0.92 : 1}
                          />
                        );
                      })}
                    </g>
                  </g>
                );
              })}

              {/* Kursor ketik berkedip sebentar setelah baris tersusun */}
              {caretOn && (
                <rect
                  x={EDITOR.x + 68 + 182}
                  y={104 + 9 * 39 - 4}
                  width={3.5}
                  height={20}
                  rx={1.5}
                  fill={PALETTE.accent}
                />
              )}

              {/* Garis pindai oranye menyapu dari atas ke bawah */}
              {scanActive && (
                <g pointerEvents="none">
                  <rect
                    x={EDITOR.x}
                    y={scanY - 56}
                    width={EDITOR.w}
                    height={56}
                    fill="url(#scanTrailGrad)"
                  />
                  <line
                    x1={EDITOR.x}
                    y1={scanY}
                    x2={EDITOR.x + EDITOR.w}
                    y2={scanY}
                    stroke={PALETTE.accent}
                    strokeWidth={3.5}
                  />
                </g>
              )}
            </g>

            {/* Strip status / hasil pemeriksaan di bawah editor */}
            <rect
              x={CHECK_BAR.x}
              y={CHECK_BAR.y}
              width={CHECK_BAR.w}
              height={CHECK_BAR.h}
              rx={11}
              fill={checkDone ? 'rgba(52, 211, 153, 0.12)' : scanActive ? 'rgba(255, 122, 26, 0.1)' : PALETTE.panel}
              stroke={checkDone ? PALETTE.check : scanActive ? PALETTE.accent : 'rgba(244, 241, 234, 0.12)'}
              strokeWidth={1.6}
            />
            {checkDone ? (
              <g transform={`translate(${CHECK_BAR.x + 28}, ${CHECK_BAR.y + 26}) scale(${Math.max(0, editorChkP).toFixed(4)})`}>
                <circle cx={0} cy={0} r={14} fill={PALETTE.check} />
                <path
                  d="M -6 0.5 L -2 4.5 L 6.5 -4.5"
                  fill="none"
                  stroke={PALETTE.bg}
                  strokeWidth={3.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={22}
                  strokeDashoffset={22 * (1 - editorChkStroke)}
                />
              </g>
            ) : (
              <circle
                cx={CHECK_BAR.x + 28}
                cy={CHECK_BAR.y + 26}
                r={6}
                fill={scanActive ? PALETTE.accent : 'rgba(244, 241, 234, 0.2)'}
              />
            )}
            <rect
              x={CHECK_BAR.x + 56}
              y={CHECK_BAR.y + 21}
              width={checkDone ? 248 : scanActive ? 190 : 140}
              height={10}
              rx={5}
              fill={checkDone ? PALETTE.check : scanActive ? PALETTE.accent : 'rgba(244, 241, 234, 0.18)'}
              opacity={checkDone ? 0.9 : 0.72}
            />
            <rect
              x={CHECK_BAR.x + CHECK_BAR.w - 92}
              y={CHECK_BAR.y + 21}
              width={68}
              height={10}
              rx={5}
              fill={checkDone ? 'rgba(52, 211, 153, 0.45)' : 'rgba(244, 241, 234, 0.1)'}
            />

            {/* Konektor alur kode -> output di antara dua panel */}
            <g opacity={0.35 + bridgePulse * 0.65}>
              <path
                d="M 718 241 L 729 241 M 724 235 L 730 241 L 724 247"
                fill="none"
                stroke={bridgePulse > 0.15 ? PALETTE.accent : PALETTE.text}
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>

            {/* ===================== PANEL KANAN: OUTPUT & PRATINJAU ===================== */}
            <rect
              x={OUTPUT.x}
              y={OUTPUT.y}
              width={OUTPUT.w}
              height={OUTPUT.h}
              rx={16}
              fill={PALETTE.bg}
              stroke={
                renderDone
                  ? 'rgba(52, 211, 153, 0.5)'
                  : previewReveal > 0.1
                  ? 'rgba(255, 122, 26, 0.45)'
                  : 'rgba(244, 241, 234, 0.1)'
              }
              strokeWidth={1.6}
            />

            {/* Bingkai pratinjau 16:9 */}
            <rect
              x={PREVIEW.x}
              y={PREVIEW.y}
              width={PREVIEW.w}
              height={PREVIEW.h}
              rx={12}
              fill={PALETTE.panel}
              stroke="rgba(244, 241, 234, 0.08)"
              strokeWidth={1.2}
            />

            <g clipPath="url(#previewClip)">
              {/* Layar kosong saat pratinjau belum dibuka */}
              {previewReveal < 0.99 && (
                <g
                  transform={`translate(${PREVIEW.x + PREVIEW.w / 2}, ${PREVIEW.y + PREVIEW.h / 2})`}
                  opacity={1 - previewReveal}
                >
                  <circle cx={0} cy={0} r={34} fill="none" stroke="rgba(244, 241, 234, 0.12)" strokeWidth={2} strokeDasharray="6 6" />
                  <polygon points="-8,-13 14,0 -8,13" fill="rgba(244, 241, 234, 0.16)" />
                </g>
              )}

              {/* Latar gelap murni di dalam video giroskop */}
              {previewReveal > 0.01 && (
                <rect
                  x={PREVIEW.x}
                  y={PREVIEW.y}
                  width={PREVIEW.w}
                  height={PREVIEW.h}
                  fill={PALETTE.bg}
                  opacity={clamp01(previewReveal)}
                />
              )}

              {/* Pratinjau giroskop oranye */}
              <GyroPreviewArtwork
                cx={PREVIEW.x + PREVIEW.w / 2}
                cy={PREVIEW.y + PREVIEW.h / 2}
                revealP={previewReveal}
                playT={playT}
              />

              {/* Indikator status titik di pojok kiri atas pratinjau */}
              {previewReveal > 0.25 && (
                <circle
                  cx={PREVIEW.x + 22}
                  cy={PREVIEW.y + 20}
                  r={5.5}
                  fill={isPlaying ? PALETTE.check : PALETTE.accent}
                  opacity={isPlaying ? 0.8 + 0.2 * Math.sin(playT * 8) : 0.85}
                />
              )}
            </g>

            {/* Bar kontrol video mini (play/pause + scrubber) */}
            <circle
              cx={PREVIEW.x + 18}
              cy={SCRUB.y + 4}
              r={14}
              fill={isPlaying ? PALETTE.check : 'rgba(244, 241, 234, 0.12)'}
            />
            {isPlaying ? (
              <g fill={PALETTE.bg}>
                <rect x={PREVIEW.x + 13} y={SCRUB.y - 2} width={3.6} height={12} rx={1.2} />
                <rect x={PREVIEW.x + 19.4} y={SCRUB.y - 2} width={3.6} height={12} rx={1.2} />
              </g>
            ) : (
              <polygon
                points={`${PREVIEW.x + 15},${SCRUB.y - 2} ${PREVIEW.x + 24},${SCRUB.y + 4} ${PREVIEW.x + 15},${SCRUB.y + 10}`}
                fill={previewReveal > 0.1 ? PALETTE.text : 'rgba(244, 241, 234, 0.35)'}
              />
            )}

            <rect
              x={SCRUB.x}
              y={SCRUB.y}
              width={SCRUB.w}
              height={SCRUB.h}
              rx={4}
              fill="rgba(244, 241, 234, 0.12)"
            />
            {scrubP > 0.005 && (
              <>
                <rect
                  x={SCRUB.x}
                  y={SCRUB.y}
                  width={SCRUB.w * scrubP}
                  height={SCRUB.h}
                  rx={4}
                  fill={PALETTE.accent}
                />
                <circle
                  cx={SCRUB.x + SCRUB.w * scrubP}
                  cy={SCRUB.y + 4}
                  r={7}
                  fill={PALETTE.text}
                />
              </>
            )}

            {/* Area Output + Bar progres render */}
            <rect
              x={PREVIEW.x}
              y={442}
              width={PREVIEW.w}
              height={136}
              rx={12}
              fill={PALETTE.panel}
              stroke="rgba(244, 241, 234, 0.08)"
              strokeWidth={1.2}
            />
            {/* Label abstrak bar progres (tanpa teks) */}
            <rect x={PROG.x + 2} y={450} width={116} height={8} rx={4} fill="rgba(244, 241, 234, 0.25)" />
            <rect
              x={PROG.x}
              y={PROG.y}
              width={PROG.w}
              height={PROG.h}
              rx={PROG.h / 2}
              fill={PALETTE.bg}
            />
            <g clipPath="url(#renderProgClip)">
              <rect
                x={PROG.x}
                y={PROG.y}
                width={PROG.w * renderProg}
                height={PROG.h}
                rx={PROG.h / 2}
                fill={renderDone ? PALETTE.check : PALETTE.accent}
              />
              {renderProg > 0.04 && !renderDone && (
                <rect
                  x={PROG.x + PROG.w * renderProg - 54}
                  y={PROG.y}
                  width={36}
                  height={PROG.h}
                  fill={PALETTE.text}
                  opacity={0.32}
                />
              )}
            </g>

            {/* Lingkaran status & centang akhir render (#34D399) */}
            <circle
              cx={PROG_CHK.cx}
              cy={PROG_CHK.cy}
              r={16}
              fill={PALETTE.bg}
              stroke="rgba(244, 241, 234, 0.16)"
              strokeWidth={1.8}
            />
            {renderChkP > 0.01 && (
              <g
                transform={`translate(${PROG_CHK.cx}, ${PROG_CHK.cy}) scale(${Math.max(0, renderChkP).toFixed(4)})`}
              >
                <circle cx={0} cy={0} r={17} fill={PALETTE.check} />
                <path
                  d="M -7 0.5 L -2 5.5 L 7.5 -5"
                  fill="none"
                  stroke={PALETTE.bg}
                  strokeWidth={3.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={24}
                  strokeDashoffset={24 * (1 - renderChkStroke)}
                />
              </g>
            )}

            {/* Baris info output abstrak di bawah progress */}
            <rect
              x={PROG.x + 2}
              y={506}
              width={renderDone ? 214 : 154}
              height={10}
              rx={5}
              fill={renderDone ? PALETTE.check : 'rgba(244, 241, 234, 0.2)'}
              opacity={renderDone ? 0.85 : 0.7}
            />
            <rect
              x={PROG.x + 2}
              y={528}
              width={326}
              height={9}
              rx={4.5}
              fill="rgba(244, 241, 234, 0.12)"
            />
            <rect
              x={PROG.x + 2}
              y={548}
              width={248}
              height={9}
              rx={4.5}
              fill="rgba(244, 241, 234, 0.08)"
            />

            {/* ===================== BARIS TOMBOL AKSI BAWAH ===================== */}
            {/* Tombol 1: Buka file .jsx */}
            <PlainActionButton
              btn={BTN_OPEN}
              fill={openActive ? PALETTE.accent : openDone ? 'rgba(255, 122, 26, 0.14)' : PALETTE.bg}
              stroke={openActive ? PALETTE.accent : openDone ? 'rgba(255, 122, 26, 0.45)' : 'rgba(244, 241, 234, 0.16)'}
              barColor={openActive ? PALETTE.bg : openDone ? PALETTE.accent : 'rgba(244, 241, 234, 0.4)'}
              scale={openScale}
              icon={<IconFolder color={openActive ? PALETTE.bg : openDone ? PALETTE.accent : PALETTE.text} />}
            />

            {/* Tombol 2: Periksa kode */}
            <PlainActionButton
              btn={BTN_CHECK}
              fill={
                checkDone
                  ? 'rgba(52, 211, 153, 0.14)'
                  : checkActive
                  ? PALETTE.accent
                  : PALETTE.bg
              }
              stroke={
                checkDone
                  ? PALETTE.check
                  : checkActive
                  ? PALETTE.accent
                  : 'rgba(244, 241, 234, 0.16)'
              }
              barColor={checkDone ? PALETTE.check : checkActive ? PALETTE.bg : 'rgba(244, 241, 234, 0.4)'}
              scale={checkScale}
              icon={
                <IconCodeCheck
                  color={checkDone ? PALETTE.check : checkActive ? PALETTE.bg : PALETTE.text}
                />
              }
            />

            {/* Garis tipis pemisah area editor dan tombol pratinjau/render */}
            <rect
              x={408}
              y={643}
              width={86}
              height={10}
              rx={5}
              fill="rgba(244, 241, 234, 0.1)"
            />

            {/* Tombol 3: Lihat frame */}
            <PlainActionButton
              btn={BTN_FRAME}
              fill={frameActive ? PALETTE.accent : frameDone ? 'rgba(255, 122, 26, 0.14)' : PALETTE.bg}
              stroke={frameActive ? PALETTE.accent : frameDone ? 'rgba(255, 122, 26, 0.45)' : 'rgba(244, 241, 234, 0.16)'}
              barColor={frameActive ? PALETTE.bg : frameDone ? PALETTE.accent : 'rgba(244, 241, 234, 0.4)'}
              scale={frameScale}
              icon={
                <IconPreviewFrame
                  color={frameActive ? PALETTE.bg : frameDone ? PALETTE.accent : PALETTE.text}
                />
              }
            />

            {/* Tombol 4 (BESAR): Render video */}
            <PlainActionButton
              btn={BTN_RENDER}
              fill={renderDone ? PALETTE.check : PALETTE.accent}
              stroke={renderDone ? PALETTE.check : renderWorking ? PALETTE.text : PALETTE.accent}
              barColor={PALETTE.bg}
              barPadR={34}
              barH={14}
              scale={renderScale}
              icon={
                <IconRender
                  color={PALETTE.bg}
                  isDone={renderDone}
                  drawP={renderChkStroke}
                />
              }
            />

            {/* Riak klik pada keempat tombol */}
            <ClickRipple cx={BTN_OPEN.cx} cy={BTN_OPEN.cy} t={t} clickTime={4.02} />
            <ClickRipple cx={BTN_CHECK.cx} cy={BTN_CHECK.cy} t={t} clickTime={7.86} />
            <ClickRipple cx={BTN_FRAME.cx} cy={BTN_FRAME.cy} t={t} clickTime={12.1} />
            <ClickRipple
              cx={BTN_RENDER.cx}
              cy={BTN_RENDER.cy}
              t={t}
              clickTime={15.88}
              color={PALETTE.text}
              maxR={62}
            />

            {/* Kursor vektor */}
            <VectorCursor x={cursorX} y={cursorY} scale={cursorScale} opacity={cursorOpacity} />
          </g>
        </g>

        {/* Mask gradasi atas tipis agar saat zoom panel kanan tidak menabrak judul */}
        <rect x={0} y={0} width={VW} height={208} fill="url(#topMaskGrad)" />
      </svg>

      {/* Judul langkah polos di copy space atas (transisi 0.5s antar langkah) */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: Math.round(height * 0.068),
          height: Math.round(height * 0.105),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        {TITLES.map((item, idx) => {
          let opacity = 1;
          let shiftY = 0;

          if (idx > 0) {
            const enterP = prog(t, item.start - 0.25, item.start + 0.25, Easing.out(Easing.cubic));
            opacity *= enterP;
            shiftY += (1 - enterP) * 14;
          }

          if (idx < TITLES.length - 1) {
            const exitP = prog(t, item.end - 0.25, item.end + 0.25, Easing.in(Easing.cubic));
            opacity *= 1 - exitP;
            shiftY -= exitP * 12;
          } else {
            const finalExit = prog(t, 19.35, 19.85, Easing.in(Easing.cubic));
            opacity *= 1 - finalExit;
          }

          if (opacity <= 0.005) return null;

          return (
            <div
              key={idx}
              style={{
                position: 'absolute',
                color: PALETTE.text,
                fontFamily: FONT_TITLE,
                fontWeight: 400,
                fontSize: `${Math.round(height * 0.066)}px`,
                lineHeight: 1.08,
                letterSpacing: '0.01em',
                textAlign: 'center',
                whiteSpace: 'nowrap',
                opacity,
                transform: `translateY(${shiftY.toFixed(2)}px)`,
              }}
            >
              {item.text}
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}
