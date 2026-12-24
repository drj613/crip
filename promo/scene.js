// The bloodstream. Everything is a pure function of time `t`, so any frame can be rendered alone.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { B, T, FOUND } from './timeline.js';

export const RED = '#DC1F3A', BLUE = '#2F6BFF', BONE = '#E3E1DD', INK = '#0A0A0A';

const NOISE = /* glsl */`
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return vn(p)*.55+vn(p*2.1+7.)*.3+vn(p*4.3+3.)*.15;}`;

// Wet, glossy shading: near-black body, one cream softbox highlight, a hot rim. Shared by all bodies.
const SHADE = /* glsl */`
uniform vec3 uBase,uRim,uGlow; uniform float uFogNear,uFogFar,uGloss,uLit;
vec3 wet(vec3 n,vec3 v,vec3 p,float depth,float ao,float sp){
  vec3 L=normalize(vec3(-.45,.8,.55)), B=normalize(vec3(.5,-.75,-.15));
  float nl=max(dot(n,L),0.), nv=max(dot(n,v),0.);
  vec3 r=reflect(-v,n);
  float soft=smoothstep(.80,.965,dot(r,L));
  float strip=smoothstep(.90,.985,dot(r,normalize(vec3(.75,.45,.45))))*.35;
  float fres=pow(1.-nv,2.6);
  float under=pow(max(dot(n,B)*.5+.5,0.),3.);
  float g=fbm(p*9.)*.5+.5;
  vec3 c=uBase*(.10+.62*nl*nl+.16*nv)*g*ao;
  c+=uRim*(fres*(.35+.9*under)+under*.32)*ao;
  c+=vec3(1.,.93,.88)*(soft*.95+strip)*uGloss*sp;
  c+=uGlow;
  float f=smoothstep(uFogNear,uFogFar,depth);
  return mix(c*uLit,vec3(.012,.005,.006)*min(uLit,1.),f);
}`;

