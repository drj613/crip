import { T, B, FOUND } from './timeline.js';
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


const RED = '#DC1F3A', BLUE = '#2F6BFF', PALE = '#7FA6FF', BONE = '#F3F0EA', INK = '#0A0A0A', GREY = '#A8A195', GOLD = '#D1BC8C';
const cl = (x) => Math.min(1, Math.max(0, x)), ramp = (t, a, b) => cl((t - a) / (b - a)), outC = (x) => 1 - (1 - x) ** 3;

// Points inside the letters of the wordmark, on a hex grid: where the swarm settles. x and y are in units of its width.
export function letterPoints(text, step) {
  const c = document.createElement('canvas'); c.width = 1400; c.height = 1000; const g = c.getContext('2d', { willReadFrequently: true });
  g.font = '620px Anton'; g.letterSpacing = '22px'; g.fillText(text, 100, 700); const d = g.getImageData(0, 0, 1400, 1000).data, on = (x, y) => d[(Math.round(y) * 1400 + Math.round(x)) * 4 + 3] > 127;
  let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0; for (let y = 0; y < 1000; y += 2) for (let x = 0; x < 1400; x += 2) if (on(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0, s = step * w, r = s * .30, pts = [];
  for (let j = 0, y = y0 + s * .45; y < y1; y += s * .866, j++) for (let x = x0 + s * .45 + (j % 2) * s / 2; x < x1; x += s) if (on(x, y) && on(x - r, y) && on(x + r, y)) pts.push([(x - (x0 + x1) / 2) / w, ((y0 + y1) / 2 - y) / w]);
  return { pts, step, h: (y1 - y0) / w };
}

export function createType(g, W, H) {
  const tall = H > W;
  const L = tall ? { x: 84, y: 1200, word: 250, line: 50, gap: 74, maxW: 912, tag: 42 } : { x: 120, y: 350, word: 270, line: 54, gap: 78, maxW: 800, tag: 42 };
  const mono = (px, w = 500) => { g.font = `${w} ${px}px Plex`; }, wide = (s, px) => { mono(px); return g.measureText(s).width; };

  function scrim(a) {
    if (a <= 0) return; const s = tall ? g.createLinearGradient(0, 1000, 0, 1450) : g.createLinearGradient(0, 0, 1080, 0);
    if (tall) { s.addColorStop(0, 'rgba(8,6,6,0)'); s.addColorStop(.5, `rgba(8,6,6,${.72 * a})`); s.addColorStop(1, `rgba(8,6,6,${.86 * a})`); g.fillStyle = s; g.fillRect(0, 1000, W, H - 1000); }
    else { s.addColorStop(0, `rgba(8,6,6,${.90 * a})`); s.addColorStop(.62, `rgba(8,6,6,${.78 * a})`); s.addColorStop(1, 'rgba(8,6,6,0)'); g.fillStyle = s; g.fillRect(0, 0, 1080, H); }
  }
  // Text typed at a steady rate, with a block cursor while it runs. `parts` is [[text, colour], ...].
  function typed(parts, x, y, px, t, t0, rate = 48) {
    if (t < t0) return false; mono(px); g.textBaseline = 'alphabetic'; let n = Math.floor((t - t0) * rate) + 1, cx = x; const all = parts.reduce((a, p) => a + p[0].length, 0), cw = g.measureText('m').width;
    for (const [s, c] of parts) { const k = s.slice(0, n); g.fillStyle = c; g.fillText(k, cx, y); cx += k.length * cw; n -= s.length; if (n <= 0) break; }
    if ((t - t0) * rate < all + 4) { g.fillStyle = BONE; g.fillRect(cx + px * .08, y - px * .78, px * .5, px * .95); }
    return true;
  }
  // One heavy word in a torn bar, slammed down. Its edge crawls for a moment, then sets.
  function word(s, t, t0, color, x = L.x, y = L.y, size = L.word, maxW = L.maxW) {
    if (t < t0) return y; g.font = `${size}px Anton`; const pad = size * .10; let w = g.measureText(s).width, k = Math.min(1, (maxW - pad * 2) / w), px = size * k; const p = px * .10, cap = px * .865, u = t - t0;
    w *= k; const z = 1 + .30 * (1 - outC(cl(u / .16))), bw = w + p * 2, bh = cap + p * 2;
    g.save(); g.translate(x + bw / 2, y + bh / 2); g.scale(z, z); g.translate(-bw / 2, -bh / 2); torn(g, 0, 0, bw, bh, color, 5 + (u < .5 ? Math.floor(u * 12) * 13 : 0), .6);
    g.font = `${px}px Anton`; g.textBaseline = 'alphabetic'; g.fillStyle = INK; g.fillText(s, p, p + cap); g.restore(); return y + bh;
  }
  // The word, then its captions.
  function beat(s, t, t0, caps, color = BLUE) { const y = word(s, t, t0, color); caps.forEach(([text, c, at, off], i) => { if (off === undefined || t < off) typed([[text, c]], L.x, y + L.gap * (1.1 + (caps[i][4] ?? i)), L.line, t, at); }); }

  // A call's name, tied to its cell, and what it answered.
  function tag(pin, name, t, t0, answer = null, up = 1) {
    if (!pin || t < t0) return; const px = L.tag, x = pin.x * W, y = pin.y * H, len = (tall ? 300 : 215) * up, k = outC(cl((t - t0) / .22)); const w = wide(name, px) + px * .86, aw = answer ? wide(answer.text, px) + px * .86 : 0;
    const total = w + aw, m = tall ? 60 : 70, h = px * 1.6, tx = Math.min(Math.max(x - w / 2, tall ? m : 40), W - total - m), ty = Math.max(y - len * k, tall ? 190 : 70);
    g.strokeStyle = BONE; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x, y); g.lineTo(Math.min(Math.max(x, tx + 20), tx + w - 20), ty); g.stroke(); g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = BONE; g.fill();
    if (k < .5) return; torn(g, tx, ty - h / 2, w, h, RED, 9); mono(px); g.textBaseline = 'alphabetic'; g.fillStyle = INK; g.fillText(name, tx + px * .43, ty + px * .32);
    if (answer && t >= answer.at) { const u = t - answer.at, z = 1 + .28 * (1 - outC(cl(u / .15))); g.save(); g.translate(tx + w + aw / 2, ty); g.scale(z, z); torn(g, -aw / 2, -h / 2, aw, h, answer.color, 21 + (u < .4 ? Math.floor(u * 14) * 7 : 0)); g.fillStyle = INK; g.fillText(answer.text, -aw / 2 + px * .43, px * .32); g.restore(); }
  }
  // An ECG line that spikes once and goes flat.
  function ecg(t) {
    const y = tall ? 1740 : 935, u = t - T.crash, head = W * cl(u / .75), sx = W * .5; g.strokeStyle = BONE; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); g.moveTo(0, y);
    const s = (k) => k * (tall ? 200 : 240); for (const [dx, dy] of [[-.30, 0], [-.24, -.12], [-.18, 0], [-.10, .10], [0, -.62], [.09, .30], [.16, 0]]) { const px = sx + s(dx) * 1.6; if (px > head) break; g.lineTo(px, y + s(dy)); }
    if (head > sx + s(.16) * 1.6 || head < sx - s(.30) * 1.6) g.lineTo(head, y); g.stroke();
  }

  const code = (px) => tall ? px * .82 : px;
  return (t, pins) => {
    const answered = (text, at, color = BONE) => ({ text, at, color });
    if (t < T.spawn) {
      scrim(ramp(t, .5, 1)); const px = tall ? 90 : 88, y = tall ? 1330 : 520;
      ['Payments.charge', 'Fs.rename', 'Bank.pay_out'].forEach((n, i) => { const k = T.oks[i]; if (t < k + B * .95) tag(pins['call' + i], n, t, k - B, answered('ok', k), tall ? .75 : .85); });
      typed([['your tests pass.', BONE]], L.x, y, px, t, T.pass, 26); typed([['so did ours.', GREY]], L.x, y + px * 1.35, px, t, T.ours, 26);
    } else if (t < T.refuse) {
      scrim(1); const px = tall ? 78 : 80, y = tall ? 1300 : 430, done = T.spawn + .95;
      if (t >= done) { const cw = wide('m', px), u = t - done; torn(g, L.x + cw * 7.8, y - px * .92, cw * 10.4, px * 1.28, BLUE, 5 + (u < .5 ? Math.floor(u * 12) * 13 : 0), .8); }
      typed(t >= done ? [['@derive', GREY], ['(', GREY], ['crip.Rival', INK], [')', GREY]] : [['@derive(', GREY], ['crip.Rival', PALE], [')', GREY]], L.x, y, px, t, T.spawn + .1, 26);
      const p2 = code(tall ? 60 : 54); typed([['pub service ', RED], ['Payments', BONE], [' {', GREY]], L.x, y + px * 1.25, p2, t, done + .05, 60);
      typed([['turns your services', PALE]], L.x, y + px * 1.25 + (tall ? 130 : 150), L.line + 4, t, T.against, 40); typed([['against your code.', PALE]], L.x, y + px * 1.25 + (tall ? 130 : 150) + L.gap, L.line + 4, t, T.against + .56, 40);
    } else if (t < T.repeat) { scrim(1); tag(pins.a, 'Payments.charge', t, T.refuse + .4, answered('Declined', T.block + .75, BLUE)); beat('REFUSE', t, T.refuse, [['the charge never ran.', BONE, T.block], ['it reported Declined.', PALE, T.block + .75]]); }
    else if (t < T.outage) { scrim(1); if (t < T.tear) tag(pins.a, 'Payments.charge', t, T.repeat + .1); else { tag(pins.a, 'charge', t, T.tear, answered('ok', T.tear + .4), .8); tag(pins.b, 'charge', t, T.tear, null, tall ? .55 : .9); } beat('REPEAT', t, T.repeat, [['the charge went through.', BONE, T.repeat + .5], ['twice.', PALE, T.tear]]); }
    else if (t < T.crash) { scrim(1); beat('OUTAGE', t, T.outage, [['and it stays down.', BONE, T.outage + .3]]); }
    else if (t < T.cut) { scrim(1); ecg(t); beat('CRASH', t, T.crash, [['nothing more runs.', BONE, T.freeze]]); }
    else if (t < T.lie) { scrim(1); beat('POWER CUT', t, T.cut, [['unflushed writes, gone.', BONE, T.dark]]); }
    else if (t < T.report) {
      scrim(1); if (t < T.again) tag(pins.a, 'Payments.charge', t, T.lie + .55, t >= T.flip ? answered('Timeout', T.flip, BLUE) : answered('ok', T.ok)); else { tag(pins.a, 'call 1', t, T.again, null, .8); tag(pins.b, 'call 2', t, T.land - .1, null, tall ? .55 : .9); }
      beat('LIE', t, T.lie, [['the charge went through.', BONE, T.ok], ['it reported Timeout.', PALE, T.flip], ['so it charged again.', BONE, T.again]]);
    } else if (t < T.fix) {
      const t0 = T.report, y0 = tall ? 430 : 130, b = word('BROKEN', t, t0, RED, L.x, y0, tall ? 260 : 210, 1400), h = tall ? 63 : 78; typed([['customer charged 2 times', BONE]], L.x, b + h * 1.5, h, t, t0 + .3, 60);
      const px = tall ? 35 : 46, lh = px * 1.62; let y = b + h * 1.5 + lh * 1.9, at = t0 + .8; const row = (parts, dx = 0) => { typed(parts, L.x + dx, y, px, t, at, 120); y += lh; at += .16; };
      if (tall) { row([['crip: naive checkout:', GREY]]); row([['1 call, 5 attacks, 2 broke it', GREY]]); } else row([['crip: naive checkout: 1 call, 5 attacks, 2 broke it', GREY]]);
      y += lh * .4; row([['call 1  Payments.charge', BONE]]); row([['<- lied: it worked, but reported Timeout', PALE]], wide('  ', px)); row([['call 2  Payments.charge', BONE]]); y += lh * .4; row([['replay with only: ', GREY], ['"1:lie:Timeout"', PALE]]);
    } else if (t < T.found) {
      scrim(1); const px = 44, x = L.x, y = tall ? 1270 : 400, cw = wide('m', px), k = t >= T.key;
      typed([['the fix: send a key.', GREY]], x, y - px * 2.0, L.line, t, T.fix + .1, 40);
      if (k) { g.fillStyle = 'rgba(220,31,58,.16)'; g.fillRect(x - 20, y - px * 1.05, cw * 34 + 40, px * 1.5); typed([['let ', RED], ['key', BONE], [' = ', GREY], ['"charge:$order"', GOLD]], x, y, px, t, T.key, 90); }
      const y2 = y + px * 1.6; typed([['Payments.charge', BONE], ['(', GREY], ['order, cents, ', BONE], ...(k ? [] : [['""', GOLD], [')', GREY]])], x, y2, px, t, T.fix + .4, 60);
      if (k) { const u = t - T.key, at = x + cw * 30; torn(g, at - cw * .18, y2 - px * .95, cw * 3.36, px * 1.3, RED, 5 + (u < .4 ? Math.floor(u * 12) * 13 : 0), .8); mono(px); g.fillStyle = INK; g.fillText('key', at, y2); g.fillStyle = GREY; g.fillText(')', at + cw * 3.3, y2); }
      if (t < T.zero) typed([['same 5 attacks.', PALE]], x, y2 + L.gap * 1.6, L.line, t, T.bounces[0] - .1, 40); else word('0 BROKE IT', t, T.zero, RED, x, y2 + L.gap * .75, tall ? 200 : 210, tall ? 912 : 760);
    } else if (t < T.end) {
      scrim(1); const n = Math.max(2, Math.min(FOUND.bugs, 1 + Math.floor((t - T.found) / T.tally * FOUND.bugs))), size = tall ? 160 : 216, cap = tall ? 62 : 82, y0 = tall ? 1134 : 196, px = L.line;
      typed([['so far, crip has found', GREY]], L.x, y0, px, t, T.found - .2, 60); let y = word(`${n} BUGS`, t, T.found, BLUE, L.x, y0 + (tall ? 26 : 36), size) + cap;
      typed([[`reported in ${FOUND.projects.length} projects.`, t < T.mended ? GREY : BONE]], L.x, y, px, t, T.found + T.tally + .05, 60);
      if (t < T.mended) { const p2 = tall ? 52 : 48, lh = tall ? 63 : 76, col = wide(' '.repeat(10), p2); FOUND.projects.forEach((name, i) => typed([[name, BONE]], L.x + (i % 2) * col, y + (tall ? 72 : 96) + Math.floor(i / 2) * lh, p2, t, T.names + i * B / 4, 90)); }
      y = word(`${FOUND.fixed} FIXED`, t, T.mended, RED, L.x, y + (tall ? 34 : 62), size); typed([[`${FOUND.bugs - FOUND.fixed} still open.`, PALE]], L.x, y + cap, px, t, T.mended + .9, 40);
    } else {
      const mid = (parts, y, px, t0, rate) => typed(parts, (W - wide(parts.map((p) => p[0]).join(''), px)) / 2, y, px, t, t0, rate), y = tall ? 1210 : 765;
      const s = g.createLinearGradient(0, y - 220, 0, y + 60); s.addColorStop(0, 'rgba(8,6,6,0)'); s.addColorStop(1, `rgba(8,6,6,${.8 * ramp(t, T.formed - .3, T.formed)})`); g.fillStyle = s; g.fillRect(0, y - 220, W, H);
      mid([['systematic fault injection for Blood.', BONE]], y, tall ? 40 : 52, T.formed, 60);
      const px = tall ? 37 : 46, ln = 'blood pkg add github:drj613/crip@v0.5.0', w = wide(ln, px), a = ramp(t, T.install - .1, T.install), yy = y + (tall ? 130 : 116); if (a > 0) { g.globalAlpha = a; g.fillStyle = '#1A1714'; g.fillRect((W - w) / 2 - (tall ? 28 : 44), yy - px * 1.35, w + (tall ? 56 : 88), px * 2.3); g.globalAlpha = 1; }
      mid([['blood pkg add ', BONE], ['github:drj613/crip', '#FF4258'], ['@v0.5.0', BONE]], yy, px, T.install, 60); mid([['early and experimental.', GREY]], yy + (tall ? 120 : 108), tall ? 34 : 36, T.install + .8, 60);
    }
  };
}
