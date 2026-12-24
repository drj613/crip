// node render.js sheet <w> <h> <out.jpg> <t0> <t1> <step> [cols]   a contact sheet
// node render.js video <w> <h> <out.mkv> <frame0> <frame1>         a run of frames, at 30 fps
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const [mode, w, h, out, a, b, c, d] = process.argv.slice(2).map((x, i) => (i === 0 || i === 3 ? x : +x)), FPS = 30;
const times = []; if (mode === 'sheet') for (let t = a; t < b; t += c) times.push(t); else for (let f = a; f < b; f++) times.push(f / FPS);
const cols = d || 6, input = ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(FPS), '-i', '-'];
const args = mode === 'sheet' ? [...input, '-vf', `scale=${w > h ? 480 : 270}:-2:flags=area,tile=${cols}x${Math.ceil(times.length / cols)}:padding=4`, '-frames:v', '1', '-q:v', '3', out]
  : [...input, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '6', '-pix_fmt', 'yuv444p', out];
const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] }), types = { '.js': 'text/javascript', '.html': 'text/html', '.woff2': 'font/woff2' };
const srv = http.createServer((q, s) => {
  if (q.method === 'POST') { const parts = []; q.on('data', (x) => parts.push(x)); q.on('end', () => { ff.stdin.write(Buffer.concat(parts), () => s.end()); }); return; }
  const f = path.join(__dirname, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(__dirname) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
}).listen(0, '127.0.0.1', async () => {
  const br = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await br.newPage({ viewport: { width: w, height: h } });
  let bad = 0; p.on('console', (m) => { if (!/ReadPixels/.test(m.text())) console.log(m.text()); }); p.on('pageerror', (e) => { bad = 1; console.log('ERR', e.message); });
  await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?render&w=${w}&h=${h}`); await p.waitForFunction('window.ready', null, { timeout: 60000 }).catch(() => { bad = 1; });
  const t0 = Date.now(); if (!bad) for (const t of times) await p.evaluate((t) => send(t, '/frame'), t);
  await p.evaluate(() => window.busy);
  console.log(`${times.length} frames, ${((Date.now() - t0) / times.length).toFixed(0)} ms each`); await br.close(); srv.close(); ff.stdin.end(); ff.on('close', (k) => process.exit(k || bad));
});
