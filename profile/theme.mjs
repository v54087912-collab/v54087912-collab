export const PALETTES = {
  light: {
    card: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    secondary: '#7A5E5A',
    squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    // 7 shades for 40x40 portrait: index 0 is background (empty), 1..6 light -> dark
    faceShades: ['#F1E2DD', '#F9DAD5', '#F4ACA4', '#EC6E65', '#E1141A', '#B50E14', '#6E070A'],
    highlight: '#FF7A7E',
  },
  dark: {
    card: '#140A0B',
    border: '#2E1A1C',
    text: '#FBF3EC',
    secondary: '#A98F8B',
    squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    // Flipped shades for dark mode so facial highlights stay bright and shadows stay deep
    faceShades: ['#24100F', '#4A0C10', '#7D1016', '#B51218', '#E1141A', '#FF6368', '#FBF3EC'],
    highlight: '#FF9E9F',
  },
};

export function escXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(7, '0').slice(0, 7);
}

export function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
