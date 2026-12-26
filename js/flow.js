// In-between frames for slow motion. Optical flow runs on the GPU: coarse-to-fine Lucas-Kanade in both directions, then both frames are moved towards the moment in between.
import { VS_FULL } from './shaders.js';
const H = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
`;
const LUMA = H + `uniform sampler2D uTex; uniform vec2 uStep; void main(){ float s=0.; for(int y=0;y<4;y++) for(int x=0;x<4;x++) s+=dot(texture(uTex,vUv+(vec2(x,y)-1.5)*.25*uStep).rgb,vec3(.299,.587,.114)); o=vec4(s/16.); }`;
const GRAD = H + `uniform sampler2D uTex; uniform vec2 uPx; float g(vec2 d){ return texture(uTex,vUv+d*uPx).r; } void main(){ o=vec4(g(vec2(0)),(g(vec2(1,0))-g(vec2(-1,0)))*.5,(g(vec2(0,1))-g(vec2(0,-1)))*.5,1); }`;
// flow is kept in fractions of the picture size, so levels can share it
const STEP = H + `uniform sampler2D uG, uB, uF; uniform vec2 uPx; void main(){ vec2 f=texture(uF,vUv).xy, b=vec2(0); float xx=0.,xy=0.,yy=0.;
  for(int j=-3;j<=3;j++) for(int i=-3;i<=3;i++){ vec2 d=vec2(i,j); vec3 g=texture(uG,vUv+d*uPx).rgb; float w=exp(-dot(d,d)*.11), e=g.r-texture(uB,vUv+d*uPx+f).r; w/=1.+abs(e)*12.; xx+=w*g.g*g.g; xy+=w*g.g*g.b; yy+=w*g.b*g.b; b+=w*e*g.gb; }
  xx+=2e-4; yy+=2e-4; float D=xx*yy-xy*xy; vec2 s=vec2(yy*b.x-xy*b.y,xx*b.y-xy*b.x)/D; float l=length(s); if(l>1.5) s*=1.5/l; o=vec4(f+s*uPx,0,1); }`;
const MEDIAN = H + `uniform sampler2D uF; uniform vec2 uPx;
#define S(a,b) t=a; a=min(a,b); b=max(t,b);
void main(){ vec2 v[9],t; for(int i=0;i<9;i++) v[i]=texture(uF,vUv+vec2(i%3-1,i/3-1)*uPx).xy;
  S(v[1],v[2])S(v[4],v[5])S(v[7],v[8])S(v[0],v[1])S(v[3],v[4])S(v[6],v[7])S(v[1],v[2])S(v[4],v[5])S(v[7],v[8])S(v[0],v[3])S(v[5],v[8])S(v[4],v[7])S(v[3],v[6])S(v[1],v[4])S(v[2],v[5])S(v[4],v[7])S(v[4],v[2])S(v[6],v[4])S(v[4],v[2]) o=vec4(v[4],0,1); }`;
const MIX = H + `uniform sampler2D uA, uB, uF, uR; uniform float uS; uniform bool uFlow; uniform vec2 uSize; void main(){
  vec3 a0=texture(uA,vUv).rgb, b0=texture(uB,vUv).rgb; if(!uFlow){ o=vec4(mix(a0,b0,uS),1); return; }
  vec2 p=vUv, q=vUv; for(int i=0;i<4;i++){ p=vUv-uS*texture(uF,p).xy; q=vUv-(1.-uS)*texture(uR,q).xy; }
  vec2 f=texture(uF,p).xy, r=texture(uR,q).xy; float ea=length((f+texture(uR,p+f).xy)*uSize), eb=length((r+texture(uF,q+r).xy)*uSize); // does the way back lead home? if not, the spot is covered in one frame
  vec2 ia=step(vec2(0),p)*step(p,vec2(1)), ib=step(vec2(0),q)*step(q,vec2(1)); float wa=(1.-uS)*exp(-ea*.7)*ia.x*ia.y, wb=uS*exp(-eb*.7)*ib.x*ib.y, k=1e-3;
  o=vec4((texture(uA,p).rgb*wa+texture(uB,q).rgb*wb+mix(a0,b0,uS)*k)/(wa+wb+k),1); }`;

export class Flow {
  /** prog: compiles a shader pair, quad: draws the full square */
  constructor(gl, prog, quad) {
    this.gl = gl; this.quad = quad; this.ok = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    if (this.ok) this.pr = Object.fromEntries(Object.entries({ LUMA, GRAD, STEP, MEDIAN, MIX }).map(([k, s]) => [k, prog(VS_FULL, s)])); this.sizes = new Map(); this.clips = new Map();
  }
  target(w, h, half = true) {
    const gl = this.gl, t = gl.createTexture(), f = gl.createFramebuffer(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
    half ? gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null) : gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h };
  }
  free(o) { for (const x of o) { this.gl.deleteTexture(x.t); this.gl.deleteFramebuffer(x.f); } }
  run(n, to, tex, set = {}) {
    const gl = this.gl, { p, u } = this.pr[n]; gl.useProgram(p); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, to.w, to.h);
    Object.entries(tex).forEach(([k, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[k], i); });
    for (const [k, v] of Object.entries(set)) Array.isArray(v) ? gl.uniform2f(u[k], ...v) : typeof v === 'boolean' ? gl.uniform1i(u[k], +v) : gl.uniform1f(u[k], v); this.quad();
  }
  levels(w, h) {
    const k = Math.min(1, 512 / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k), key = W + 'x' + H; let L = this.sizes.get(key); if (L) return L;
    L = []; for (let a = W, b = H; Math.min(a, b) >= 10 && L.length < 7; a = Math.ceil(a / 2), b = Math.ceil(b / 2)) L.push({ w: a, h: b, i: [this.target(a, b), this.target(a, b)], g: [this.target(a, b), this.target(a, b)], f: [this.target(a, b), this.target(a, b)] });
    this.sizes.set(key, L); return L;
  }
  /** Texture of the picture between A and B at 0..1. key changes whenever the pair does. */
  tween(id, key, A, B, w, h, s, moving) {
    let c = this.clips.get(id); if (c && (c.w !== w || c.h !== h)) { this.free([c.out, ...c.dir]); c = null; }
    const L = this.levels(w, h); if (!c) { c = { w, h, out: this.target(w, h, false), dir: [0, 1].map(() => this.target(L[0].w, L[0].h)) }; this.clips.set(id, c); }
    if (moving && c.key !== key) {
      [A, B].forEach((t, n) => L.forEach((l, i) => { this.run('LUMA', l.i[n], { uTex: i ? L[i - 1].i[n].t : t }, { uStep: [1 / l.w, 1 / l.h] }); this.run('GRAD', l.g[n], { uTex: l.i[n].t }, { uPx: [1 / l.w, 1 / l.h] }); }));
      for (const n of [0, 1]) {
        let f = null; for (let i = L.length - 1; i >= 0; i--) { const l = L[i], px = [1 / l.w, 1 / l.h]; if (!f) { f = l.f[1]; const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, f.f); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
          for (let k = 0; k < (i ? 5 : 3); k++) { const to = f === l.f[0] ? l.f[1] : l.f[0]; this.run('STEP', to, { uG: l.g[n].t, uB: l.i[1 - n].t, uF: f.t }, { uPx: px }); f = to; }
          const to = i ? (f === l.f[0] ? l.f[1] : l.f[0]) : c.dir[n]; this.run('MEDIAN', to, { uF: f.t }, { uPx: px }); f = to; }
      }
      c.key = key;
    }
    this.run('MIX', c.out, { uA: A, uB: B, uF: c.dir[0].t, uR: c.dir[1].t }, { uS: s, uFlow: moving, uSize: [L[0].w, L[0].h] }); return c.out.t;
  }
  keep(ids) { for (const [id, c] of this.clips) if (!ids(id)) { this.free([c.out, ...c.dir]); this.clips.delete(id); } }
}
