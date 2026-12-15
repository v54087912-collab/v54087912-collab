import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';
import { PALETTES, escXml, hashStr, seededRand } from './theme.mjs';
import { textToMatrix } from './font-bitmap.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const dataPath = path.join(__dirname, 'data', 'github.json');
const cardsDir = path.join(__dirname, 'cards');

const FONT_400_PATH = path.join(rootDir, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2');
const FONT_700_PATH = path.join(rootDir, 'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2');

const SAMPLE_DATA = {
  username: 'v54087912-collab',
  followers: 24,
  stats: {
    commits: 342,
    prs: 28,
    issues: 19,
    stars: 47,
    repos: 16,
  },
  languages: [
    { name: 'JavaScript', color: '#f1e05a', size: 42000 },
    { name: 'Python', color: '#3572A5', size: 26000 },
    { name: 'HTML', color: '#e34c26', size: 15000 },
    { name: 'CSS', color: '#563d7c', size: 11000 },
    { name: 'C++', color: '#f34b7d', size: 6000 },
  ],
  calendar: buildSampleCalendar(),
};

function buildSampleCalendar() {
  const rand = seededRand(42026);
  const weeks = [];
  let total = 0;
  const start = new Date('2025-12-14T00:00:00Z');
  for (let w = 0; w < 53; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(start.getTime() + (w * 7 + d) * 86400000);
      const date = dt.toISOString().slice(0, 10);
      // Create a nice 18-day streak around weeks 30-32
      const inStreak = (w === 30 && d >= 2) || w === 31 || (w === 32 && d <= 5);
      const count = inStreak ? 3 + Math.floor(rand() * 6) : rand() < 0.45 ? 0 : 1 + Math.floor(rand() * 5);
      total += count;
      days.push({ date, contributionCount: count });
    }
    weeks.push({ contributionDays: days });
  }
  return {
    totalContributions: total,
    weeks,
    streaks: {
      current: { length: 6, start: '2026-12-09', end: '2026-12-14' },
      longest: { length: 18, start: '2026-07-14', end: '2026-07-31' },
    },
  };
}

let font400Buf;
let font700Buf;

async function loadFonts() {
  [font400Buf, font700Buf] = await Promise.all([
    fs.readFile(FONT_400_PATH),
    fs.readFile(FONT_700_PATH),
  ]);
}

async function embedFontsCss(textUsed) {
  const uniqueChars = [...new Set(`${textUsed} 0123456789.,:-/()->•%#`)].join('');
  const [sub400, sub700] = await Promise.all([
    subsetFont(font400Buf, uniqueChars, { targetFormat: 'woff2' }),
    subsetFont(font700Buf, uniqueChars, { targetFormat: 'woff2' }),
  ]);
  return `
    @font-face {
      font-family: 'JetBrains Mono';
      font-style: normal;
      font-weight: 400;
      src: url(data:font/woff2;base64,${sub400.toString('base64')}) format('woff2');
    }
    @font-face {
      font-family: 'JetBrains Mono';
      font-style: normal;
      font-weight: 700;
      src: url(data:font/woff2;base64,${sub700.toString('base64')}) format('woff2');
    }
  `;
}

function getFallbackFaceGrid() {
  // Crisp 40x40 pixel developer portrait silhouette in 7 shades (0 = bg, 1..6 = shades)
  const grid = Array.from({ length: 40 }, () => Array(40).fill(0));
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const dx = x - 19.5;
      const dyHead = y - 14;
      const headDist = Math.sqrt(dx * dx * 1.15 + dyHead * dyHead);
      const dyBody = y - 38;
      const bodyDist = Math.sqrt((dx * 0.72) ** 2 + (dyBody * 0.9) ** 2);

      if (headDist < 9.5) {
        // Hair/top shadow
        if (y < 9.5 || (y < 12 && Math.abs(dx) > 5)) {
          grid[y][x] = 6;
        } else if (y >= 13 && y <= 15 && (Math.abs(dx - 3.2) < 1.3 || Math.abs(dx + 3.2) < 1.3)) {
          // Glasses / eyes
          grid[y][x] = 6;
        } else if (y === 19 && Math.abs(dx) < 2.6) {
          grid[y][x] = 4;
        } else {
          // Face shading
          const shade = headDist > 7.5 ? 4 : dx > 2 ? 3 : 2;
          grid[y][x] = shade;
        }
      } else if (bodyDist < 15.5 && y >= 23) {
        // Shoulders / hoodie
        if (Math.abs(dx) < 3.5 && y < 27) {
          grid[y][x] = 3;
        } else {
          grid[y][x] = (x + y) % 5 === 0 ? 5 : 4;
        }
      } else {
        // Subtle background texture
        grid[y][x] = (x + y) % 11 === 0 ? 1 : 0;
      }
    }
  }
  return grid;
}

