// node still.js <w> <h> <t> <out.png>
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const [w,h,t,out]=[+process.argv[2],+process.argv[3],+process.argv[4],process.argv[5]];
const types={'.js':'text/javascript','.html':'text/html','.woff2':'font/woff2'};
const srv=http.createServer((q,s)=>{const f=path.join(__dirname,decodeURIComponent(q.url.split('?')[0]));if(!f.startsWith(__dirname)||!fs.existsSync(f)){s.writeHead(404);return s.end()}s.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(s)}).listen(0,'127.0.0.1',async()=>{
 const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 const p=await b.newPage({viewport:{width:w,height:h}});p.on('console',m=>console.log(m.text()));p.on('pageerror',e=>console.log('ERR',e.message));
 await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?w=${w}&h=${h}`);await p.waitForFunction('window.ready',null,{timeout:60000});
 console.log('first',await p.evaluate(t=>draw(t),t),'next',await p.evaluate(t=>draw(t),t));
 await p.screenshot({path:out});await b.close();srv.close();});
