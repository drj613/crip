// The bloodstream. Everything is a pure function of time `t`, so any frame can be rendered alone.
import * as THREE from 'three';

export const RED = '#DC1F3A', BLUE = '#2F6BFF', BONE = '#E3E1DD', INK = '#0A0A0A';

const NOISE = /* glsl */`
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){return vn(p)*.55+vn(p*2.1+7.)*.3+vn(p*4.3+3.)*.15;}`;

// Wet, glossy shading: near-black body, one cream softbox highlight, a hot rim. Shared by all bodies.
const SHADE = /* glsl */`
uniform vec3 uBase,uRim,uGlow; uniform float uFogNear,uFogFar,uGloss;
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
  return mix(c,vec3(.012,.005,.006),f);
}`;

function material(base, rim, opts = {}) {
  return new THREE.ShaderMaterial({
    defines: opts.defines || {},
    uniforms: {
      uBase: { value: new THREE.Color(base) }, uRim: { value: new THREE.Color(rim) },
      uGlow: { value: new THREE.Color(0, 0, 0) }, uT: { value: 0 }, uGloss: { value: opts.gloss ?? 1 },
      uFogNear: { value: opts.fogNear ?? 8 }, uFogFar: { value: opts.fogFar ?? 30 },
      uHits: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    },
    vertexShader: /* glsl */`
      ${NOISE}
      uniform float uT; uniform vec4 uHits[5];
      varying vec3 vN,vV,vP; varying float vD,vHit,vR;
      #ifdef INST
      attribute float seed;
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
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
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

export function createScene(renderer, W, H) {
  const tall = H > W, scene = new THREE.Scene();
  scene.background = new THREE.Color(0.012, 0.005, 0.006);
  const cam = new THREE.PerspectiveCamera(tall ? 58 : 42, W / H, 0.1, 80);

  // vessel
  const wallG = new THREE.CylinderGeometry(7.2, 7.2, 90, 160, 260, true); wallG.rotateX(Math.PI / 2);
  const wall = new THREE.Mesh(wallG, new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uBase: { value: new THREE.Color('#5a0817') }, uRim: { value: new THREE.Color('#8f1022') }, uGlow: { value: new THREE.Color(0, 0, 0) }, uT: { value: 0 }, uGloss: { value: 0 }, uFogNear: { value: 5 }, uFogFar: { value: 30 } },
    vertexShader: `${NOISE} varying vec3 vN,vV,vP; varying float vD; uniform float uT;
      vec3 f(vec3 p){ vec2 d=normalize(p.xy); float a=atan(p.y,p.x);
        float r=7.2-1.5*fbm(vec3(d*1.5,p.z*.22))-.55*pow(abs(sin(p.z*.55+fbm(vec3(d*2.,p.z*.1))*5.)),6.)-.35*vn(vec3(d*5.,p.z*.8));
        vec2 c=vec2(sin(p.z*.075)*2.2,cos(p.z*.06)*1.2-1.2); return vec3(d*r+c,p.z); }
      void main(){ vec3 p=f(position); float a=atan(position.y,position.x),e=.02;
        vec3 pa=f(vec3(cos(a+e)*7.2,sin(a+e)*7.2,position.z)), pz=f(position+vec3(0,0,.1));
        vec3 n=normalize(cross(pz-p,pa-p)); if(dot(n.xy,-normalize(position.xy))<0.) n=-n;
        vec4 mv=modelViewMatrix*vec4(p,1.); vP=p*.35; vN=normalize(normalMatrix*n); vV=normalize(-mv.xyz); vD=-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `${NOISE}${SHADE} varying vec3 vN,vV,vP; varying float vD; void main(){ gl_FragColor=vec4(wet(normalize(vN),normalize(vV),vP,vD,.8,1.),1.); }`,
  }));
  scene.add(wall);

  const instanced = (geo, mat, n) => {
    const g = geo.clone(); g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => rnd(i + 5)), 1));
    const m = new THREE.InstancedMesh(g, mat, n); m.frustumCulled = false; scene.add(m); return m;
  };
  const redMat = material('#c4132c', '#ff2438', { defines: { INST: 1, CELL: 1 } });
  const heroMat = material('#d8162f', '#ff2c40', { defines: { CELL: 1, HERO: 1 }, gloss: 1.1 });
  const blueMat = material('#0f3cf0', '#3d8bff', { defines: { INST: 1, RIVAL: 1 }, gloss: 1 });
  const flow = instanced(cellGeometry(64, 26), redMat, 170);
  const swarm = instanced(rivalGeometry(20, 26), blueMat, 60);
  const hero = new THREE.Mesh(cellGeometry(220, 80), heroMat); scene.add(hero);
  const close = instanced(rivalGeometry(48, 30, 2), blueMat, 6);

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  const put = (mesh, i, p, s, rx, ry, rz) => { Q.setFromEuler(E.set(rx, ry, rz)); M.compose(p, Q, V(s, s, s)); mesh.setMatrixAt(i, M); };

  // The attack: one red cell, held and torn at by rivals, with more on the way.
  function attack(t) {
    const L = tall
      ? { hero: V(0.15, 1.25, 0), s: 1.85, tilt: [0.70, 0.15, -0.30], look: V(0, 0, 0), cam: V(0, 0.1, 9.2), lead: V(-1.55, -.75, 2.6) }
      : { hero: V(1.95, 0.05, 0), s: 2.15, tilt: [0.70, 0.15, -0.30], look: V(0, 0, 0), cam: V(0, 0.1, 9.2), lead: V(-1.75, 1.78, 2.6) };
    cam.position.copy(L.cam); cam.lookAt(L.look);
    hero.position.copy(L.hero); hero.scale.setScalar(L.s); hero.rotation.set(...L.tilt); hero.updateMatrixWorld();
    // where each rival has hold, in the cell's own space: position, pull, size
    const grips = [[V(1.26, 0.06, 0.10), .30, .52], [V(-0.80, 0.12, 0.96), .32, .58], [V(-1.16, 0.16, -0.52), .30, .42], [V(0.40, 0.16, -1.22), .28, .40], [V(0.70, -0.04, 1.06), .20, .34]];
    grips.forEach(([p, k, s], i) => {
      const j = p.clone().multiplyScalar(1 + .015 * Math.sin(t * 5 + i * 2));
      heroMat.uniforms.uHits.value[i].set(j.x, j.y, j.z, k);
      const w = j.clone().multiplyScalar(1.07); hero.localToWorld(w);
      put(close, i, w, s * L.s * .62, i * 1.7 + t * .4, i * 2.3, i + t * .3);
    });
    put(close, 5, L.lead, .56, t * .5, 1 + t * .3, .4);
    for (let i = 0; i < flow.count; i++) {
      const a = rnd(i) * 6.283, r = 1.2 + 4.2 * Math.sqrt(rnd(i + 900)), z = -34 + ((rnd(i + 300) * 38 + t * (2.2 + rnd(i + 70))) % 38);
      const x = Math.cos(a) * r + Math.sin(z * .075) * 2.2, y = Math.sin(a) * r * .9 + Math.cos(z * .06) * 1.2 - 1.2;
      const near = z > -4 && V(x, y, 0).distanceTo(V(L.hero.x, L.hero.y, 0)) < 4.0;
      put(flow, i, V(x, y, near ? z - 14 : z), .62 + .22 * rnd(i + 40), rnd(i + 1) * 6 + t * .5, rnd(i + 2) * 6, rnd(i + 3) * 6 + t * .3);
    }
    for (let i = 0; i < swarm.count; i++) {
      const u = rnd(i + 11), z = -22 + u * 20, a = rnd(i + 21) * 6.283, r = .5 + 3.4 * rnd(i + 31);
      put(swarm, i, V(Math.cos(a) * r + L.hero.x * .5 + Math.sin(z * .075) * 1.6, Math.sin(a) * r * .8, z), .26 + .20 * rnd(i + 41), rnd(i) * 6 + t, rnd(i + 5) * 6, 0);
    }
    [flow, swarm, close].forEach((m) => { m.instanceMatrix.needsUpdate = true; });
    [redMat, heroMat, blueMat, wall.material].forEach((m) => { m.uniforms.uT.value = t; });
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
    uniforms: { tex: { value: rt.texture }, bloom: { value: b2.texture }, res: { value: new THREE.Vector2(W, H) }, uT: { value: 0 } },
    vertexShader: 'varying vec2 u; void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: /* glsl */`
      uniform sampler2D tex,bloom; uniform vec2 res; uniform float uT; varying vec2 u;
      float bayer(vec2 p){ float r=0.,k=.25; for(int i=0;i<3;i++){ vec2 b=mod(floor(p),2.); r+=k*(b.x==b.y?(b.x<.5?0.:1.):(b.x>.5?2.:3.)); p=floor(p/2.); k*=.25; } return r; }
      float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+uT)*43758.5453);}
      void main(){
        vec3 c=texture2D(tex,u).rgb;
        c+=texture2D(bloom,u).rgb*.75;
        vec2 q=u-.5; c*=1.-.9*smoothstep(.25,.78,length(q*vec2(1.,1.)));
        c=c/(1.+c*.18); c=pow(max(c,0.),vec3(1./1.75));
        float d=mix(bayer(gl_FragCoord.xy),h(gl_FragCoord.xy),.30)-.5;
        float lum=max(c.r,max(c.g,c.b)); float lv=7.;
        float ql=clamp(floor(lum*lv+.5+d*1.05)/lv,0.,1.);
        c*=mix(1.,ql/max(lum,.001),.85);
        gl_FragColor=vec4(max(c,vec3(.036,.034,.034)),1.); }`,
  });

  return {
    // where the hero cell's label is pinned, as fractions of the frame
    anchor() { const p = hero.localToWorld(V(.74, .20, -.42)).project(cam); return { x: p.x * .5 + .5, y: .5 - p.y * .5 }; },
    render(t) {
      attack(t); post.uniforms.uT.value = t % 7;
      renderer.setRenderTarget(rt); renderer.render(scene, cam);
      quad.material = blur;
      blur.uniforms.tex.value = rt.texture; blur.uniforms.cut.value = .45; blur.uniforms.d.value.set(1 / bw, 0);
      renderer.setRenderTarget(b1); renderer.render(quadScene, quadCam);
      blur.uniforms.tex.value = b1.texture; blur.uniforms.cut.value = 0; blur.uniforms.d.value.set(0, 1 / bh);
      renderer.setRenderTarget(b2); renderer.render(quadScene, quadCam);
      quad.material = post; renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
    },
  };
}
