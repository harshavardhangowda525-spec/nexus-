import { AGENT_PROFILES, type AgentId, type AgentVisualState } from '@nexus/shared';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { NOISE } from './noise';

export interface AgentView { state: AgentVisualState; label: string; activity: number }
const SPEC: AgentId[] = ['scout', 'forge', 'ledger', 'pulse'];
const ALL: AgentId[] = ['atlas', ...SPEC];
const SC: Record<AgentVisualState, string> = { idle: '#8f8bb3', offline: '#6a6790', thinking: '#b6a4ff', working: '#29d8f2', browsing: '#3ff0a8', waiting: '#ffc046', done: '#3ff0a8', error: '#ff4d6d' };

/**
 * The mission as light: ATLAS is a liquid orb, specialists are glass cores in orbit,
 * particle streams flow to whoever is working. Every motion is driven by `update()`
 * (agent states and activity from real events) and `comet()/shock()` (real events).
 */
export class NovaEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private bloomOn = true;
  private pr: number;
  private system = new THREE.Group();
  private neb: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private stars: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private orb: THREE.Mesh<THREE.IcosahedronGeometry, THREE.ShaderMaterial>;
  private coreGlow: THREE.Mesh;
  private rings: THREE.Mesh[] = [];
  private nodes = {} as Record<AgentId, { g: THREE.Group; shell: THREE.Mesh<THREE.IcosahedronGeometry, THREE.ShaderMaterial>; core: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>; halo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>; halo2: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>; act: number; flash: number }>;
  private streams = {} as Record<AgentId, { geo: THREE.BufferGeometry; P: { u: number; sp: number; ox: number; oy: number; oz: number }[] }>;
  private comets: { from: AgentId; to: AgentId; k: number; head: THREE.Sprite; trail: THREE.Sprite[]; hist: THREE.Vector3[] }[] = [];
  private waves: { m: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; k: number }[] = [];
  private bursts: { pts: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>; vel: THREE.Vector3[]; k: number }[] = [];
  private dot: THREE.Texture;
  private views: Record<AgentId, AgentView>;
  private tags = {} as Record<AgentId, HTMLElement>;
  private mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  private W = 1; private H = 1;
  private raf = 0; private last = 0; private fpsF = 0; private fpsT = 0; private slow = 0;
  private ro: ResizeObserver;
  private disposed = false;
  private onMove = (e: PointerEvent) => { this.mouse.tx = e.clientX / innerWidth - 0.5; this.mouse.ty = e.clientY / innerHeight - 0.5; };

  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement, tagLayer: HTMLElement, private opts: { low: boolean; reduce: boolean; onTag?: (id: AgentId) => void }) {
    THREE.ColorManagement.enabled = false; // colors are tuned in display space
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.pr = Math.min(devicePixelRatio || 1, opts.low ? 1.25 : 1.75);
    this.renderer.setPixelRatio(this.pr);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.95, 0.7, 0.2);
    this.composer.addPass(this.bloom);
    this.views = Object.fromEntries(ALL.map((id) => [id, { state: 'idle', label: 'Standing by', activity: 0 }])) as Record<AgentId, AgentView>;
    this.dot = this.makeDot();

    this.neb = new THREE.Mesh(new THREE.SphereGeometry(60, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { uT: { value: 0 } },
      vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: NOISE + `uniform float uT;varying vec3 vP;
        float fbm(vec3 p){float f=0.,a=.5;for(int i=0;i<5;i++){f+=a*snoise(p);p*=2.02;a*=.5;}return f;}
        void main(){vec3 p=vP*2.2+vec3(uT*.012,uT*.008,0.);float n=fbm(p);float n2=fbm(p*1.7+5.);
          vec3 c=vec3(.012,.01,.035);
          c+=vec3(.30,.13,.62)*smoothstep(.05,.75,n)*.55;
          c+=vec3(.05,.42,.55)*smoothstep(.25,.9,n2)*.35;
          c+=vec3(.55,.12,.42)*smoothstep(.45,.95,n*n2*2.)*.3;
          c*=.55+.45*smoothstep(-.6,.6,vP.y+.3);
          gl_FragColor=vec4(c,1.);}`,
    }));
    this.scene.add(this.neb);

    const NS = opts.low ? 900 : 2200, sp = new Float32Array(NS * 3), ss = new Float32Array(NS);
    for (let i = 0; i < NS; i++) { const r = 18 + Math.random() * 30, th = Math.random() * 6.283, ph = Math.acos(2 * Math.random() - 1); sp.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.6, r * Math.sin(ph) * Math.sin(th)], i * 3); ss[i] = Math.random(); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('seed', new THREE.BufferAttribute(ss, 1));
    this.stars = new THREE.Points(sg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 }, uPR: { value: this.pr } },
      vertexShader: 'attribute float seed;uniform float uT;uniform float uPR;varying float vA;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vA=.35+.65*(.5+.5*sin(uT*(1.+seed*2.)+seed*40.));gl_PointSize=(1.+seed*2.2)*uPR*(30./-mv.z);gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'varying float vA;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,0.,d);gl_FragColor=vec4(vec3(.85,.88,1.)*a*vA,a*vA);}',
    }));
    this.scene.add(this.stars);
    this.scene.add(this.system);

    this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, opts.low ? 4 : 6), new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uAmp: { value: 0.1 }, uPulse: { value: 0 }, uA: { value: new THREE.Color('#3a1c9c') }, uB: { value: new THREE.Color('#1fa9d6') }, uC: { value: new THREE.Color('#ff7ad9') } },
      vertexShader: NOISE + `uniform float uT;uniform float uAmp;varying vec3 vN;varying vec3 vV;varying float vNz;
        void main(){float n=snoise(normal*1.3+vec3(uT*.35));float n2=snoise(normal*3.1-vec3(uT*.5));vNz=n;vec3 p=position+normal*(n*uAmp+n2*uAmp*.35);
        vN=normalize(normalMatrix*normal);vec4 mv=modelViewMatrix*vec4(p,1.);vV=-mv.xyz;gl_Position=projectionMatrix*mv;}`,
      fragmentShader: `uniform float uT;uniform float uPulse;uniform vec3 uA;uniform vec3 uB;uniform vec3 uC;varying vec3 vN;varying vec3 vV;varying float vNz;
        void main(){vec3 v=normalize(vV);float fr=pow(1.-max(dot(vN,v),0.),2.2);float t=.5+.5*sin(vNz*3.+uT*.6);
        vec3 c=mix(uA,uB,t);c=mix(c,uC,smoothstep(.4,1.,fr)*.8);c+=fr*fr*vec3(.9,.8,1.)*.45;c*=.55+fr*.6+uPulse*.5;gl_FragColor=vec4(c,1.);}`,
    }));
    this.system.add(this.orb);
    this.coreGlow = new THREE.Mesh(new THREE.SphereGeometry(0.55, 32, 16), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.system.add(this.coreGlow);
    ([[1.75, '#8b6bff', 0.9, 0.55], [2.05, '#29d8f2', -0.6, 0.3], [2.4, '#ff6bcb', 0.35, 0.18]] as const).forEach(([r, c, s, op]) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 8, 220), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.5; m.userData.sp = s; this.system.add(m); this.rings.push(m);
    });

    const R = 4.6;
    SPEC.forEach((id, i) => {
      const g = new THREE.Group(); const an = (i / 4) * Math.PI * 2 + 0.4;
      g.position.set(Math.cos(an) * R, Math.sin(an * 2) * 0.35, Math.sin(an) * R * 0.78);
      const col = new THREE.Color(AGENT_PROFILES[id].color);
      const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 4), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uC: { value: col.clone() }, uE: { value: 0.4 } },
        vertexShader: 'varying vec3 vN;varying vec3 vV;void main(){vN=normalize(normalMatrix*normal);vec4 mv=modelViewMatrix*vec4(position,1.);vV=-mv.xyz;gl_Position=projectionMatrix*mv;}',
        fragmentShader: 'uniform vec3 uC;uniform float uE;varying vec3 vN;varying vec3 vV;void main(){float fr=pow(1.-max(dot(vN,normalize(vV)),0.),2.);gl_FragColor=vec4(uC*(fr*1.6+.08)*(.5+uE),fr*.9+.05);}',
      }));
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), new THREE.MeshBasicMaterial({ color: col.clone() }));
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.01, 8, 120), new THREE.MeshBasicMaterial({ color: col.clone(), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      const halo2 = new THREE.Mesh(halo.geometry, halo.material.clone()); halo2.scale.setScalar(1.25);
      halo.rotation.x = 1.2; halo2.rotation.y = 1.1;
      g.add(shell, core, halo, halo2); this.system.add(g);
      this.nodes[id] = { g, shell, core, halo, halo2, act: 0, flash: 0 };
      const PER = opts.low ? 170 : 320;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PER * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(PER * 3), 3));
      this.system.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.075, map: this.dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
      this.streams[id] = { geo, P: Array.from({ length: PER }, () => ({ u: Math.random(), sp: 0.18 + Math.random() * 0.22, ox: Math.random() - 0.5, oy: Math.random() - 0.5, oz: Math.random() - 0.5 })) };
    });

    for (const id of ALL) {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'tag glass'; el.style.setProperty('--c', AGENT_PROFILES[id].color);
      el.innerHTML = `<span class="d">${AGENT_PROFILES[id].glyph}</span><b>${AGENT_PROFILES[id].name}</b><em></em>`;
      el.addEventListener('click', () => opts.onTag?.(id));
      tagLayer.appendChild(el); this.tags[id] = el;
    }

    addEventListener('pointermove', this.onMove);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  update(views: Record<AgentId, AgentView>) {
    this.views = views;
    for (const id of ALL) {
      const v = views[id], el = this.tags[id];
      const em = el.querySelector('em')!;
      if (em.textContent !== v.label) em.textContent = v.label;
      el.style.setProperty('--sc', SC[v.state]);
      el.dataset.state = v.state;
    }
  }

  comet(from: AgentId, to: AgentId) {
    const mk = (s: number, o: number) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: AGENT_PROFILES[from].color, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending })); sp.scale.setScalar(s); this.scene.add(sp); return sp; };
    const head = mk(0.55, 1);
    const trail = Array.from({ length: 26 }, (_, i) => mk(0.32 * (1 - i / 30), (1 - i / 26) * 0.8));
    this.comets.push({ from, to, k: 0, head, trail, hist: [] });
  }

  shock(id: AgentId, color: string) {
    const p = this.posOf(id), c = new THREE.Color(color);
    const m = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.56, 96), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(p); m.lookAt(this.camera.position); this.scene.add(m); this.waves.push({ m, k: 0 });
    const n = 90, bp = new Float32Array(n * 3), vel: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) { bp.set([p.x, p.y, p.z], i * 3); vel.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(1.2 + Math.random() * 2.4)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(bp, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, map: this.dot, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(pts); this.bursts.push({ pts, vel, k: 0 });
  }

  pulse() { this.orb.material.uniforms.uPulse.value = 1.2; }
  finale() { this.shock('atlas', '#ffffff'); setTimeout(() => this.shock('atlas', '#8b6bff'), 250); setTimeout(() => this.shock('atlas', '#29d8f2'), 500); }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    removeEventListener('pointermove', this.onMove);
    this.ro.disconnect();
    Object.values(this.tags).forEach((t) => t.remove());
    this.scene.traverse((o: any) => { o.geometry?.dispose?.(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose()); });
    this.composer.dispose();
    this.renderer.dispose();
  }

  private makeDot() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.3, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  }
  private posOf(id: AgentId) { return id === 'atlas' ? this.orb.getWorldPosition(new THREE.Vector3()) : this.nodes[id].g.getWorldPosition(new THREE.Vector3()); }
  private resize() {
    const r = this.host.getBoundingClientRect(); this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    this.renderer.setSize(this.W, this.H, false); this.composer.setSize(this.W, this.H); this.bloom.resolution.set(this.W / 2, this.H / 2);
    this.camera.aspect = this.W / this.H; this.camera.fov = this.W / this.H < 0.9 ? 62 : 42; this.camera.updateProjectionMatrix();
  }
  private bez(a: THREE.Vector3, m: THREE.Vector3, b: THREE.Vector3, t: number, o: THREE.Vector3) { const u = 1 - t; return o.set(u * u * a.x + 2 * u * t * m.x + t * t * b.x, u * u * a.y + 2 * u * t * m.y + t * t * b.y, u * u * a.z + 2 * u * t * m.z + t * t * b.z); }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (document.hidden) { this.last = now; return; }
    const dt = Math.min((now - this.last) / 1000, 0.1); this.last = now; const t = now / 1000;
    const m = this.mouse; m.x += (m.tx - m.x) * 0.04; m.y += (m.ty - m.y) * 0.04;
    const narrow = this.W / this.H < 0.9, dist = narrow ? 15.5 : 11.2, swing = this.opts.reduce ? 0 : Math.sin(t * 0.07) * 0.35;
    this.camera.position.set(Math.sin(swing + m.x * 0.5) * dist, 3.1 - m.y * 1.6 + Math.sin(t * 0.11) * 0.25, Math.cos(swing + m.x * 0.5) * dist);
    this.camera.lookAt(narrow ? 0 : -1.3, narrow ? 1.4 : -1.1, 0);

    this.neb.material.uniforms.uT.value = t; this.stars.material.uniforms.uT.value = t; this.stars.rotation.y = t * 0.004;
    if (!this.opts.reduce) this.system.rotation.y += dt * 0.05;
    const ou = this.orb.material.uniforms, atA = this.views.atlas.activity;
    ou.uT.value = t; ou.uAmp.value += (0.09 + atA * 0.14 - ou.uAmp.value) * 0.05; ou.uPulse.value = Math.max(0, ou.uPulse.value - dt * 0.8);
    this.orb.rotation.y += dt * 0.15; this.orb.rotation.x += dt * 0.05;
    this.coreGlow.scale.setScalar(1 + 0.08 * Math.sin(t * 2.2) + atA * 0.2);
    for (const r of this.rings) r.rotation.z += dt * r.userData.sp * (1 + atA * 1.5);

    const cp = this.orb.getWorldPosition(new THREE.Vector3());
    const lc = this.system.worldToLocal(cp.clone()), mid = new THREE.Vector3(), out = new THREE.Vector3(), ca = new THREE.Color('#9d84ff');
    for (const id of SPEC) {
      const n = this.nodes[id], v = this.views[id];
      n.act += (v.activity - n.act) * 0.06;
      const st = v.state;
      const target = new THREE.Color(st === 'error' ? '#ff4d6d' : st === 'waiting' ? '#ffc046' : st === 'offline' ? '#3a3858' : AGENT_PROFILES[id].color);
      n.core.material.color.lerp(target, 0.1); n.halo.material.color.lerp(target, 0.1); n.halo2.material.color.lerp(target, 0.1); n.shell.material.uniforms.uC.value.lerp(target, 0.1);
      const pulse = st === 'waiting' ? 0.5 + 0.5 * Math.sin(t * 5) : st === 'error' ? (Math.sin(t * 30) > 0 ? 1 : 0.3) : 1;
      n.core.scale.setScalar((0.8 + n.act * 0.9) * (st === 'idle' || st === 'offline' ? 0.8 : 1) * (0.85 + 0.15 * pulse));
      n.shell.material.uniforms.uE.value = 0.25 + n.act * 0.9 + n.flash;
      n.halo.rotation.z += dt * (0.4 + n.act * 3); n.halo2.rotation.x += dt * (0.3 + n.act * 2.4);
      n.halo.material.opacity = 0.25 + n.act * 0.6; n.halo2.material.opacity = (0.1 + n.act * 0.5) * pulse;
      n.g.position.y = Math.sin(t * 0.8 + id.length) * 0.25;
      n.flash = Math.max(0, n.flash - dt * 1.5);

      const s = this.streams[id];
      const lp = n.g.position.clone();
      mid.copy(lc).lerp(lp, 0.5); mid.y += 1.6;
      const pos = s.geo.attributes.position.array as Float32Array, col = s.geo.attributes.color.array as Float32Array;
      const live = Math.floor(s.P.length * (0.08 + n.act * 0.92)), cb = n.core.material.color, dir = st === 'done' ? -1 : 1;
      for (let i = 0; i < s.P.length; i++) {
        const q = s.P[i];
        q.u += dt * q.sp * (0.35 + n.act * 1.4) * dir; if (q.u > 1) q.u -= 1; if (q.u < 0) q.u += 1;
        this.bez(lc, mid, lp, q.u, out);
        const sw = Math.sin(q.u * Math.PI) * (0.25 + n.act * 0.25);
        pos[i * 3] = out.x + q.ox * sw; pos[i * 3 + 1] = out.y + q.oy * sw; pos[i * 3 + 2] = out.z + q.oz * sw;
        const vis = i < live ? (0.35 + 0.65 * Math.sin(q.u * Math.PI)) * (0.35 + n.act) : 0;
        col[i * 3] = (ca.r + (cb.r - ca.r) * q.u) * vis; col[i * 3 + 1] = (ca.g + (cb.g - ca.g) * q.u) * vis; col[i * 3 + 2] = (ca.b + (cb.b - ca.b) * q.u) * vis;
      }
      s.geo.attributes.position.needsUpdate = true; s.geo.attributes.color.needsUpdate = true;
    }

    for (let i = this.comets.length - 1; i >= 0; i--) {
      const c = this.comets[i]; c.k += dt / 1.15;
      const a = this.posOf(c.from), b = this.posOf(c.to), md = a.clone().lerp(b, 0.5); md.y += 2.4;
      const k = Math.min(c.k, 1); this.bez(a, md, b, 1 - Math.pow(1 - k, 2), out); c.head.position.copy(out);
      c.hist.unshift(out.clone()); if (c.hist.length > 26) c.hist.pop();
      c.trail.forEach((sp, j) => sp.position.copy(c.hist[Math.min(j, c.hist.length - 1)]));
      if (c.k >= 1) {
        [c.head, ...c.trail].forEach((sp) => { this.scene.remove(sp); sp.material.dispose(); });
        this.comets.splice(i, 1);
        if (c.to === 'atlas') ou.uPulse.value = 1; else this.nodes[c.to].flash = 1;
      }
    }
    for (let i = this.waves.length - 1; i >= 0; i--) { const w = this.waves[i]; w.k += dt * 0.9; w.m.scale.setScalar(1 + w.k * 7); w.m.material.opacity = Math.max(0, 1 - w.k); w.m.lookAt(this.camera.position); if (w.k >= 1) { this.scene.remove(w.m); w.m.geometry.dispose(); w.m.material.dispose(); this.waves.splice(i, 1); } }
    for (let i = this.bursts.length - 1; i >= 0; i--) { const b = this.bursts[i]; b.k += dt * 0.7; const p = b.pts.geometry.attributes.position.array as Float32Array; b.vel.forEach((v, j) => { p[j * 3] += v.x * dt; p[j * 3 + 1] += v.y * dt; p[j * 3 + 2] += v.z * dt; v.multiplyScalar(0.985); }); b.pts.geometry.attributes.position.needsUpdate = true; b.pts.material.opacity = Math.max(0, 1 - b.k); if (b.k >= 1) { this.scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); this.bursts.splice(i, 1); } }

    if (this.bloomOn) this.composer.render(); else this.renderer.render(this.scene, this.camera);

    this.fpsF++; this.fpsT += dt;
    if (this.fpsT > 2) {
      const fps = this.fpsF / this.fpsT; this.fpsF = 0; this.fpsT = 0;
      if (fps < 32 && ++this.slow >= 2) { if (this.pr > 1) { this.pr = 1; this.renderer.setPixelRatio(1); this.resize(); } else this.bloomOn = false; }
    }
    const v3 = new THREE.Vector3();
    for (const id of ALL) {
      const p = this.posOf(id); p.y += id === 'atlas' ? 2.0 : 0.95; v3.copy(p).project(this.camera);
      const el = this.tags[id];
      el.style.transform = `translate(-50%,-50%) translate(${(v3.x * 0.5 + 0.5) * this.W}px,${(-v3.y * 0.5 + 0.5) * this.H}px)`;
      el.style.opacity = v3.z < 1 ? '1' : '0';
    }
  };
}
