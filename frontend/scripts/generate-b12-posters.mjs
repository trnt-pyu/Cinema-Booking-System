// Deterministic generator for 24 bespoke self-authored 300x450 SVG cinema posters (B-12 #168).
// Zero external hotlinking, CSP img-src 'self' compliant, no <script> or inline event handlers.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { ALL_B12_QUALITY_MOVIES } = require('../../backend/db/b12-dataset.cjs');

const OUTPUT_DIR = resolve(__dirname, '../public/posters');

const PALETTES = [
  { bg1: '#0f172a', bg2: '#3b0764', accent: '#f472b6', glow: '#fb7185', motif: 'spotlight' },
  { bg1: '#1e1b4b', bg2: '#0f766e', accent: '#fbbf24', glow: '#34d399', motif: 'horizon' },
  { bg1: '#1c1917', bg2: '#9a3412', accent: '#f59e0b', glow: '#fdba74', motif: 'dunes' },
  { bg1: '#064e3b', bg2: '#047857', accent: '#facc15', glow: '#6ee7b7', motif: 'lanterns' },
  { bg1: '#082f49', bg2: '#9f1239', accent: '#38bdf8', glow: '#fb7185', motif: 'embers' },
  { bg1: '#0c4a6e', bg2: '#1e3a8a', accent: '#f59e0b', glow: '#7dd3fc', motif: 'harbor' },
  { bg1: '#18181b', bg2: '#7f1d1d', accent: '#ef4444', glow: '#f97316', motif: 'bridge' },
  { bg1: '#020617', bg2: '#1e1b4b', accent: '#60a5fa', glow: '#a78bfa', motif: 'orbit' },
  { bg1: '#1e3a8a', bg2: '#0284c7', accent: '#fde047', glow: '#f9a8d4', motif: 'clouds' },
  { bg1: '#27272a', bg2: '#78350f', accent: '#fbbf24', glow: '#f59e0b', motif: 'nightcafe' },
  { bg1: '#7c2d12', bg2: '#b45309', accent: '#fef08a', glow: '#fb923c', motif: 'kitchen' },
  { bg1: '#09090b', bg2: '#14532d', accent: '#4ade80', glow: '#a3e635', motif: 'pines' },
  { bg1: '#042f2e', bg2: '#0c4a6e', accent: '#2dd4bf', glow: '#38bdf8', motif: 'deepsea' },
  { bg1: '#1f2937', bg2: '#991b1b', accent: '#fb923c', glow: '#fde047', motif: 'speed' },
  { bg1: '#451a03', bg2: '#9a3412', accent: '#fcd34d', glow: '#fda4af', motif: 'autumn' },
  { bg1: '#0f172a', bg2: '#312e81', accent: '#22d3ee', glow: '#c084fc', motif: 'skyline' },
  { bg1: '#7f1d1d', bg2: '#b91c1c', accent: '#fde047', glow: '#fbbf24', motif: 'lanterns' },
  { bg1: '#312e81', bg2: '#be123c', accent: '#fb923c', glow: '#fde047', motif: 'embers' },
  { bg1: '#09090b', bg2: '#3b0764', accent: '#c084fc', glow: '#f43f5e', motif: 'pines' },
  { bg1: '#083344', bg2: '#1d4ed8', accent: '#38bdf8', glow: '#fde047', motif: 'harbor' },
  { bg1: '#1e3a5f', bg2: '#0f766e', accent: '#facc15', glow: '#93c5fd', motif: 'clouds' },
  { bg1: '#292524', bg2: '#7c2d12', accent: '#fb923c', glow: '#fcd34d', motif: 'horizon' },
  { bg1: '#3b0764', bg2: '#0f766e', accent: '#f472b6', glow: '#5eead4', motif: 'spotlight' },
  { bg1: '#064e3b', bg2: '#1e293b', accent: '#fbbf24', glow: '#34d399', motif: 'dunes' },
];