async function loadFaceGrid(photoRelPath) {
  const fullPath = path.join(rootDir, photoRelPath);
  try {
    await fs.access(fullPath);
  } catch {
    return getFallbackFaceGrid();
  }

  try {
    const { default: sharp } = await import('sharp');
    const { data, info } = await sharp(fullPath)
      .resize(40, 40, { fit: 'cover', position: 'attention' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const grid = [];
    for (let y = 0; y < info.height; y++) {
      const row = [];
      for (let x = 0; x < info.width; x++) {
        const lum = data[y * info.width + x];
        // Light plain background (> 225) becomes empty square (0); darker pixels map to 1..6
        if (lum > 225) {
          row.push(0);
        } else {
          const shade = Math.min(6, Math.max(1, Math.ceil(((225 - lum) / 225) * 6)));
          row.push(shade);
        }
      }
      grid.push(row);
    }
    return grid;
  } catch {
    return getFallbackFaceGrid();
  }
}

function getIconPath(iconKey) {
  if (!iconKey) return null;
  if (iconKey === 'mail') {
    return 'M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5zm2 0l8 6 8-6H4zm16 14V7.5l-7.4 5.55a1 1 0 0 1-1.2 0L4 7.5V19h16z';
  }
  const icon = simpleIcons[iconKey];
  return icon ? icon.path : null;
}

function wrapSvg({ width, height, palette, fontCss, extraCss, body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">
  <style>
    ${fontCss}
    * { box-sizing: border-box; }
    .mono { font-family: 'JetBrains Mono', monospace; }
    .card-bg { fill: ${palette.card}; stroke: ${palette.border}; stroke-width: 1.5; }
    .txt { fill: ${palette.text}; }
    .sec { fill: ${palette.secondary}; }
    ${extraCss}
    @media (prefers-reduced-motion: reduce) {
      * {
        animation: none !important;
        opacity: 1 !important;
        transform: none !important;
        stroke-dashoffset: 0 !important;
      }
    }
  </style>
  <rect class="card-bg" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14" />
  ${body}
</svg>`;
}

// 1. HEADER CARD (1280x420)
async function renderHeader(config, mode, faceGrid) {
  const p = PALETTES[mode];
  const width = 1280;
  const height = 420;
  const textUsed = `${config.name} ${config.role} ${config.location} @${config.username}`;
  const fontCss = await embedFontsCss(textUsed);

  // Left: 40x40 face grid
  const cell = 7.5;
  const gap = 1.5;
  const startX = 36;
  const startY = 30;
  let faceRects = '';
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const shadeIdx = faceGrid[y][x];
      const fill = p.faceShades[shadeIdx];
      const delay = ((x + y) * 0.025).toFixed(2);
      const rx = (startX + x * (cell + gap)).toFixed(1);
      const ry = (startY + y * (cell + gap)).toFixed(1);
      faceRects += `<rect class="sq" x="${rx}" y="${ry}" width="${cell}" height="${cell}" rx="1.8" fill="${fill}" style="animation-delay:${delay}s" />\n`;
    }
  }

  // Right: Name in 5x7 pixel font on a grid of squares
  const matrix = textToMatrix(config.name);
  const rows = matrix.length;
  const cols = matrix[0].length;
  const maxW = 790;
  const maxH = 220;
  const nCell = Math.min(Math.floor(maxW / (cols * 1.2)), Math.floor(maxH / (rows * 1.2)), 14);
  const nGap = Math.max(2, Math.round(nCell * 0.22));
  const nStartX = 435;
  const nStartY = 48;
  const rand = seededRand(1337);

  let nameRects = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isLit = matrix[r][c];
      const rx = nStartX + c * (nCell + nGap);
      const ry = nStartY + r * (nCell + nGap);
      const randLevel = Math.floor(rand() * 3);
      const baseFill = p.squares[randLevel];
      const finalFill = isLit ? p.squares[3] : p.squares[0];
      const delay = (c * 0.035 + r * 0.015).toFixed(2);
      const cls = isLit ? 'name-lit' : 'name-dim';
      nameRects += `<rect class="${cls}" x="${rx}" y="${ry}" width="${nCell}" height="${nCell}" rx="2.5" fill="${finalFill}" data-base="${baseFill}" style="--base:${baseFill}; --final:${finalFill}; --sweep:${p.squares[4]}; animation-delay:${delay}s" />\n`;
    }
  }

  const infoY = nStartY + rows * (nCell + nGap) + 46;
  const body = `
    <g>${faceRects}</g>
    <g>${nameRects}</g>
    <text class="mono txt fade-in" x="${nStartX}" y="${infoY}" font-size="24" font-weight="700">${escXml(config.role)}</text>
    <text class="mono sec fade-in" x="${nStartX}" y="${infoY + 34}" font-size="18">${escXml(config.location)}  •  @${escXml(config.username)}</text>
  `;

  const extraCss = `
    @keyframes popSq {
      0%, 4% { opacity: 0; transform: scale(0.4); }
      14%, 84% { opacity: 1; transform: scale(1); }
      94%, 100% { opacity: 0; transform: scale(0.4); }
    }
    @keyframes nameLit {
      0%, 8% { fill: var(--base); opacity: 0.7; }
      22%, 34% { fill: var(--sweep); opacity: 1; }
      44%, 85% { fill: var(--final); opacity: 1; }
      95%, 100% { fill: var(--base); opacity: 0.4; }
    }
    @keyframes nameDim {
      0%, 10% { fill: var(--base); opacity: 0.85; }
      25%, 85% { fill: var(--final); opacity: 0.35; }
      95%, 100% { fill: var(--base); opacity: 0.7; }
    }
    @keyframes fadeTxt {
      0%, 10% { opacity: 0; }
      22%, 85% { opacity: 1; }
      95%, 100% { opacity: 0; }
    }
    .sq { transform-box: fill-box; transform-origin: center; animation: popSq 12s ease-in-out infinite; }
    .name-lit { animation: nameLit 12s ease-in-out infinite; }
    .name-dim { animation: nameDim 12s ease-in-out infinite; }
    .fade-in { animation: fadeTxt 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

// 2. ABOUT CARD (1280x300)
async function renderAbout(config, mode) {
  const p = PALETTES[mode];
  const width = 1280;
  const height = 300;
  const commits = config.about.slice(0, 4);
  const textUsed = `git log --graph --oneline HEAD -> main ${commits.map((c) => `${c.message} ${c.date} ${hashStr(c.message + c.date)}`).join(' ')}`;
  const fontCss = await embedFontsCss(textUsed);

  const lineX = 56;
  const startY = 88;
  const stepY = 52;
  const endY = startY + (commits.length - 1) * stepY;

  let rows = '';
  commits.forEach((c, i) => {
    const y = startY + i * stepY;
    const h = hashStr(`${c.message}|${c.date}`);
    const delay = (0.3 + i * 0.35).toFixed(2);
    const headBadge = i === 0 ? `<tspan fill="${p.squares[3]}" font-weight="700"> (HEAD -&gt; main)</tspan>` : '';
    rows += `
      <g class="commit-row" style="animation-delay:${delay}s">
        <rect x="${lineX - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${i === 0 ? p.squares[4] : p.squares[3]}" />
        <text class="mono" x="92" y="${y + 5}" font-size="16">
          <tspan fill="${p.squares[2]}" font-weight="700">${h}</tspan>${headBadge}
          <tspan class="txt">  ${escXml(c.message)}</tspan>
        </text>
        <text class="mono sec" x="1230" y="${y + 5}" font-size="14" text-anchor="end">${escXml(c.date)}</text>
      </g>
    `;
  });

  const body = `
    <text class="mono sec" x="40" y="42" font-size="14" font-weight="700">$ git log --graph --oneline</text>
    <line class="branch-line" x1="${lineX}" y1="${startY}" x2="${lineX}" y2="${endY}" stroke="${p.squares[2]}" stroke-width="3" stroke-dasharray="260" />
    ${rows}
  `;

  const extraCss = `
    @keyframes drawLine {
      0%, 4% { stroke-dashoffset: 260; }
      28%, 85% { stroke-dashoffset: 0; }
      95%, 100% { stroke-dashoffset: 260; }
    }
    @keyframes popRow {
      0%, 4% { opacity: 0; transform: translateX(-8px); }
      15%, 85% { opacity: 1; transform: translateX(0); }
      95%, 100% { opacity: 0; transform: translateX(-8px); }
    }
    .branch-line { animation: drawLine 12s ease-in-out infinite; }
    .commit-row { animation: popRow 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

// 3. STACK CARD (1280x230)
async function renderStack(config, mode) {
  const p = PALETTES[mode];
  const width = 1280;
  const height = 230;
  const items = config.stack.slice(0, 16);
  const textUsed = `TECH STACK ${items.map((t) => t.name).join(' ')}`;
  const fontCss = await embedFontsCss(textUsed);

  const cols = 8;
  const tileW = 136;
  const tileH = 120;
  const gap = 16;
  const totalRowW = Math.min(items.length, cols) * tileW + (Math.min(items.length, cols) - 1) * gap;
  const startX = (width - totalRowW) / 2;
  const startY = 72;

  let tiles = '';
  items.forEach((item, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = startX + col * (tileW + gap);
    const y = startY + row * (tileH + gap);
    const iconPath = getIconPath(item.icon);
    const delay = (i * 0.14).toFixed(2);
    const iconSvg = iconPath
      ? `<svg x="${x + tileW / 2 - 18}" y="${y + 22}" width="36" height="36" viewBox="0 0 24 24"><path d="${iconPath}" fill="${p.squares[3]}" /></svg>`
      : `<rect x="${x + tileW / 2 - 14}" y="${y + 26}" width="28" height="28" rx="4" fill="${p.squares[3]}" />`;

    tiles += `
      <g class="tile" style="animation-delay:${delay}s">
        <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="10" fill="${p.squares[0]}" stroke="${p.border}" stroke-width="1.2" />
        ${iconSvg}
        <text class="mono txt" x="${x + tileW / 2}" y="${y + 92}" font-size="14" font-weight="700" text-anchor="middle">${escXml(item.name)}</text>
      </g>
    `;
  });

  const body = `
    <text class="mono sec" x="40" y="42" font-size="14" font-weight="700">TECH STACK</text>
    ${tiles}
  `;

  const extraCss = `
    @keyframes flipTile {
      0%, 4% { opacity: 0; transform: scaleY(0.2); }
      14%, 85% { opacity: 1; transform: scaleY(1); }
      95%, 100% { opacity: 0; transform: scaleY(0.2); }
    }
    .tile { transform-box: fill-box; transform-origin: center; animation: flipTile 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

// 4. STATS CARD (630x330, half width)
async function renderStats(data, isSample, mode) {
  const p = PALETTES[mode];
  const width = 630;
  const height = 330;
  const entries = [
    { label: 'Commits', val: data.stats.commits },
    { label: 'PRs', val: data.stats.prs },
    { label: 'Issues', val: data.stats.issues },
    { label: 'Stars', val: data.stats.stars },
    { label: 'Repos', val: data.stats.repos },
  ];
  const textUsed = `GITHUB STATS Sample data ${entries.map((e) => `${e.label} ${e.val}`).join(' ')}`;
  const fontCss = await embedFontsCss(textUsed);

  const maxBlocks = 10;
  const colW = 86;
  const gap = 22;
  const startX = 56;
  const baseY = 268;
  const blockW = 48;
  const blockH = 14;
  const blockGap = 4;

  let towers = '';
  entries.forEach((e, idx) => {
    const cx = startX + idx * (colW + gap) + colW / 2;
    const blocks = e.val <= 0 ? 1 : Math.min(maxBlocks, Math.max(1, Math.round(Math.log10(e.val + 1) * 3.5)));
    for (let b = 0; b < blocks; b++) {
      const by = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, 1 + Math.floor((b / maxBlocks) * 4));
      const delay = (idx * 0.18 + b * 0.08).toFixed(2);
      towers += `<rect class="drop-block" x="${cx - blockW / 2}" y="${by}" width="${blockW}" height="${blockH}" rx="3" fill="${p.squares[shadeIdx]}" style="animation-delay:${delay}s" />\n`;
    }
    const topY = baseY - blocks * (blockH + blockGap) - 10;
    const valDelay = (idx * 0.18 + blocks * 0.08 + 0.1).toFixed(2);
    towers += `
      <text class="mono txt fade-val" x="${cx}" y="${topY}" font-size="16" font-weight="700" text-anchor="middle" style="animation-delay:${valDelay}s">${e.val}</text>
      <text class="mono sec" x="${cx}" y="${baseY + 26}" font-size="13" text-anchor="middle">${e.label}</text>
    `;
  });

  const sampleBadge = isSample
    ? `<text class="mono sec" x="${width - 32}" y="42" font-size="12" text-anchor="end">Sample data</text>`
    : '';

  const body = `
    <text class="mono sec" x="32" y="42" font-size="14" font-weight="700">GITHUB STATS</text>
    ${sampleBadge}
    ${towers}
  `;

  const extraCss = `
    @keyframes dropBlock {
      0%, 4% { opacity: 0; transform: translateY(-28px); }
      14%, 85% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(-10px); }
    }
    @keyframes fadeVal {
      0%, 6% { opacity: 0; }
      18%, 85% { opacity: 1; }
      95%, 100% { opacity: 0; }
    }
    .drop-block { animation: dropBlock 12s cubic-bezier(0.22, 1, 0.36, 1) infinite; }
    .fade-val { animation: fadeVal 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

// 5. LANGUAGES CARD (630x330, half width)
async function renderLanguages(data, isSample, mode) {
  const p = PALETTES[mode];
  const width = 630;
  const height = 330;
  const topLangs = data.languages.slice(0, 5);
  const totalSize = topLangs.reduce((s, l) => s + l.size, 0) || 1;
  const pcts = topLangs.map((l) => ({
    name: l.name,
    pct: Math.max(1, Math.round((l.size / totalSize) * 100)),
  }));
  // Normalize to 100 squares
  let sum = pcts.reduce((s, l) => s + l.pct, 0);
  if (pcts.length > 0) pcts[0].pct += 100 - sum;

  const textUsed = `LANGUAGES Sample data ${pcts.map((l) => `${l.name} ${l.pct}%`).join(' ')}`;
  const fontCss = await embedFontsCss(textUsed);

  // Assign each of 100 squares to a language shade
  const squareLangIdx = [];
  pcts.forEach((l, idx) => {
    for (let k = 0; k < l.pct && squareLangIdx.length < 100; k++) {
      squareLangIdx.push(idx);
    }
  });
  while (squareLangIdx.length < 100) squareLangIdx.push(0);

  const langShades = [p.squares[4], p.squares[3], p.squares[2], p.squares[1], p.squares[0]];
  const cell = 18;
  const gap = 4;
  const gridX = 40;
  const gridY = 76;

  let gridRects = '';
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gridX + c * (cell + gap);
    const y = gridY + r * (cell + gap);
    const fill = langShades[squareLangIdx[i] % langShades.length];
    const delay = (i * 0.018).toFixed(2);
    gridRects += `<rect class="lang-sq" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3.5" fill="${fill}" style="animation-delay:${delay}s" />\n`;
  }

  let legend = '';
  pcts.forEach((l, i) => {
    const ly = 96 + i * 40;
    const fill = langShades[i % langShades.length];
    legend += `
      <rect x="305" y="${ly - 13}" width="14" height="14" rx="3" fill="${fill}" />
      <text class="mono txt" x="330" y="${ly}" font-size="15" font-weight="700">${escXml(l.name)}</text>
      <text class="mono sec" x="590" y="${ly}" font-size="14" text-anchor="end">${l.pct}%</text>
    `;
  });

  const sampleBadge = isSample
    ? `<text class="mono sec" x="${width - 32}" y="42" font-size="12" text-anchor="end">Sample data</text>`
    : '';

  const body = `
    <text class="mono sec" x="32" y="42" font-size="14" font-weight="700">LANGUAGES (100 SQUARES = 100%)</text>
    ${sampleBadge}
    <g>${gridRects}</g>
    <g>${legend}</g>
  `;

  const extraCss = `
    @keyframes popLang {
      0%, 4% { opacity: 0; transform: scale(0.3); }
      12%, 85% { opacity: 1; transform: scale(1); }
      95%, 100% { opacity: 0; transform: scale(0.3); }
    }
    .lang-sq { transform-box: fill-box; transform-origin: center; animation: popLang 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

// 6. STREAK CARD (1280x290)
async function renderStreak(data, isSample, mode) {
  const p = PALETTES[mode];
  const width = 1280;
  const height = 290;
  const cal = data.calendar;
  const textUsed = `CONTRIBUTION STREAK Total Contributions Current Streak Longest Streak days Sample data ${cal.totalContributions} ${cal.streaks.current.length} ${cal.streaks.longest.length} ${cal.streaks.longest.start || ''} ${cal.streaks.longest.end || ''}`;
  const fontCss = await embedFontsCss(textUsed);

  const cell = 13;
  const gap = 3;
  const gx = 40;
  const gy = 84;
  const lStart = cal.streaks.longest.start;
  const lEnd = cal.streaks.longest.end;

  let graphRects = '';
  let streakIdx = 0;
  cal.weeks.slice(-53).forEach((w, wi) => {
    w.contributionDays.forEach((d, di) => {
      const x = gx + wi * (cell + gap);
      const y = gy + di * (cell + gap);
      const cnt = d.contributionCount;
      const lvl = cnt === 0 ? 0 : cnt <= 2 ? 1 : cnt <= 4 ? 2 : cnt <= 7 ? 3 : 4;
      const isLongest = lStart && lEnd && d.date >= lStart && d.date <= lEnd;
      if (isLongest) {
        const delay = (1.1 + streakIdx * 0.06).toFixed(2);
        streakIdx += 1;
        graphRects += `<rect class="streak-sq" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" style="--base:${p.squares[lvl]}; --lit:${p.squares[4]}; animation-delay:${delay}s" />\n`;
      } else {
        const delay = (wi * 0.015).toFixed(2);
        graphRects += `<rect class="cal-sq" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" fill="${p.squares[lvl]}" style="animation-delay:${delay}s" />\n`;
      }
    });
  });

  const statX = 928;
  const longestDates = lStart && lEnd ? `${lStart} -> ${lEnd}` : 'No streak yet';
  const sampleBadge = isSample
    ? `<text class="mono sec" x="${width - 40}" y="42" font-size="12" text-anchor="end">Sample data</text>`
    : '';

  const body = `
    <text class="mono sec" x="40" y="42" font-size="14" font-weight="700">CONTRIBUTION STREAK</text>
    ${sampleBadge}
    <g>${graphRects}</g>
    <line x1="904" y1="68" x2="904" y2="250" stroke="${p.border}" stroke-width="1.5" />
    <text class="mono sec" x="${statX}" y="94" font-size="13">TOTAL CONTRIBUTIONS</text>
    <text class="mono txt" x="${statX}" y="122" font-size="26" font-weight="700">${cal.totalContributions}</text>
    <text class="mono sec" x="${statX}" y="160" font-size="13">CURRENT STREAK</text>
    <text class="mono txt" x="${statX}" y="186" font-size="22" font-weight="700">${cal.streaks.current.length} days</text>
    <text class="mono sec" x="${statX}" y="224" font-size="13">LONGEST STREAK</text>
    <text class="mono" x="${statX}" y="250" font-size="22" font-weight="700" fill="${p.squares[4]}">${cal.streaks.longest.length} days</text>
    <text class="mono sec" x="${statX}" y="270" font-size="12">${escXml(longestDates)}</text>
  `;

  const extraCss = `
    @keyframes calPop {
      0%, 3% { opacity: 0; }
      10%, 86% { opacity: 1; }
      95%, 100% { opacity: 0; }
    }
    @keyframes streakLit {
      0%, 8% { fill: var(--base); opacity: 0.25; }
      22%, 86% { fill: var(--lit); opacity: 1; }
      95%, 100% { fill: var(--base); opacity: 0.25; }
    }
    .cal-sq { animation: calPop 12s ease-in-out infinite; }
    .streak-sq { animation: streakLit 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

// 7. PROJECTS HEADING & CARDS
async function renderProjectsHeading(mode) {
  const p = PALETTES[mode];
  const width = 1280;
  const height = 76;
  const fontCss = await embedFontsCss('PROJECTS');
  const sqs = [0, 1, 2, 3, 4]
    .map((lvl, i) => `<rect class="hsq" x="${40 + i * 18}" y="29" width="14" height="14" rx="3" fill="${p.squares[lvl]}" style="animation-delay:${(i * 0.1).toFixed(2)}s" />`)
    .join('');

  const body = `
    ${sqs}
    <text class="mono txt" x="142" y="42" font-size="16" font-weight="700">PROJECTS</text>
  `;
  const extraCss = `
    @keyframes pulseSq { 0%, 100% { opacity: 0.5; } 30%, 80% { opacity: 1; } }
    .hsq { animation: pulseSq 12s ease-in-out infinite; }
  `;
  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

async function renderProjectCard(proj, idx, mode) {
  const p = PALETTES[mode];
  const width = 630;
  const height = 200;
  const textUsed = `${proj.name} ${proj.description} ${proj.language} ${proj.tags.join(' ')}`;
  const fontCss = await embedFontsCss(textUsed);

  // Word-wrap description into 2 lines max
  const words = proj.description.split(' ');
  const lines = ['', ''];
  let li = 0;
  for (const w of words) {
    if ((lines[li] + ' ' + w).trim().length > 56 && li === 0) li = 1;
    lines[li] = (lines[li] + ' ' + w).trim();
  }

  let tagsSvg = '';
  let tx = 200;
  proj.tags.slice(0, 3).forEach((t, ti) => {
    const tw = t.length * 8.5 + 18;
    tagsSvg += `
      <rect x="${tx}" y="148" width="${tw}" height="24" rx="5" fill="${p.squares[0]}" />
      <text class="mono sec" x="${tx + tw / 2}" y="164" font-size="12" text-anchor="middle">${escXml(t)}</text>
    `;
    tx += tw + 8;
  });

  const accentRow = Array.from({ length: 12 }, (_, i) => {
    const delay = (idx * 0.2 + i * 0.06).toFixed(2);
    return `<rect class="psq" x="${32 + i * 14}" y="24" width="10" height="10" rx="2" fill="${p.squares[(i % 4) + 1]}" style="animation-delay:${delay}s" />`;
  }).join('');

  const body = `
    ${accentRow}
    <text class="mono txt" x="32" y="68" font-size="20" font-weight="700">${escXml(proj.name)}</text>
    <text class="mono sec" x="32" y="98" font-size="14">${escXml(lines[0])}</text>
    <text class="mono sec" x="32" y="120" font-size="14">${escXml(lines[1])}</text>
    <circle cx="39" cy="160" r="6" fill="${p.squares[3]}" />
    <text class="mono txt" x="54" y="164" font-size="13" font-weight="700">${escXml(proj.language)}</text>
    ${tagsSvg}
  `;

  const extraCss = `
    @keyframes pPop { 0%, 5% { opacity: 0; } 18%, 85% { opacity: 1; } 95%, 100% { opacity: 0; } }
    .psq { animation: pPop 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

// 8. LINK BUTTONS (295x110)
async function renderLinkCard(link, idx, mode) {
  const p = PALETTES[mode];
  const width = 295;
  const height = 110;
  const textUsed = `${link.label} ${link.value}`;
  const fontCss = await embedFontsCss(textUsed);
  const iconPath = getIconPath(link.icon);
  const delay = (idx * 0.15).toFixed(2);

  const iconSvg = iconPath
    ? `<svg x="28" y="35" width="36" height="36" viewBox="0 0 24 24"><path d="${iconPath}" fill="${p.squares[3]}" /></svg>`
    : `<rect x="30" y="37" width="32" height="32" rx="6" fill="${p.squares[3]}" />`;

  const body = `
    <g class="link-grp" style="animation-delay:${delay}s">
      ${iconSvg}
      <text class="mono txt" x="82" y="50" font-size="18" font-weight="700">${escXml(link.label)}</text>
      <text class="mono sec" x="82" y="74" font-size="13">${escXml(link.value)}</text>
    </g>
  `;

  const extraCss = `
    @keyframes lPop { 0%, 5% { opacity: 0; transform: translateY(6px); } 18%, 85% { opacity: 1; transform: translateY(0); } 95%, 100% { opacity: 0; transform: translateY(6px); } }
    .link-grp { animation: lPop 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

// 9. FOOTER CARD (1280x110)
async function renderFooter(mode) {
  const p = PALETTES[mode];
  const width = 1280;
  const height = 110;
  const textUsed = '$ git push origin main Everything up-to-date';
  const fontCss = await embedFontsCss(textUsed);

  const sqCount = 34;
  let bar = '';
  for (let i = 0; i < sqCount; i++) {
    const x = 350 + i * 16;
    const delay = (0.2 + i * 0.04).toFixed(2);
    const fill = p.squares[1 + (i % 4)];
    bar += `<rect class="f-sq" x="${x}" y="47" width="12" height="14" rx="2.5" fill="${fill}" style="animation-delay:${delay}s" />\n`;
  }

  const body = `
    <text class="mono txt" x="40" y="60" font-size="16" font-weight="700">$ git push origin main</text>
    <g>${bar}</g>
    <text class="mono uptodate" x="1240" y="60" font-size="16" font-weight="700" text-anchor="end" fill="${p.squares[4]}">Everything up-to-date</text>
  `;

  const extraCss = `
    @keyframes fPop { 0%, 5% { opacity: 0; } 14%, 85% { opacity: 1; } 95%, 100% { opacity: 0; } }
    @keyframes donePop { 0%, 18% { opacity: 0; } 26%, 85% { opacity: 1; } 95%, 100% { opacity: 0; } }
    .f-sq { animation: fPop 12s ease-in-out infinite; }
    .uptodate { animation: donePop 12s ease-in-out infinite; }
  `;

  return wrapSvg({ width, height, palette: p, fontCss, extraCss, body });
}

function buildPicture(name, alt, widthAttr) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg">
  <img alt="${escXml(alt)}" src="profile/cards/${name}-dark.svg" width="${widthAttr}">
</picture>`;
}

function buildReadme(config) {
  const projectPairs = [];
  for (let i = 0; i < config.projects.length; i += 2) {
    const row = config.projects.slice(i, i + 2).map((proj, j) => {
      const idx = i + j;
      return `<a href="${escXml(proj.url)}">${buildPicture(`project-${idx}`, `${proj.name} project card`, '49%')}</a>`;
    });
    projectPairs.push(`<p align="center">\n  ${row.join('\n  ')}\n</p>`);
  }

  const linkRow = config.links
    .map((l, idx) => `<a href="${escXml(l.url)}">${buildPicture(`link-${idx}`, `${l.label} link`, '23%')}</a>`)
    .join('\n  ');

  return `<div align="center">

${buildPicture('header', `${config.name} header card`, '100%')}

${buildPicture('about', 'About git log card', '100%')}

${buildPicture('stack', 'Tech stack card', '100%')}

<p align="center">
  ${buildPicture('stats', 'GitHub stats card', '49%')}
  ${buildPicture('languages', 'Languages breakdown card', '49%')}
</p>

${buildPicture('streak', 'Contribution streak card', '100%')}

${buildPicture('projects-heading', 'Projects heading', '100%')}

${projectPairs.join('\n\n')}

<p align="center">
  ${linkRow}
</p>

${buildPicture('footer', 'Git push footer card', '100%')}

</div>
`;
}

async function main() {
  await loadFonts();
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));

  let data = SAMPLE_DATA;
  let isSample = true;
  try {
    const raw = await fs.readFile(dataPath, 'utf8');
    data = JSON.parse(raw);
    isSample = false;
  } catch {
    // Use sample data when github.json doesn't exist yet
  }

  const faceGrid = await loadFaceGrid(config.photo);
  await fs.mkdir(cardsDir, { recursive: true });

  for (const mode of ['light', 'dark']) {
    const writes = [
      ['header', await renderHeader(config, mode, faceGrid)],
      ['about', await renderAbout(config, mode)],
      ['stack', await renderStack(config, mode)],
      ['stats', await renderStats(data, isSample, mode)],
      ['languages', await renderLanguages(data, isSample, mode)],
      ['streak', await renderStreak(data, isSample, mode)],
      ['projects-heading', await renderProjectsHeading(mode)],
      ['footer', await renderFooter(mode)],
    ];

    for (let i = 0; i < config.projects.length; i++) {
      writes.push([`project-${i}`, await renderProjectCard(config.projects[i], i, mode)]);
    }
    for (let i = 0; i < config.links.length; i++) {
      writes.push([`link-${i}`, await renderLinkCard(config.links[i], i, mode)]);
    }

    await Promise.all(
      writes.map(([name, svg]) => fs.writeFile(path.join(cardsDir, `${name}-${mode}.svg`), svg, 'utf8'))
    );
  }

  await fs.writeFile(path.join(rootDir, 'README.md'), buildReadme(config), 'utf8');
  console.log(`Rendered cards (${isSample ? 'sample data' : 'live GitHub data'}) and README.md.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
