// Type and labels, drawn crisp over the dithered 3D. Sizes are chosen per shape so both read on a phone.
export const FONTS = `
@font-face{font-family:Anton;src:url(node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2)}
@font-face{font-family:Plex;font-weight:500;src:url(node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2)}`;
const rnd = (n) => { const x = Math.sin(n * 91.7 + 47.3) * 43758.5453; return x - Math.floor(x); };

// blood-lang.org's highlight: a bar whose edges look torn.
export function torn(g, x, y, w, h, color, seed = 1, rough = 1) {
  const step = h * .13, amp = h * .055 * rough; g.fillStyle = color; g.beginPath();
  let lvl = 0; const edge = (i) => { if (rnd(seed + i * 3.1) > .55) lvl = (rnd(seed + i) - .35) * 2 * amp; return lvl; };
  g.moveTo(x, y); for (let i = 0, a = x; a < x + w; a += step, i++) { const e = edge(i); g.lineTo(a, y - e); g.lineTo(Math.min(a + step, x + w), y - e); }
  for (let i = 0, b = y; b < y + h; b += step, i++) { const e = edge(i + 200); g.lineTo(x + w + e, b); g.lineTo(x + w + e, Math.min(b + step, y + h)); }
  for (let i = 0, a = x + w; a > x; a -= step, i++) { const e = edge(i + 400); g.lineTo(a, y + h + e); g.lineTo(Math.max(a - step, x), y + h + e); }
  for (let i = 0, b = y + h; b > y; b -= step, i++) { const e = edge(i + 600); g.lineTo(x - e, b); g.lineTo(x - e, Math.max(b - step, y)); }
  g.fill();
}

export function drawAttack(g, W, H) {
  const tall = H > W, BLUE = '#2F6BFF', BONE = '#F3F0EA', INK = '#0A0A0A';
  const o = tall ? { x: 84, y: 1215, word: 250, line: 50, gap: 74, tag: 38 } : { x: 120, y: 355, word: 270, line: 54, gap: 78, tag: 42 };
  // darken behind the words
  const s = tall ? g.createLinearGradient(0, 1000, 0, 1500) : g.createLinearGradient(0, 0, 1080, 0);
  if (tall) { s.addColorStop(0, 'rgba(8,6,6,0)'); s.addColorStop(.5, 'rgba(8,6,6,.72)'); s.addColorStop(1, 'rgba(8,6,6,.86)'); g.fillStyle = s; g.fillRect(0, 1000, W, H - 1000); }
  else { s.addColorStop(0, 'rgba(8,6,6,.90)'); s.addColorStop(.55, 'rgba(8,6,6,.66)'); s.addColorStop(1, 'rgba(8,6,6,0)'); g.fillStyle = s; g.fillRect(0, 0, 1080, H); }
  g.textBaseline = 'alphabetic';
  g.font = `${o.word}px Anton`; const w = g.measureText('LIE').width, cap = o.word * .865, pad = o.word * .10;
  torn(g, o.x, o.y, w + pad * 2, cap + pad * 2, BLUE, 5, .6);
  g.fillStyle = INK; g.fillText('LIE', o.x + pad, o.y + pad + cap);
  g.font = `500 ${o.line}px Plex`; let y = o.y + cap + pad * 2 + o.gap * 1.15;
  g.fillStyle = BONE; g.fillText('the charge went through.', o.x, y); y += o.gap;
  g.fillStyle = '#7FA6FF'; g.fillText('it reported Timeout.', o.x, y);
}

// A call's name, tied to its cell. (x,y) is a point on the cell in pixels.
export function drawTag(g, W, H, x, y, text) {
  const tall = H > W, size = tall ? 42 : 42; g.font = `500 ${size}px Plex`;
  const w = g.measureText(text).width, ty = y - (tall ? 330 : 250), tx = Math.min(x - w / 2, W - w - (tall ? 90 : 110));
  g.strokeStyle = '#F3F0EA'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x, ty + size * .55); g.stroke();
  g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = '#F3F0EA'; g.fill();
  torn(g, tx - 18, ty - size * 1.05, w + 36, size * 1.6, '#DC1F3A', 9); g.fillStyle = '#0A0A0A'; g.fillText(text, tx, ty + size * .12);
}