function escapeXml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function wrapTitle(title, maxChars = 17) {
  const words = String(title).trim().split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars || !current) {
      current = next;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

function motifSvg(motif, accent, glow) {
  switch (motif) {
    case 'orbit':
      return `
        <circle cx="150" cy="185" r="54" fill="${accent}" opacity="0.22"/>
        <circle cx="150" cy="185" r="34" fill="${glow}" opacity="0.55"/>
        <ellipse cx="150" cy="185" rx="108" ry="26" fill="none" stroke="${accent}" stroke-width="2.5" opacity="0.8" transform="rotate(-18 150 185)"/>
        <circle cx="242" cy="158" r="6" fill="#ffffff"/>`;
    case 'dunes':
      return `
        <circle cx="215" cy="128" r="38" fill="${glow}" opacity="0.72"/>
        <path d="M0 240 Q85 180 175 225 T300 215 L300 300 L0 300 Z" fill="${accent}" opacity="0.35"/>
        <path d="M0 265 Q120 215 220 250 T300 245 L300 310 L0 310 Z" fill="#000000" opacity="0.35"/>`;
    case 'harbor':
      return `
        <circle cx="150" cy="145" r="46" fill="${glow}" opacity="0.45"/>
        <path d="M0 235 Q75 215 150 235 T300 235 L300 295 L0 295 Z" fill="${accent}" opacity="0.28"/>
        <polygon points="105,215 195,215 178,236 122,236" fill="#ffffff" opacity="0.75"/>
        <polygon points="148,132 148,210 192,202" fill="${accent}" opacity="0.85"/>`;
    case 'pines':
      return `
        <circle cx="150" cy="135" r="42" fill="${glow}" opacity="0.26"/>
        <polygon points="60,260 95,165 130,260" fill="#000000" opacity="0.48"/>
        <polygon points="120,265 160,145 200,265" fill="#000000" opacity="0.58"/>
        <polygon points="185,260 225,172 265,260" fill="#000000" opacity="0.48"/>`;
    case 'skyline':
      return `
        <rect x="35" y="160" width="32" height="105" rx="3" fill="${accent}" opacity="0.28"/>
        <rect x="78" y="125" width="40" height="140" rx="3" fill="${glow}" opacity="0.36"/>
        <rect x="130" y="102" width="44" height="163" rx="3" fill="${accent}" opacity="0.46"/>
        <rect x="186" y="142" width="36" height="123" rx="3" fill="${glow}" opacity="0.32"/>
        <rect x="232" y="172" width="32" height="93" rx="3" fill="${accent}" opacity="0.24"/>`;
    case 'clouds':
      return `
        <circle cx="105" cy="182" r="34" fill="#ffffff" opacity="0.24"/>
        <circle cx="148" cy="166" r="44" fill="${glow}" opacity="0.42"/>
        <circle cx="195" cy="184" r="32" fill="#ffffff" opacity="0.28"/>
        <circle cx="150" cy="120" r="18" fill="${accent}" opacity="0.85"/>`;
    case 'deepsea':
      return `
        <circle cx="150" cy="175" r="62" fill="none" stroke="${accent}" stroke-width="2" opacity="0.5"/>
        <circle cx="150" cy="175" r="38" fill="${glow}" opacity="0.32"/>
        <circle cx="150" cy="175" r="14" fill="#ffffff" opacity="0.85"/>
        <circle cx="96" cy="130" r="5" fill="${accent}" opacity="0.7"/>
        <circle cx="212" cy="142" r="7" fill="${glow}" opacity="0.7"/>`;
    case 'bridge':
      return `
        <path d="M25 225 Q150 115 275 225" fill="none" stroke="${accent}" stroke-width="5" opacity="0.85"/>
        <line x1="25" y1="225" x2="275" y2="225" stroke="#ffffff" stroke-width="3" opacity="0.7"/>
        <circle cx="150" cy="152" r="24" fill="${glow}" opacity="0.45"/>`;
    case 'lanterns':
      return `
        <line x1="95" y1="80" x2="95" y2="145" stroke="${accent}" stroke-width="2"/>
        <ellipse cx="95" cy="170" rx="24" ry="30" fill="${accent}" opacity="0.8"/>
        <line x1="150" y1="72" x2="150" y2="128" stroke="${glow}" stroke-width="2"/>
        <ellipse cx="150" cy="158" rx="30" ry="36" fill="${glow}" opacity="0.85"/>
        <line x1="205" y1="84" x2="205" y2="148" stroke="${accent}" stroke-width="2"/>
        <ellipse cx="205" cy="172" rx="22" ry="28" fill="${accent}" opacity="0.72"/>`;
    default:
      return `
        <circle cx="150" cy="172" r="68" fill="${glow}" opacity="0.22"/>
        <circle cx="150" cy="172" r="42" fill="${accent}" opacity="0.36"/>
        <polygon points="138,150 176,172 138,194" fill="#ffffff" opacity="0.88"/>`;
  }
}

function buildPosterSvg(movie, index) {
  const palette = PALETTES[index % PALETTES.length];
  const lines = wrapTitle(movie.title);
  const titleStartY = 312 - (lines.length - 1) * 14;
  const primaryGenre = escapeXml(String(movie.genre || '').split(',')[0].trim());
  const formatBadge = escapeXml(movie.format || '2D');
  const ratingBadge = escapeXml(movie.rating || 'P');
  const directorLine = escapeXml(movie.director || '');

  const titleSvg = lines
    .map(
      (line, idx) =>
        `<text x="24" y="${titleStartY + idx * 27}" fill="#ffffff" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="22" font-weight="800" letter-spacing="-0.3">${escapeXml(line)}</text>`,
    )
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450" width="300" height="450" role="img" aria-label="Poster minh họa phim ${escapeXml(movie.title)}">
  <defs>
    <linearGradient id="bg-${index}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bg1}"/>
      <stop offset="100%" stop-color="${palette.bg2}"/>
    </linearGradient>
    <linearGradient id="fade-${index}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#020617" stop-opacity="0"/>
      <stop offset="60%" stop-color="#020617" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#020617" stop-opacity="0.92"/>
    </linearGradient>
  </defs>
  <rect width="300" height="450" fill="url(#bg-${index})"/>
  <rect x="14" y="14" width="272" height="422" rx="14" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="1.5"/>
  ${motifSvg(palette.motif, palette.accent, palette.glow)}
  <rect width="300" height="450" fill="url(#fade-${index})"/>
  <rect x="24" y="26" width="52" height="22" rx="6" fill="${palette.accent}"/>
  <text x="50" y="41" text-anchor="middle" fill="#0f172a" font-family="system-ui, sans-serif" font-size="11" font-weight="800">${ratingBadge}</text>
  <rect x="220" y="26" width="56" height="22" rx="6" fill="#0f172a" fill-opacity="0.72" stroke="#ffffff" stroke-opacity="0.35"/>
  <text x="248" y="41" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="11" font-weight="700">${formatBadge}</text>
  <text x="24" y="${titleStartY - 26}" fill="${palette.accent}" font-family="system-ui, sans-serif" font-size="11" font-weight="700" letter-spacing="1.2">${primaryGenre.toUpperCase()}</text>
  ${titleSvg}
  <line x1="24" y1="382" x2="276" y2="382" stroke="#ffffff" stroke-opacity="0.22"/>
  <text x="24" y="402" fill="#cbd5e1" font-family="system-ui, sans-serif" font-size="11" font-weight="600">Đạo diễn: ${directorLine}</text>
  <text x="24" y="422" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="9.5" letter-spacing="1">CINENOVA DEMO ARTWORK · ${movie.duration_minutes} PHÚT</text>
</svg>
`;
}

mkdirSync(OUTPUT_DIR, { recursive: true });
for (let i = 0; i < ALL_B12_QUALITY_MOVIES.length; i += 1) {
  const movie = ALL_B12_QUALITY_MOVIES[i];
  const fileName = `b12-movie-${String(i + 1).padStart(2, '0')}.svg`;
  writeFileSync(resolve(OUTPUT_DIR, fileName), buildPosterSvg(movie, i), 'utf8');
}
console.log(`Generated ${ALL_B12_QUALITY_MOVIES.length} B-12 SVG posters in ${OUTPUT_DIR}`);