function material(base, rim, opts = {}) {
  return new THREE.ShaderMaterial({
    defines: opts.defines || {},
    uniforms: {
      uBase: { value: new THREE.Color(base) }, uRim: { value: new THREE.Color(rim) },
      uGlow: { value: new THREE.Color(0, 0, 0) }, uT: { value: 0 }, uLit: { value: 1 }, uArmor: { value: 0 }, uGloss: { value: opts.gloss ?? 1 },
      uFogNear: { value: opts.fogNear ?? 8 }, uFogFar: { value: opts.fogFar ?? 30 },
      uHits: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    },
    vertexShader: /* glsl */`
      ${NOISE}
      uniform float uT; uniform vec4 uHits[5];
      varying vec3 vN,vV,vP; varying float vD,vHit,vR;
      #ifdef INST
      attribute float seed;
      #ifdef RIVAL
      attribute float grow;
      #endif
      #endif
      vec3 bend(vec3 p,float s){
        #ifdef CELL
        // a soft, slightly floppy disc
        float a=atan(p.z,p.x);
        p.y+=.07*sin(a*2.+s*6.3+uT*1.3)*dot(p.xz,p.xz);
        p*=1.+.05*(vn(p*1.6+s*20.+uT*.25)-.5);
        #endif
        #ifdef HERO
        // rivals drag the membrane out towards themselves
        for(int i=0;i<5;i++){ vec3 d=uHits[i].xyz-p; float k=uHits[i].w; p+=normalize(d+1e-4)*k*exp(-dot(d,d)*11.); }
        #endif
        #ifdef RIVAL
        #ifdef INST
        { float l=length(p); p*=mix(min(l,.64),l,grow)/max(l,1e-4); }
        #endif
        p*=1.+.10*(vn(p*2.2+s*11.+uT*.9)-.5);
        #endif
        return p; }
      void main(){
        float s=0.;
        #ifdef INST
        s=seed;
        #endif
        vec3 nn=normalize(normal), tg=normalize(abs(nn.y)<.9?cross(nn,vec3(0,1,0)):cross(nn,vec3(1,0,0))), bt=cross(nn,tg);
        float e=.012; vec3 p=bend(position,s);
        vec3 n2=normalize(cross(bend(position+tg*e,s)-p,bend(position+bt*e,s)-p));
        if(dot(n2,nn)<0.) n2=-n2;
        vHit=0.;
        #ifdef HERO
        for(int i=0;i<5;i++){ vec3 d=uHits[i].xyz-position; vHit+=step(.001,uHits[i].w)*exp(-dot(d,d)*5.5); }
        #endif
        vec4 q=vec4(p,1.); vec3 nq=n2;
        #ifdef INST
        q=instanceMatrix*q; nq=mat3(instanceMatrix)*nq;
        #endif
        vec4 mv=modelViewMatrix*q; vP=position+s*3.; vR=length(position.xz); vN=normalize(normalMatrix*nq); vV=normalize(-mv.xyz); vD=-mv.z;
        gl_Position=projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`
      ${NOISE}${SHADE}
      uniform float uArmor;
      varying vec3 vN,vV,vP; varying float vD,vHit,vR;
      void main(){ vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n;
        float ao=1.;
        #ifdef CELL
        ao=mix(.22,1.,smoothstep(.10,.70,vR));
        #endif
        float sp=1.;
        #ifdef CELL
        sp=smoothstep(.50,.84,vR);
        #endif
        vec3 c=wet(n,normalize(vV),vP,vD,ao,sp);
        #ifdef HERO
        // bruising where a rival has hold
        float b=clamp(vHit*1.25,0.,1.); float nz=fbm(vP*4.); float vein=smoothstep(.475,.495,nz)*(1.-smoothstep(.505,.53,nz));
        c=mix(c,c*vec3(.18,.30,.9)+vec3(.01,.05,.26),b*b*.9); c+=vec3(.10,.36,1.)*vein*smoothstep(.05,.6,b)*1.3;
        #endif
        #ifdef HERO
        // hardened: a cream rim and a faint lattice
        { float e=pow(1.-max(dot(n,normalize(vV)),0.),2.2); vec2 k=abs(fract(vec2(atan(vP.z,vP.x)*3.82,vR*5.))-.5); float m=smoothstep(.44,.5,max(k.x,k.y))*smoothstep(.3,.6,vR);
          c+=uArmor*(vec3(1.,.90,.82)*e*.75+vec3(1.,.55,.45)*m*.16); }
        #endif
        gl_FragColor=vec4(c,1.); }`,
  });
}

// A red cell's real profile: a disc, thick at the edge and dimpled in the middle.
function cellGeometry(seg, ring) {
  const top = [], N = ring;
  for (let i = 0; i <= N; i++) {
    const x = Math.sin((i / N) * Math.PI / 2), r2 = x * x;
    top.push([x, Math.sqrt(Math.max(0, 1 - r2)) * (0.08 + 0.92 * r2 - 0.50 * r2 * r2)]);
  }
  const pts = [...top.map(([x, y]) => new THREE.Vector2(x, -y)), ...top.slice(0, -1).reverse().map(([x, y]) => new THREE.Vector2(x, y))];
  const g = new THREE.LatheGeometry(pts, seg); g.computeVertexNormals(); return g;
}

// A rival: a hard little ball covered in hooked spikes.
function rivalGeometry(detail, spikes, seed = 1) {
  let g = new THREE.IcosahedronGeometry(1, detail); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-5); const p = g.attributes.position, v = new THREE.Vector3();
  const dirs = [];
  for (let i = 0; i < spikes; i++) {
    const y = 1 - 2 * (i + 0.5) / spikes, a = i * 2.399963 + seed;
    dirs.push([new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)), 0.62 + 0.38 * Math.abs(Math.sin(i * 12.9 + seed))]);
  }
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize(); let r = 0.62;
    for (const [d, len] of dirs) { const c = Math.max(0, v.dot(d)); r += len * 0.62 * Math.pow(c, 70) + 0.10 * Math.pow(c, 14); }
    v.multiplyScalar(r); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return g;
}

const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const cl = (x) => Math.min(1, Math.max(0, x)), ramp = (t, a, b) => cl((t - a) / (b - a));
const sm = (x) => x * x * (3 - 2 * x), outC = (x) => 1 - (1 - x) ** 3, inC = (x) => x ** 3;
const mix = (a, b, k) => a + (b - a) * k;
const spring = (u, f = 3.2, d = 5) => (u <= 0 ? 0 : 1 - Math.exp(-d * u) * Math.cos(f * 2 * Math.PI * u)); // u in seconds
const kick = (t, t0, d = 7) => (t < t0 ? 0 : Math.exp(-(t - t0) * d));
// Blood moves in pumps: a surge on each beat, then a glide.
const pumped = (t) => { const n = Math.floor(t / B), f = t / B - n; return B * (n + 0.5 * f + 0.5 * (1 - (1 - f) ** 2.4)); };

// Far-off rivals: the same creature, cheaply.
function rivalLow(spikes, seed = 1) {
  const parts = [new THREE.IcosahedronGeometry(0.68, 3)];
  for (let i = 0; i < spikes; i++) {
    const y = 1 - 2 * (i + 0.5) / spikes, a = i * 2.399963 + seed, d = V(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y));
    const tip = 0.74 + 0.6 * (0.62 + 0.38 * Math.abs(Math.sin(i * 12.9 + seed))), c = new THREE.ConeGeometry(0.15, tip - 0.55, 7, 1, true).toNonIndexed();
    c.translate(0, (tip + 0.55) / 2, 0); c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d)); parts.push(c);
  }
  return mergeVertices(mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; })), 1e-4);
}

// Instances are declared afresh each frame, so a frame never depends on the one before.
class Pool {
  constructor(scene, geo, mat, n) {
    const g = geo.clone(); this.max = n; this.n = 0;
    this.seed = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); this.grow = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1);
    g.setAttribute('seed', this.seed); g.setAttribute('grow', this.grow);
    this.mesh = new THREE.InstancedMesh(g, mat, n); this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  add(m, seed, grow = 1) { if (this.n >= this.max) return; this.mesh.setMatrixAt(this.n, m); this.seed.setX(this.n, seed); this.grow.setX(this.n, grow); this.n++; }
  flush() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; this.mesh.instanceMatrix.needsUpdate = this.seed.needsUpdate = this.grow.needsUpdate = true; this.n = 0; }
}

export function createScene(renderer, W, H, letters) {
  const tall = H > W, scene = new THREE.Scene();
  scene.background = new THREE.Color(0.012, 0.005, 0.006);
  const FOV = tall ? 58 : 42, cam = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 80);
  const A = tall ? V(0.1, 1.35, 0) : V(2.35, 0, 0); // where the action sits, clear of the words

  // vessel
  const wallG = new THREE.CylinderGeometry(7.2, 7.2, 90, 160, 260, true); wallG.rotateX(Math.PI / 2);
  const wall = new THREE.Mesh(wallG, new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uBase: { value: new THREE.Color('#5a0817') }, uRim: { value: new THREE.Color('#8f1022') }, uGlow: { value: new THREE.Color(0, 0, 0) }, uT: { value: 0 }, uLit: { value: 1 }, uZ: { value: 0 }, uPulse: { value: 0 }, uGloss: { value: 0 }, uFogNear: { value: 5 }, uFogFar: { value: 30 } },
    vertexShader: `${NOISE} varying vec3 vN,vV,vP; varying float vD; uniform float uT,uZ,uPulse;
      vec3 f(vec3 p){ vec2 d=normalize(p.xy); float a=atan(p.y,p.x);
        float z=p.z-uZ; float r=(8.6-1.5*fbm(vec3(d*1.5,z*.22))-.55*pow(abs(sin(z*.55+fbm(vec3(d*2.,z*.1))*5.)),6.)-.35*vn(vec3(d*5.,z*.8)))*(1.+uPulse*.035);
        vec2 c=vec2(sin(p.z*.075)*2.2,cos(p.z*.06)*1.2-1.2); return vec3(d*r+c,p.z); }
      void main(){ vec3 p=f(position); float a=atan(position.y,position.x),e=.02;
        vec3 pa=f(vec3(cos(a+e)*7.2,sin(a+e)*7.2,position.z)), pz=f(position+vec3(0,0,.1));
        vec3 n=normalize(cross(pz-p,pa-p)); if(dot(n.xy,-normalize(position.xy))<0.) n=-n;
        vec4 mv=modelViewMatrix*vec4(p,1.); vP=p*.35; vN=normalize(normalMatrix*n); vV=normalize(-mv.xyz); vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `${NOISE}${SHADE} varying vec3 vN,vV,vP; varying float vD; void main(){ gl_FragColor=vec4(wet(normalize(vN),normalize(vV),vP,vD,.8,1.),1.); }`,
  }));
  scene.add(wall);


  const redMat = material('#c4132c', '#ff2438', { defines: { INST: 1, CELL: 1 } });
  const heroMat = () => material('#d8162f', '#ff2c40', { defines: { CELL: 1, HERO: 1 }, gloss: 1.1 });
  const blueMat = material('#0f3cf0', '#3d8bff', { defines: { INST: 1, RIVAL: 1 }, gloss: 1 });
  const cells = new Pool(scene, cellGeometry(48, 20), redMat, 260);
  const big = new Pool(scene, rivalGeometry(44, 30, 2), blueMat, 14), mid = new Pool(scene, rivalGeometry(20, 26), blueMat, 40), low = new Pool(scene, rivalLow(22), blueMat, 700);
  const heroSmall = cellGeometry(72, 28);
  const heroes = [0, 1].map(() => { const m = new THREE.Mesh(cellGeometry(200, 72), heroMat()); scene.add(m); return m; });
  const patients = Array.from({ length: FOUND.bugs }, () => { const m = new THREE.Mesh(heroSmall, heroMat()); m.visible = false; scene.add(m); return m; });
  const reds = [redMat, heroes[0].material, heroes[1].material];

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3();
  const cell = (p, s, rx, ry, rz, seed) => { if (p.z > cam.position.z + 1) return; M.compose(p, Q.setFromEuler(E.set(rx, ry, rz)), S.set(s, s, s)); cells.add(M, seed); };
  const rival = (p, s, spin, seed, grow = 1, q = null, st = 1) => {
    const d = cam.position.z - p.z; if (d < 0.6 || s < 0.002) return;
    if (q) { Q.copy(q); S.set(s / Math.sqrt(st), s * st, s / Math.sqrt(st)); } else { Q.setFromEuler(E.set(seed * 9 + spin, seed * 23 + spin * .7, seed * 5)); S.set(s, s, s); }
    M.compose(p, Q, S); const px = s / d; (px > .058 && big.n < big.max ? big : px > .036 && mid.n < mid.max ? mid : low).add(M, seed, grow);
  };
  const bendX = (z) => Math.sin(z * .075) * 2.2, bendY = (z) => Math.cos(z * .06) * 1.2 - 1.2;

  // The stream. `clear` keeps a pocket open around the action; `keep` can drop cells.
  function stream(F, { n = 190, clear = null, r = 3.4, keep = null, push = 0, speed = 2.6 } = {}) {
    for (let i = 0; i < n; i++) {
      const sp = speed * (.8 + .4 * rnd(i + 70)), a = rnd(i) * 6.283, rad = 1.0 + 4.3 * Math.sqrt(rnd(i + 900)), z = -34 + ((rnd(i + 300) * 45 + F * sp) % 45);
      if (keep && !keep(i, z, sp)) continue;
      let x = Math.cos(a) * rad + bendX(z), y = Math.sin(a) * rad * .9 + bendY(z);
      if (clear) { const dx = x - clear.x, dy = y - clear.y, d = Math.hypot(dx, dy) + 1e-3, D = r * sm(ramp(z, -15, -4)), k = Math.sqrt(d * d + D * D) / d; x = clear.x + dx * k; y = clear.y + dy * k; }
      if (push) { const dx = x - A.x, dy = y - A.y, d = Math.hypot(dx, dy, z) + .2, k = push * 2.2 * Math.exp(-d * d * .05) / d; x += dx * k; y += dy * k; }
      const nz = sm(ramp(z, cam.position.z - 6.5, cam.position.z - 1)); if (nz > 0) { const dx = x - cam.position.x, dy = y - cam.position.y, d = Math.hypot(dx, dy) + .01, k = Math.sqrt(d * d + 12 * nz) / d; x = cam.position.x + dx * k; y = cam.position.y + dy * k; }
      { const ax = bendX(z), ay = bendY(z), dx = x - ax, dy = y - ay, d = Math.hypot(dx, dy) + 1e-3, k = d < 4.8 ? 1 : (4.8 + 1.0 * Math.tanh((d - 4.8) / 1.0)) / d; x = ax + dx * k; y = ay + dy * k; } // inside the wall
      cell(V(x, y, z), .60 + .24 * rnd(i + 40), rnd(i + 1) * 6 + F * .5, rnd(i + 2) * 6, rnd(i + 3) * 6 + F * .3, rnd(i + 5));
    }
  }
  // Rivals loitering down the vessel.
  function lurkers(t, n, c = A, near = -3) {
    for (let i = 0; i < n; i++) { const z = -24 + rnd(i + 11) * (24 + near), a = rnd(i + 21) * 6.283 + t * .12, r = .6 + 3.6 * rnd(i + 31);
      rival(V(Math.cos(a) * r + c.x * .6 + bendX(z) * .7, Math.sin(a) * r * .8 + c.y * .5, z), .28 + .22 * rnd(i + 41), t, rnd(i + 51)); }
  }
  function hero(i, p, s, rot, hits = [], armor = 0, squash = null) {
    const m = heroes[i], u = m.material.uniforms; m.visible = true; m.position.copy(p); m.rotation.set(...rot); m.scale.setScalar(s); if (squash) m.scale.multiply(squash);
    m.updateMatrixWorld(); for (let k = 0; k < 5; k++) hits[k] ? u.uHits.value[k].set(hits[k][0].x, hits[k][0].y, hits[k][0].z, hits[k][1]) : u.uHits.value[k].set(0, 0, 0, 0);
    u.uArmor.value = armor;
  }
  const TILT = [0.70, 0.15, -0.30];
  const GRIPS = [[V(1.26, 0.06, 0.10), .30, .52], [V(-0.80, 0.12, 0.96), .32, .58], [V(-1.16, 0.16, -0.52), .30, .42], [V(0.40, 0.16, -1.22), .28, .40], [V(0.70, -0.04, 1.06), .20, .34]];
  // Rivals fly in, one after another, and take hold of hero `i`.
  function seize(i, p, s, rot, t, t0, armor = 0) {
    const hits = GRIPS.map(([g, k], j) => { const u = t - t0 - j * .11 - .32; return [g.clone().multiplyScalar(1 + .015 * Math.sin(t * 5 + j * 2)), k * Math.max(0, spring(u, 2.4, 6)) + 1e-5]; });
    hero(i, p, s, rot, hits, armor);
    GRIPS.forEach(([g, , sz], j) => {
      const w = heroes[i].localToWorld(hits[j][0].clone().multiplyScalar(1.07)), k = outC(ramp(t, t0 + j * .11, t0 + j * .11 + .36));
      const from = w.clone().sub(p).normalize().multiplyScalar(7).add(p).add(V(0, 0, 3)); rival(from.lerp(w, k), sz * 2.15 * .62 * (s / 2.15) ** .6, t * .4 + (1 - k) * 5, .13 + j * .19);
    });
  }

  const st = { sat: 1, dim: 1, glitch: 0, flash: [0, 0, 0], lit: [1, 1, 1], pins: {}, shake: 0 };
  const PAIR = tall ? V(.60, .80, 0) : V(1, .22, 0), PS = tall ? 1.22 : 1.30, PC = tall ? V(0, 1.45, 0) : V(3.0, 0, 0), PD = tall ? 1.42 : 1.50;
  const pin = (name, i, local = V(.55, .16, -.62)) => { const p = heroes[i].localToWorld(local.clone()).project(cam); st.pins[name] = { x: (p.x * .5 + .5), y: (.5 - p.y * .5) }; };
  const look = (dz = 0, dx = 0, dy = 0, roll = 0) => { cam.position.set(dx, .1 + dy, 9.2 + dz); cam.rotation.set(0, 0, roll); cam.updateMatrixWorld(); };

  // ---- shots ----
  function drift(t, F) {
    look(-1.2 + t * .10, Math.sin(t * .5) * .25, Math.cos(t * .43) * .15, Math.sin(t * .3) * .03);
    stream(F, { n: 230, clear: tall ? V(0, -2.6, 0) : V(-3.2, 0, 0), r: 1.6 });
    // three calls, each answered
    T.oks.forEach((k, i) => {
      const u = (t - k) / B, path = tall ? [V(-.5, 2.0, 0), V(.6, 2.9, 0), V(-.1, 1.5, 0)][i] : [V(1.4, -.5, 0), V(3.1, .5, 0), V(1.9, -.2, 0)][i];
      if (u < -2.6 || u > 2.2) return; const z = -3.5 + (pumped(t) - pumped(k)) * 3.0, p = path.clone().add(V(0, 0, z)); const h = i % 2;
      hero(h, p, .95, [.75 + t * .25, .2, -.35 + i * .4 + t * .1]); pin('call' + i, h);
    });
  }

  function spawn(t, F) {
    const hit = kick(t, T.drop, 3.2), out = inC(ramp(t, T.refuse - .55, T.refuse + .05));
    look(-.6 + (t - T.spawn) * .05, 0, 0, Math.sin(t * .3) * .02); st.shake += .10 * kick(t, T.drop, 6);
    st.flash = [0, .02 * hit, .10 * hit];
    stream(F, { clear: A, r: 1.2 + 1.8 * sm(ramp(t, T.drop - 1.4, T.drop - .5)), push: 1.6 * hit });
    if (t < T.drop) { // the drop falls in
      const u = ramp(t, T.drop - .75, T.drop); if (u <= 0) return; const y = mix(6.2, 0, u * u);
      rival(A.clone().add(V(0, y, 2.6 * (1 - u * u * u))), .74, 0, .3, 0, new THREE.Quaternion(), 1 + .75 * u * (1 - u * .4)); return;
    }
    const g = T.splits.filter((x) => t >= x).length, n = 2 ** g, wob = 1 + .28 * Math.exp(-(t - T.drop) * 5) * Math.cos((t - T.drop) * 26);
    const grow = cl(spring(t - T.drop - .22, 2.2, 5) * 1.0);
    for (let i = 0; i < n; i++) {
      const p = A.clone(); let s = 1.02, pull = 0, dir = null;
      for (let k = 0; k < g; k++) { // bit k says which side of split k this one went to
        const par = i % (2 ** k), side = (i >> k) & 1 ? 1 : -1, a = rnd(par * 7.7 + k * 31) * 6.283 + k * 1.3, c = rnd(par * 3.3 + k * 17) * 1.6 - .8;
        const d = V(Math.cos(a) * Math.sqrt(1 - c * c), Math.sin(a) * Math.sqrt(1 - c * c), c * .9), u = t - T.splits[k], e = spring(u, 1.1, 4.2), ns = s * (k < 3 ? .80 : .86);
        p.addScaledVector(d, side * e * s * (k < 3 ? 1.02 : 1.25)); s = mix(s, ns, cl(u * 4)); if (k === g - 1) { pull = Math.exp(-u * 9) * cl(u * 16); dir = d; }
      }
      const c = p.clone().sub(A), breathe = 1 + .05 * Math.sin(t * 4 + i); c.multiplyScalar(breathe * (tall ? .86 : 1)); p.copy(A).add(c);
      p.z += out * 14 * (.5 + rnd(i + 3)); p.x += out * (rnd(i + 8) - .5) * 9; p.y += out * (rnd(i + 9) - .5) * 9; // then at us
      if (dir && pull > .02) rival(p, s, 0, rnd(i + 1), grow, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir), 1 + .55 * pull);
      else rival(p, s * (g ? 1 : wob), t * .9, rnd(i + 1), grow);
    }
  }

  function refuse(t, F) {
    look(0, Math.sin(t) * .06, .1); const u = t - T.refuse, hitT = T.block, imp = kick(t, hitT, 5);
    st.shake += .13 * kick(t, hitT, 7); st.flash = [0, .015 * imp, .09 * imp];
    stream(F, { clear: A, r: 3.6 }); lurkers(t, 14);
    // a phalanx across the vessel
    for (let i = 0; i < 40; i++) {
      const r = .60 * Math.sqrt(i + .4), a = i * 2.39996 + .3, form = outC(ramp(t, T.refuse - .1 + rnd(i) * .25, T.refuse + .42 + rnd(i) * .2)), rec = .55 * imp * Math.exp(-r * .5);
      rival(V(A.x + .25 + Math.cos(a) * r * (3.2 - 2.2 * form), A.y + Math.sin(a) * r * (3.2 - 2.2 * form), -1.8 - r * r * .035 - rec - (1 - form) * 7), .50 + .06 * rnd(i + 4), t * .5, rnd(i + 17));
    }
    const s = tall ? 1.12 : 1.28, goIn = inC(ramp(t, T.refuse, hitT)), back = spring(t - hitT, .55, 2.2), z = t < hitT ? mix(4.6, -.35, goIn) : mix(-.35, 1.15, back);
    const sq = 1 - .34 * kick(t, hitT, 9) * Math.cos((t - hitT) * 20), tumble = Math.max(0, t - hitT);
    hero(0, A.clone().add(V(0, (1 - goIn) * -.6, z)), s, [.95 - .5 * Math.sin(tumble * 2.4) * Math.exp(-tumble * .8), .15 + tumble * .12, -.3 + tumble * .25], [], 0, V(1 / Math.sqrt(sq), 1 / Math.sqrt(sq), sq));
    pin('a', 0);
  }

  function repeat(t, F) {
    look(.1, 0, 0); const torn = t >= T.tear, e = spring(t - T.tear, 1.3, 4), pull = sm(ramp(t, T.repeat + .45, T.tear)), imp = kick(t, T.tear, 5);
    st.shake += .035 * pull * (torn ? 0 : 1) + .14 * kick(t, T.tear, 7); st.flash = [.03 * imp, .02 * imp, .09 * imp];
    stream(F, { clear: PC, r: 3.4 }); lurkers(t, 22);
    const dir = PAIR.clone().normalize(), off = torn ? mix(.55, PD, e) : .50 * pull, s = PS;
    const rot = [.72, .1, Math.atan2(dir.y, dir.x) * .55 - .1];
    [1, -1].forEach((sd, i) => {
      const p = PC.clone().addScaledVector(dir, sd * off), m = heroes[i]; m.position.copy(p); m.rotation.set(...rot); m.scale.setScalar(s); m.updateMatrixWorld();
      const ends = [[V(1.24 * sd, .06, .15), .46 * pull * (torn ? 1 - .35 * e : 1)], [V(.9 * sd, .05, .95), .28 * pull], [V(.9 * sd, .1, -.85), .28 * pull]];
      hero(i, p, s, rot.map((r, k) => r + (torn ? (k === 2 ? sd * .22 * e : 0) : 0)), ends);
      ends.forEach(([g], j) => { const w = heroes[i].localToWorld(g.clone().multiplyScalar(1.16 + .04 * Math.sin(t * 6 + j))), k = outC(ramp(t, T.repeat + j * .1, T.repeat + .42 + j * .1));
        const from = p.clone().addScaledVector(dir, sd * 7).add(V(0, j - 1, 3)); rival(from.lerp(w, k), [.62, .42, .36][j] * (tall ? .9 : 1), t * .4, .21 + i * .33 + j * .11); });
    });
    pin('a', 0); pin('b', 1);
  }

  function outage(t, F) {
    look(-.4 + (t - T.outage) * .25, 0, 0); const F0 = pumped(T.outage + .1), dF = Math.max(0, F - F0), plug = -4.6; st.shake += .08 * kick(t, T.outage + .4, 7);
    stream(F, { speed: 4.2, keep: (i, z, sp) => z - dF * sp > plug });
    for (let i = 0; i < 150; i++) {
      const r = .52 * Math.sqrt(i + .3), a = i * 2.39996, k = outC(ramp(t, T.outage - .15 + rnd(i) * .35, T.outage + .28 + rnd(i) * .4)), z = plug + .55 * Math.sin(i * 1.7);
      const to = V(bendX(plug) * .6 + A.x * .35 + Math.cos(a) * r, A.y * .5 + Math.sin(a) * r, z), from = V(to.x * 2.4 + (rnd(i + 2) - .5) * 6, to.y * 2.4, 8);
      rival(from.lerp(to, k), .56 + .10 * rnd(i + 6), t * .3, rnd(i + 9));
    }
  }

  function crash(t) {
    const ts = Math.min(t, T.freeze), dead = t >= T.freeze, F = pumped(ts); look(-.3, 0, 0, dead ? .05 : 0);
    const u = ramp(ts, T.crash, T.freeze); stream(F, { clear: A, r: 3.0, speed: 5 }); lurkers(ts, 20);
    const p = A.clone().add(V(mix(-1.0, 0, u), mix(.4, 0, u), mix(-4, .2, u)));
    hero(0, p, tall ? 1.55 : 1.8, [.4 + u * .5, .4, .5 - u * .3], [[V(1.0, .3, .5), .55 * inC(u)]]);
    rival(heroes[0].localToWorld(V(1.05, .30, .55)).lerp(V(A.x + 5, A.y + 3, 6), 1 - inC(u)), .72, ts * 6, .4);
    if (dead) { const k = t - T.freeze; st.sat = .10; st.glitch = .35 + 1.6 * Math.exp(-k * 9); st.flash = [.25 * Math.exp(-k * 14), .25 * Math.exp(-k * 14), .25 * Math.exp(-k * 14)]; st.shake += .2 * kick(t, T.freeze, 10); }
  }

  function cut(t, F) {
    look(-.6, 0, 0); const gone = t >= T.dark, u = t - T.cut;
    const fl = gone ? 0 : [1, 1, .15, 1, .6, .1, .8, .2, .9, .05, .5, 1][Math.floor(u * 30) % 12] || 1; st.lit = gone ? [.0, .0, .42] : [fl, fl, mix(1, .6, 1 - fl)];
    stream(F, { clear: A, r: 1.6, n: 230, keep: (i) => !gone || i % 3 }); lurkers(t, 46, A, 2.5);
    [[-1.3, .7, 2.2, .52], [1.5, -.9, 1.4, .62], [.3, 1.3, .6, .48]].forEach(([x, y, z, s], i) => rival(V(A.x + x + Math.sin(t * 1.4 + i) * .15, A.y + y, z), s, t * .8, .2 + i * .27));
  }

  function lie(t, F, frozen = 0) {
    const u = t - T.lie, on = [.2, 1, .1, .5, 1, .3, 1][Math.min(6, Math.floor(Math.max(0, u) * 24))], L = tall ? { p: V(.15, 1.25, 0), s: 1.85 } : { p: V(2.12, .05, 0), s: 2.12 };
    st.lit = [on, on, 1]; look(.35 - .05 * u - frozen, Math.sin(t * .6) * .05, 0);
    const m = sm(ramp(t, T.again, T.again + .7)), dir = PAIR.clone().normalize(), land = kick(t, T.land, 6);
    stream(F, { clear: L.p, r: 3.7 }); lurkers(t, 40);
    const p = L.p.clone().lerp(PC.clone().addScaledVector(dir, PD), m); p.addScaledVector(dir, .12 * land);
    seize(0, p, mix(L.s, PS, m), [TILT[0], TILT[1] + .05 * Math.sin(t * .8), TILT[2]], t, T.lie + .05);
    // one rival waits, then slaps the reply
    const lead = tall ? V(-1.55, -.75, 2.6) : V(-1.75, 1.78, 2.6), at = V(...(tall ? [1.35, 3.05, 1.8] : [3.3, 2.05, 1.8])), k = inC(ramp(t, T.flip - .38, T.flip)), o = outC(ramp(t, T.flip, T.flip + .7));
    const lp = lead.clone().lerp(at, k).lerp(V(at.x + 3.5, at.y + 3.2, 4), o); rival(lp, .56, t * .5 + k * 5, .62);
    st.shake += .06 * kick(t, T.flip, 9) + .12 * kick(t, T.land, 7); st.flash = [.10 * land, .015 * kick(t, T.flip, 6), .08 * kick(t, T.flip, 6)];
    if (t > T.again) { const v = ramp(t, T.again + .1, T.land) ** 1.9, to = PC.clone().addScaledVector(dir, -PD - .12 * land); hero(1, V(to.x - 2.5, to.y - 5.5, 5.5).lerp(to, v), PS, [TILT[0] + (1 - v) * 3, .1, .2 + (1 - v) * 2]); pin('b', 1); }
    pin('a', 0, V(.74, .20, -.42));
  }

  function fixed(t, F) {
    const A = tall ? V(.1, 1.5, 0) : V(3.05, -.05, 0);
    look(.2 - .06 * (t - T.rewound), Math.sin(t * .6) * .06, 0); stream(F, { clear: A, r: 3.7 }); lurkers(t, 26, tall ? A : V(7.5, 0, 0), -6);
    const R = tall ? 1.55 : 1.72, armor = sm(ramp(t, T.key, T.key + .3)); let glow = 0; const p = A.clone();
    const D = [V(.95, .35, .5), V(-.8, .5, .6), V(-.7, -.75, .5), V(.75, -.7, .6), V(-.05, 1, .5)].map((d) => d.normalize());
    T.bounces.forEach((b, i) => { const k = t - b; if (k >= 0) { glow += Math.exp(-k * 6); p.addScaledVector(D[i], -.16 * Math.exp(-k * 7) * Math.cos(k * 16)); } });
    const beat = 1 + .05 * kick(t, T.zero, 5); hero(0, p, R * beat, [TILT[0] + .05 * Math.sin(t), TILT[1] + (t - T.rewound) * .12, TILT[2]], [], armor * (.75 + 1.5 * glow + 1.2 * kick(t, T.zero, 3)));
    T.bounces.forEach((b, i) => {
      const k = t - b, d = D[i], out = d.clone().add(V((rnd(i + 4) - .5) * .9, (rnd(i + 5) - .5) * .9, .2)).normalize(), touch = A.clone().addScaledVector(d, R * 1.22);
      if (k < 0) rival(touch.addScaledVector(d, Math.min(7, -k * 13) + Math.max(0, -k - .5) * 3), .56, t * 3, .15 + i * .17); else rival(touch.addScaledVector(out, 6.4 * outC(cl(k / 1.5)) + k * 1.2), .56, t * 3 + k * 12, .15 + i * .17);
    });
    st.shake += .045 * glow; st.flash = [.05 * glow + .10 * kick(t, T.zero, 5), .03 * glow, .03 * glow]; pin('a', 0, V(.74, .20, -.42));
  }

  // One cell for every bug crip has found, each with its rival. The fixed ones throw theirs off; the open ones are still held.
  const healed = patients.map((_, i) => i).sort((a, b) => rnd(a + 77) - rnd(b + 77)).slice(0, FOUND.fixed);
  function found(t, F) {
    const C = tall ? V(0, 1.98, 0) : V(3.0, .05, 0), D = tall ? .99 : 1.16, R = tall ? .335 : .40, cols = 5, rows = Math.ceil(FOUND.bugs / cols);
    look(-.12 * (t - T.found) * .5, Math.sin(t * .6) * .05, 0); st.lit = [.34, .7, 1.15]; stream(F, { n: 170, clear: C, r: 3.2, keep: (i, z) => z < -5, speed: 1.6 });
    let glow = 0;
    patients.forEach((m, i) => {
      const t0 = T.found + i / FOUND.bugs * T.tally, k = outC(ramp(t, t0 - .30, t0 + .06)); if (k <= 0) return;
      const j = healed.indexOf(i), tr = j < 0 ? 1e9 : T.mended + j * .055, u = t - tr, u0 = Math.max(0, u), g = [V(.55, .22, 1.02), V(-.50, .22, 1.04), V(.10, .24, 1.14)][i % 3];
      const p = V(((i % cols) - (cols - 1) / 2) * D + (rnd(i + 3) - .5) * .14, ((rows - 1) / 2 - Math.floor(i / cols)) * D * .98 + (rnd(i + 9) - .5) * .14 + .035 * Math.sin(t * 1.7 + i * 1.9), 0).add(C); p.z -= (1 - k) * 9;
      const hold = 1 - cl(u0 / .10), pop = 1 + .22 * (u > 0 ? Math.exp(-u * 7) * Math.cos(u * 18) : 0) + .16 * kick(t, t0, 9), mu = m.material.uniforms;
      m.visible = true; m.position.copy(p); m.rotation.set(TILT[0] + .10 + p.y / 9 + (rnd(i + 1) - .5) * .4, TILT[1] + (rnd(i + 2) - .5) * .5 + Math.sin(t * .8 + i) * .08, TILT[2] + (rnd(i + 4) - .5) * .7); m.scale.setScalar(R * k * pop); m.updateMatrixWorld();
      const q = .42 * hold * Math.max(0, spring(t - t0, 2.4, 6)) * (1 + .12 * Math.sin(t * 7 + i * 2.3)); mu.uHits.value[0].set(g.x, g.y, g.z, q > 0 ? q : 0);
      const lit = u > 0 ? sm(ramp(u, 0, .16)) : 0; mu.uArmor.value = lit * (.85 + 1.5 * Math.exp(-u0 * 5)); mu.uLit.value = j < 0 && t > T.mended ? mix(1.1, .72, ramp(t, T.mended, T.mended + .4)) : 1.1; mu.uT.value = t + i * 3; if (u > 0) glow += Math.exp(-u * 8);
      const w = m.localToWorld(g.clone().multiplyScalar(1.12)), out = w.clone().sub(p).setZ(0).normalize(), away = V(out.x + (rnd(i + 6) - .5) * 1.2, out.y + (rnd(i + 7) - .5) * 1.2, -1.1).normalize();
      if (u0 < 1.4) rival(w.addScaledVector(away, 9 * outC(cl(u0 / 1.5)) + u0 * 2), R * .60 * k * (1 + .06 * Math.sin(t * 9 + i)), t * .8 + (1 - k) * 4 + u0 * 14, rnd(i + 12));
    });
    st.shake += .03 * kick(t, T.found, 6) + .05 * kick(t, T.mended, 7); st.flash = [.012 * glow, .006 * glow, .006 * glow];
  }
  function end(t, F) {
    look(0, 0, 0); st.lit = [.42, .8, 1.25]; stream(F, { n: 170, clear: V(0, tall ? 1.4 : .6, 0), r: 4.6, speed: 1.8 });
    const w = tall ? 4.9 : 5.7, cy = tall ? 1.95 : 1.15, k0 = T.end - .1;
    letters.pts.forEach(([x, y], i) => {
      const d = rnd(i + 2) * .45 + (x + .5) * .45, k = outC(ramp(t, k0 + d, k0 + d + .75)), a = rnd(i + 5) * 6.283, to = V(x * w, cy + y * w, .12 * Math.sin(i * 2.1 + t * 2));
      const from = V(Math.cos(a) * 9, Math.sin(a) * 8, 7 - rnd(i + 7) * 18), pt = from.lerp(to, k), pop = 1 + .22 * kick(t, T.formed, 5);
      const swirl = (1 - k) * k * 3; pt.x += Math.sin(a * 3) * swirl; pt.y += Math.cos(a * 3) * swirl; rival(pt, letters.step * w * .60 * pop, t * .5 + (1 - k) * 6, rnd(i + 1));
    });
    st.flash = [0, .02 * kick(t, T.formed, 4), .09 * kick(t, T.formed, 4)]; st.shake += .05 * kick(t, T.formed, 8);
  }

  // Post: bloom-free grade, then an ordered dither to a few levels, as blood-lang.org prints its art.
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4, type: THREE.HalfFloatType });
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; quadScene.add(quad);
  const bw = Math.round(W / 4), bh = Math.round(H / 4), small = () => new THREE.WebGLRenderTarget(bw, bh, { type: THREE.HalfFloatType });
  const b1 = small(), b2 = small();
  const blur = new THREE.ShaderMaterial({
    uniforms: { tex: { value: null }, d: { value: new THREE.Vector2() }, cut: { value: 0 } },
    vertexShader: 'varying vec2 u; void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform sampler2D tex; uniform vec2 d; uniform float cut; varying vec2 u;
      void main(){ vec3 s=vec3(0.); float w=0.; for(int i=-9;i<=9;i++){ float k=exp(-float(i*i)/28.); s+=max(texture2D(tex,u+d*float(i)).rgb-cut,0.)*k; w+=k; } gl_FragColor=vec4(s/w,1.); }`,
  });
  const post = new THREE.ShaderMaterial({
    uniforms: { tex: { value: rt.texture }, bloom: { value: b2.texture }, res: { value: new THREE.Vector2(W, H) }, uT: { value: 0 }, uSat: { value: 1 }, uDim: { value: 1 }, uGlitch: { value: 0 }, uFlash: { value: new THREE.Color(0, 0, 0) } },
    vertexShader: 'varying vec2 u; void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: /* glsl */`
      uniform sampler2D tex,bloom; uniform vec2 res; uniform float uT,uSat,uDim,uGlitch; uniform vec3 uFlash; varying vec2 u;
      float bayer(vec2 p){ float r=0.,k=.25; for(int i=0;i<3;i++){ vec2 b=mod(floor(p),2.); r+=k*(b.x==b.y?(b.x<.5?0.:1.):(b.x>.5?2.:3.)); p=floor(p/2.); k*=.25; } return r; }
      float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
      void main(){
        // a glitch slides whole slices sideways
        float sl=floor(u.y*26.), g=h(vec2(sl,floor(uT*12.))); vec2 w=u+vec2((g>.55?1.:0.)*(h(vec2(sl,3.))-.5)*uGlitch*.16,0.);
        vec3 c=texture2D(tex,w).rgb;
        c+=texture2D(bloom,w).rgb*.75+uFlash;
        c=mix(vec3(dot(c,vec3(.5,.35,.15))),c,uSat)*uDim;
        vec2 q=u-.5; c*=1.-.9*smoothstep(.25,.78,length(q*vec2(1.,1.)));
        c=c/(1.+c*.18); c=pow(max(c,0.),vec3(1./1.75));
        float d=mix(bayer(gl_FragCoord.xy),h(gl_FragCoord.xy),.30)-.5;
        float lum=max(c.r,max(c.g,c.b)); float lv=7.;
        float ql=clamp(floor(lum*lv+.5+d*1.05)/lv,0.,1.);
        c*=mix(1.,ql/max(lum,.001),.85);
        gl_FragColor=vec4(max(c,vec3(.036,.034,.034)),1.); }`,
  });


  return {
    pins: () => st.pins,
    render(t) {
      Object.assign(st, { sat: 1, dim: 1, glitch: 0, flash: [0, 0, 0], lit: [1, 1, 1], pins: {}, shake: 0 }); heroes.forEach((m) => { m.visible = false; }); patients.forEach((m) => { m.visible = false; });
      let s = t; // scene time: frozen under the report, then run backwards
      if (t >= T.report && t < T.fix) s = T.report - 1e-3;
      else if (t >= T.fix && t < T.rewound) s = mix(T.report, T.ok - B, sm(ramp(t, T.fix, T.rewound)));
      const F = pumped(s), f = s / B - Math.floor(s / B);
      if (t < T.spawn) drift(s, F); else if (t < T.refuse) spawn(s, F); else if (t < T.repeat) refuse(s, F); else if (t < T.outage) repeat(s, F); else if (t < T.crash) outage(s, F);
      else if (t < T.cut) crash(s); else if (t < T.lie) cut(s, F); else if (t < T.fix) lie(s, F, .25 * outC(ramp(t, T.report, T.fix))); else if (t < T.rewound) lie(s, F); else if (t < T.found) fixed(s, F); else if (t < T.end) found(s, F); else end(s, F);
      if (t >= T.report && t < T.fix) { st.dim = mix(1, .13, outC(ramp(t, T.report, T.report + .3))); st.sat = .75; const k = kick(t, T.report, 9); st.flash = [.3 * k, .28 * k, .26 * k]; st.shake = .1 * k; }
      if (t >= T.fix && t < T.rewound) { st.glitch = .5 * Math.sin(ramp(t, T.fix, T.rewound) * Math.PI); st.sat = .6; st.dim = .8; st.shake = 0; st.flash = [0, 0, 0]; }
      const still = (t >= T.freeze && t < T.cut) || (t >= T.report && t < T.fix), thump = still ? 0 : Math.exp(-f * 5);
      cam.fov = FOV * (1 - .010 * thump); cam.updateProjectionMatrix();
      cam.position.x += Math.sin(t * 91) * st.shake; cam.position.y += Math.cos(t * 77) * st.shake;
      const wu = wall.material.uniforms; wu.uZ.value = F * 2.2; wu.uPulse.value = thump; wu.uLit.value = st.lit[1];
      [redMat, blueMat, heroes[0].material, heroes[1].material, wall.material].forEach((m) => { m.uniforms.uT.value = s; });
      reds.forEach((m) => { m.uniforms.uLit.value = st.lit[0]; }); blueMat.uniforms.uLit.value = st.lit[2];
      cells.flush(); big.flush(); mid.flush(); low.flush();
      const pu = post.uniforms; pu.uT.value = t; pu.uSat.value = st.sat; pu.uDim.value = st.dim; pu.uGlitch.value = st.glitch; pu.uFlash.value.setRGB(...st.flash);
      renderer.setRenderTarget(rt); renderer.render(scene, cam); quad.material = blur;
      blur.uniforms.tex.value = rt.texture; blur.uniforms.cut.value = .45; blur.uniforms.d.value.set(1 / bw, 0); renderer.setRenderTarget(b1); renderer.render(quadScene, quadCam);
      blur.uniforms.tex.value = b1.texture; blur.uniforms.cut.value = 0; blur.uniforms.d.value.set(0, 1 / bh); renderer.setRenderTarget(b2); renderer.render(quadScene, quadCam);
      quad.material = post; renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
    },
  };
}
