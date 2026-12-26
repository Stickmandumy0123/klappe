const HEAD = `#version 300 es
precision highp float; precision highp sampler3D;
`;
const COMMON = `
uniform float uAdj[15]; uniform vec3 uHsl[8], uLift, uGam, uGain; uniform bool uHslOn, uCurOn, uWhOn, uSecOn; uniform float uSec[14]; uniform sampler2D uCur; uniform vec3 uSh, uHi; uniform float uTime; uniform float uLutAmt, uLutN; uniform sampler3D uLut;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float lum(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
vec3 toHsv(vec3 c){ vec4 K=vec4(0,-1./3.,2./3.,-1); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g)); vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y); return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-6)),d/(q.x+1e-6),q.x); }
vec3 toRgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1),clamp(p-1.,0.,1.),c.y); }
// shift hue (turns), scale saturation, move brightness while keeping the hue
vec3 hslMove(vec3 c, float dh, float ds, float dl){ vec3 h=toHsv(c); h.x=fract(h.x+dh); c=toRgb(h); float l=lum(c); c=mix(vec3(l),c,max(0.,1.+ds)); return dl>0.?mix(c,1.-(1.-c)*(1.-dl*.6),h.y):c*(1.+dl*.75*h.y); }
const float HC[9]=float[9](0.,30.,60.,120.,180.,225.,270.,315.,360.);
vec3 curves(vec3 c){
  c=vec3(texture(uCur,vec2(c.r*255./256.+.5/256.,.25)).r,texture(uCur,vec2(c.g*255./256.+.5/256.,.25)).g,texture(uCur,vec2(c.b*255./256.+.5/256.,.25)).b);
  vec3 h=toHsv(c); vec4 q=texture(uCur,vec2(h.x*255./256.+.5/256.,.75)); float ls=texture(uCur,vec2(lum(c)*255./256.+.5/256.,.75)).a; float w=smoothstep(.02,.15,h.y); vec4 d=(vec4(q.rgb,ls)-128./255.)*2.; d*=step(.006,abs(d));
  return any(notEqual(d,vec4(0)))?hslMove(c,d.r*.25*w,(1.+d.g*w)*(1.+d.a)-1.,d.b*w):c; }
vec3 bands(vec3 c){ vec3 h=toHsv(c); float a=h.x*360.; vec3 m=vec3(0); for(int i=0;i<8;i++) if(a>=HC[i]&&a<=HC[i+1]){ float t=smoothstep(0.,1.,(a-HC[i])/(HC[i+1]-HC[i])); m=mix(uHsl[i],uHsl[i==7?0:i+1],t); break; }
  m*=smoothstep(.02,.18,h.y); return hslMove(c,m.x/12.,m.y,m.z); }
vec3 secondary(vec3 c){ vec3 h=toHsv(c); float d=abs(h.x*360.-uSec[1]); d=min(d,360.-d); float s=uSec[7], L=lum(c);
  float k=(1.-smoothstep(uSec[2]*.5*(1.-s*.5),uSec[2]*.5*(1.+s)+.5,d))*smoothstep(uSec[3]-s*.2-.001,uSec[3]+.001,h.y)*(1.-smoothstep(uSec[4]-.001,uSec[4]+s*.2+.001,h.y))*smoothstep(uSec[5]-s*.2-.001,uSec[5]+.001,L)*(1.-smoothstep(uSec[6]-.001,uSec[6]+s*.2+.001,L));
  if(uSec[0]>.5) return mix(vec3(L*.35),c,k);
  vec3 n=hslMove(c,uSec[8]*.5,uSec[9],uSec[10]); n*=vec3(1.+uSec[11]*.25,1.-uSec[12]*.18,1.-uSec[11]*.25); return clamp(mix(c,n,k),0.,1.); }
vec3 grade(vec3 c, vec2 p, vec2 px){
  c*=exp2(uAdj[0]*1.6); c+=uAdj[1]*.25;
  c*=vec3(1.+uAdj[4]*.2+uAdj[5]*.07, 1.-uAdj[5]*.15, 1.-uAdj[4]*.22+uAdj[5]*.07);
  c=(c-.5)*(1.+uAdj[2]*(uAdj[2]>0.?1.:.75))+.5;
  float l=clamp(lum(c),0.,1.);
  c+=uAdj[6]*.32*smoothstep(.35,1.,l)*(uAdj[6]>0.?1.-l*.5:1.); c+=uAdj[7]*.34*(1.-smoothstep(0.,.65,l))*(.25+.75*smoothstep(0.,.25,l));
  c+=uAdj[12]*.3*smoothstep(.55,1.,l); c+=uAdj[13]*.22*(1.-smoothstep(0.,.4,l));
  l=lum(c); float mx=max(c.r,max(c.g,c.b)), mn=min(c.r,min(c.g,c.b)); c=mix(vec3(l),c,(1.+uAdj[3])*(1.+uAdj[14]*(1.-clamp((mx-mn)/max(mx,.001),0.,1.)))); l=clamp(l,0.,1.);
  c+=uSh*(1.-l)*(1.-l*.5)+uHi*l;
  c=mix(c,c*.74+.15,uAdj[8]);
  c=clamp(c,0.,1.);
  if(uLutAmt>0.) c=mix(c,texture(uLut,c*((uLutN-1.)/uLutN)+.5/uLutN).rgb,uLutAmt);
  if(uCurOn) c=curves(c);
  if(uWhOn){ c=c*uGain+uLift*(1.-c); c=pow(clamp(c,0.,1.),1./uGam); }
  if(uHslOn) c=clamp(bands(c),0.,1.);
  if(uSecOn) c=secondary(c);
  vec2 v=(p-.5)*1.42; float d=dot(v,v); c*=uAdj[10]>0.?1.-uAdj[10]*smoothstep(.18,1.05,d):1.; if(uAdj[10]<0.) c=mix(c,vec3(1),-uAdj[10]*smoothstep(.18,1.05,d));
  c+=(hash(floor(px)+fract(uTime)*917.)-.5)*uAdj[11]*.35;
  return clamp(c,0.,1.);
}`;

export const VS_LAYER = HEAD + `
in vec2 aPos; uniform vec2 uRes,uSize,uCenter; uniform float uRot; out vec2 vUv, vLoc;
void main(){ vUv=aPos; vLoc=(aPos-.5)*uSize; float s=sin(uRot),c=cos(uRot); vec2 p=uCenter+vec2(vLoc.x*c-vLoc.y*s, vLoc.x*s+vLoc.y*c);
  gl_Position=vec4(p.x/uRes.x*2.-1., 1.-p.y/uRes.y*2., 0,1); }`;

export const FS_LAYER = HEAD + COMMON + `
in vec2 vUv, vLoc; out vec4 o;
uniform sampler2D uTex, uDst; uniform vec4 uCrop; uniform vec2 uFlip, uSize, uRes, uTexel; uniform float uOp, uReveal; uniform int uBlend, uMask; uniform bool uPremul;
uniform vec4 uMRect; uniform vec4 uMOpt; // rot, feather, round, invert
uniform sampler2D uMat; uniform vec2 uMatP; uniform vec4 uStab; uniform float uAsp; // cut-out: on, edge ; camera correction: turn+scale, shift in picture heights
uniform vec4 uKey; uniform vec3 uKey2; // rgb+sim, smooth, spill, mode (0 color, 1 black, 2 white) ; sim<0 = off
float sdHeart(vec2 p){ p.x=abs(p.x); if(p.y+p.x>1.) return length(p-vec2(.25,.75))-sqrt(2.)/4.; vec2 a=p-vec2(0,1), b=p-.5*max(p.x+p.y,0.); return sqrt(min(dot(a,a),dot(b,b)))*sign(p.x-p.y); }
float sdStar(vec2 p, float r, float rf){ const vec2 k1=vec2(.809016994375,-.587785252292), k2=vec2(-k1.x,k1.y); p.x=abs(p.x); p-=2.*max(dot(k1,p),0.)*k1; p-=2.*max(dot(k2,p),0.)*k2; p.x=abs(p.x); p.y-=r; vec2 ba=rf*vec2(-k1.y,k1.x)-vec2(0,1); float h=clamp(dot(p,ba)/dot(ba,ba),0.,r); return length(p-ba*h)*sign(p.y*ba.x-p.x*ba.y); }
float mask(){
  if(uMask==0) return 1.;
  vec2 p=vLoc-uMRect.xy*uSize; float s=sin(-uMOpt.x),c=cos(-uMOpt.x); p=vec2(p.x*c-p.y*s,p.x*s+p.y*c);
  vec2 h=max(uMRect.zw*uSize*.5,vec2(.5)); float d;
  if(uMask==1) d=p.y; else if(uMask==2) d=abs(p.y)-h.y;
  else if(uMask==3) d=(length(p/h)-1.)*min(h.x,h.y);
  else if(uMask==4){ float r=uMOpt.z*min(h.x,h.y); vec2 q=abs(p)-h+r; d=min(max(q.x,q.y),0.)+length(max(q,0.))-r; }
  else if(uMask==5) d=sdHeart(vec2(p.x/h.x*.6,-p.y/h.y*.56+.55))*min(h.x,h.y)*1.7;
  else d=sdStar(vec2(p.x/h.x,-p.y/h.y),1.,.45)*min(h.x,h.y);
  float f=max(.75,uMOpt.y*uSize.y*.5), a=1.-smoothstep(-f,f,d);
  return uMOpt.w>.5?1.-a:a;
}
vec2 cc(vec3 c){ return vec2(-.1146*c.r-.3854*c.g+.5*c.b, .5*c.r-.4542*c.g-.0458*c.b); }
vec3 soft(vec3 b, vec3 s){ return mix(2.*b*s+b*b*(1.-2.*s), sqrt(b)*(2.*s-1.)+2.*b*(1.-s), step(.5,s)); }
vec3 blend(vec3 b, vec3 s){
  if(uBlend==1) return b*s; if(uBlend==2) return b+s-b*s;
  if(uBlend==3) return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b));
  if(uBlend==4) return min(b,s); if(uBlend==5) return max(b,s); if(uBlend==6) return soft(b,s);
  if(uBlend==7) return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));
  if(uBlend==8) return min(vec3(1),b/max(1.-s,1e-4)); if(uBlend==9) return 1.-min(vec3(1),(1.-b)/max(s,1e-4));
  if(uBlend==10) return min(vec3(1),b+s); return abs(b-s);
}
void main(){
  if(vUv.x>uReveal) discard;
  vec2 uv=mix(vUv,1.-vUv,uFlip); uv=uCrop.xy+uv*(1.-uCrop.xy-uCrop.zw);
  if(uAsp>0.){ vec2 q=(uv-.5)*vec2(uAsp,1); q=vec2(uStab.x*q.x+uStab.y*q.y,uStab.x*q.y-uStab.y*q.x)+uStab.zw; uv=q/vec2(uAsp,1)+.5; }
  vec4 t=texture(uTex,uv);
  if(uPremul){ if(t.a>0.) t.rgb/=t.a; }
  else if(uAdj[9]!=0.){ vec3 n=texture(uTex,uv+vec2(uTexel.x,0)).rgb+texture(uTex,uv-vec2(uTexel.x,0)).rgb+texture(uTex,uv+vec2(0,uTexel.y)).rgb+texture(uTex,uv-vec2(0,uTexel.y)).rgb; t.rgb=clamp(t.rgb+(t.rgb-n*.25)*uAdj[9]*2.5,0.,1.); }
  float a=t.a*uOp*mask();
  if(uMatP.x>.5){ float q=clamp((texture(uMat,uv).r-.03)/.94,0.,1.), e=uMatP.y*.8; a*=e>0.?clamp((q-e)/(1.-e),0.,1.):clamp(q/(1.+e),0.,1.); }
  if(uKey.w>=0.&&uKey2.z>.5){ // luminance key: the colour is un-mixed from black/white, so soft edges stay clean
    vec3 q=uKey2.z>1.5?1.-t.rgb:t.rgb; float m=max(q.r,max(q.g,q.b)), k=clamp((m-uKey.w*.35)/(uKey2.x*1.6+.03),0.,1.); k*=mix(1.,m,clamp(uKey2.x*2.5,0.,1.)); q=clamp(q/max(max(k,m),.02),0.,1.); t.rgb=mix(t.rgb,uKey2.z>1.5?1.-q:q,1.-k); a*=k; }
  else if(uKey.w>=0.){ float d=distance(cc(t.rgb),cc(uKey.rgb)), e=uKey.w*.5; a*=smoothstep(e,e+uKey2.x*.4+.004,d);
    vec3 k=uKey.rgb; float m; if(k.g>=k.r&&k.g>=k.b){ m=max(t.r,t.b); t.g=mix(t.g,min(t.g,m),uKey2.y); } else if(k.b>=k.r){ m=max(t.r,t.g); t.b=mix(t.b,min(t.b,m),uKey2.y); } else { m=max(t.g,t.b); t.r=mix(t.r,min(t.r,m),uKey2.y); } }
  vec3 c=grade(t.rgb,vUv,gl_FragCoord.xy);
  if(uBlend==0) o=vec4(c*a,a);
  else { vec3 b=texelFetch(uDst,ivec2(gl_FragCoord.xy),0).rgb; o=vec4(mix(b,blend(b,c),a),1); }
}`;

export const VS_FULL = HEAD + `in vec2 aPos; out vec2 vUv; void main(){ vUv=aPos; gl_Position=vec4(aPos*2.-1.,0,1); }`;

export const FS_FX = HEAD + COMMON + `
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uRes; uniform int uFx; uniform float uAmt,uMix,uSpd,uTw;
vec3 T(vec2 p){ return texture(uTex,p).rgb; }
vec3 mir(vec2 p){ return T(1.-abs(1.-mod(p,2.))); }
vec3 disc(vec2 p,float r){ vec3 s=vec3(0); for(int i=0;i<48;i++){ float a=float(i)*2.39996, d=sqrt((float(i)+.5)/48.)*r; s+=T(p+vec2(cos(a),sin(a))*d*vec2(uRes.y/uRes.x,1)); } return s/48.; }
vec3 fx(vec2 p){
  float A=uAmt,t=uTime*uSpd*2.; vec2 asp=vec2(uRes.x/uRes.y,1);
  if(uFx==1) return disc(p,A*.06);
  if(uFx==2){ vec2 d=vec2(A*.018,0); return vec3(T(p+d).r,T(p).g,T(p-d).b); }
  if(uFx==3){ float k=floor(t*14.), on=step(.45,hash(vec2(k,3.))), y=floor(p.y*18.), s=(hash(vec2(y,k))-.5)*step(.7,hash(vec2(y+9.,k)))*A*.25*on; p.x+=s; vec2 d=vec2(A*.012*on,0); return vec3(mir(p+d).r,mir(p).g,mir(p-d).b); }
  if(uFx==4){ vec2 s=vec2(sin(t*31.)+sin(t*47.),cos(t*37.)+sin(t*53.))*A*.009; return T((p-.5)*(1.-A*.06)+.5+s); }
  if(uFx==5){ float z=pow(1.-fract(t*2.),3.)*A*.22; return T((p-.5)*(1.-z)+.5); }
  if(uFx==6){ p.x+=sin(p.y*240.+t*9.)*.0007*A+(hash(vec2(floor(p.y*uRes.y*.25),floor(t*24.)))-.5)*.004*A; float b=smoothstep(.02,.0,abs(p.y-fract(t*.13)))*A; p.x+=b*.03; vec2 d=vec2(.004*A,0); vec3 c=vec3(T(p+d).r,T(p).g,T(p-d).b); c*=1.-.14*A*step(.5,fract(p.y*uRes.y/4.)); c+=(hash(floor(p*uRes*.5)+floor(t*24.))-.5)*.16*A+b*.12; return mix(c,vec3(lum(c))*vec3(1.05,1,.96),.25*A); }
  if(uFx==7){ float n=mix(260.,18.,sqrt(A)); vec2 g=vec2(n,n/asp.x); return T((floor(p*g)+.5)/g); }
  if(uFx==8) return T(vec2(.5-abs(p.x-.5),p.y));
  if(uFx==9){ vec2 q=(p-.5)*asp; float n=floor(mix(4.,14.,A)), a=atan(q.y,q.x)+t*.15, s=6.28318/n; a=abs(mod(a,s)-s*.5); return mir(vec2(cos(a),sin(a))*length(q)/asp+.5); }
  if(uFx==10){ vec2 e=1.6/uRes; vec3 gx=T(p+vec2(e.x,0))-T(p-vec2(e.x,0)), gy=T(p+vec2(0,e.y))-T(p-vec2(0,e.y)); vec3 g=sqrt(gx*gx+gy*gy)*3.4; return mix(T(p),T(p)*.12+g*(.7+.5*cos(t+vec3(0,2,4)+p.xyx*4.)),A); }
  if(uFx==11) return mix(T(p),vec3(1),A*step(.5,fract(uTime*3.))*.9); // 3 flashes/s
  if(uFx==12){ vec3 c=T(p); float a=smoothstep(.75,.0,distance(p,vec2(.5+.6*sin(t*.5),.9+.2*cos(t*.7)))), b=smoothstep(.6,.0,distance(p,vec2(.05+.2*cos(t*.4),.4+.4*sin(t*.3)))); vec3 l=vec3(1.,.42,.12)*a+vec3(.95,.15,.35)*b; return 1.-(1.-c)*(1.-l*A); }
  if(uFx==13){ vec2 q=(p-.5)*2.; float r=dot(q,q); return T(q*(1.-A*.35+A*.35*r*.5)*.5+.5); }
  if(uFx==14){ float h=mix(0.,.18,A); return T(p)*step(h,p.y)*step(p.y,1.-h); }
  if(uFx==15) return mir(p+vec2(sin(p.y*14.+t*3.),cos(p.x*12.+t*2.6))*A*.018);
  if(uFx==30){ vec2 q=(p-.5)*asp; float r=length(q), w=sin(r*46.-t*9.)*exp(-r*2.2), a=(uTw-.5)*5.*A*exp(-r*3.)+w*.12*A*uTw; vec2 d=q/max(r,1e-3)*w*A*.03; q=vec2(q.x*cos(a)-q.y*sin(a),q.x*sin(a)+q.y*cos(a))+d; return mir(q/asp+.5)*(1.+w*A*.18); }
  if(uFx==16){ vec3 g=vec3(0); for(int i=0;i<48;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/48.)*.09; vec3 q=T(p+vec2(cos(a),sin(a))*d/asp); g+=q*smoothstep(.45,.95,lum(q)); } return 1.-(1.-T(p))*(1.-clamp(g/48.*A*2.4,0.,1.)); }
  if(uFx==17){ vec3 s=vec3(0); for(int i=0;i<32;i++) s+=T(p+vec2((float(i)/31.-.5)*A*.16,0)); return s/32.; }
  if(uFx==18){ vec3 s=vec3(0); for(int i=0;i<32;i++) s+=T((p-.5)*(1.-float(i)/31.*A*.3)+.5); return s/32.; }
  if(uFx==19){ vec3 s=vec3(0); for(int i=0;i<32;i++){ float a=(float(i)/31.-.5)*A*.5; vec2 q=(p-.5)*asp; s+=mir(vec2(q.x*cos(a)-q.y*sin(a),q.x*sin(a)+q.y*cos(a))/asp+.5); } return s/32.; }
  if(uFx==20){ float n=mix(16.,3.,A); return floor(T(p)*n+.5)/n; }
  if(uFx==21){ vec3 c=T(p); return mix(c,abs(1.-2.*abs(c-.5))*step(.5,c)+c*step(c,vec3(.5)),A); }
  if(uFx==22) return mix(T(p),1.-T(p),A);
  if(uFx==23){ vec2 q=(p-.5)*asp; float r=length(q), a=A*4.*pow(max(0.,1.-r/.6),2.); return T(vec2(q.x*cos(a)-q.y*sin(a),q.x*sin(a)+q.y*cos(a))/asp+.5); }
  if(uFx==24){ vec2 q=p*asp*5.; for(int i=0;i<4;i++) q+=vec2(sin(q.y*1.3+t*.9+float(i)),cos(q.x*1.2+t*.7+float(i)*2.))*.6; return mir(p+vec2(sin(q.x),cos(q.y))*A*.03); }
  if(uFx==25){ float n=A<.34?2.:A<.67?3.:4.; return T(fract(p*n)); }
  if(uFx==26){ vec2 c=vec2(.5,.85), d=(c-p)/40.; vec3 s=vec3(0); vec2 q=p; float w=1.; for(int i=0;i<40;i++){ q+=d; vec3 k=T(q); s+=k*smoothstep(.55,1.,lum(k))*w; w*=.955; } return 1.-(1.-T(p))*(1.-clamp(s*.09*A,0.,1.)); }
  if(uFx==27) return T(p)*(1.-A*.35*hash(vec2(floor(t*12.),2.)));
  if(uFx==28){ float x=p.x*asp.x+p.y*.35, k=fract(t*.45)*(asp.x+1.4)-.5; return T(p)+vec3(1,.96,.88)*exp(-pow((x-k)*7.,2.))*A*.7*(.3+lum(T(p))); }
  if(uFx==29){ vec2 e=1.5/uRes; return mix(T(p),vec3(.5+lum(T(p+e)-T(p-e))*2.),A); }
  return T(p);
}
void main(){ vec3 b=T(vUv), c=uFx==0?b:fx(vUv);
  if(uAdj[9]!=0.){ vec2 e=1./uRes; c=clamp(c+(b-(T(vUv+vec2(e.x,0))+T(vUv-vec2(e.x,0))+T(vUv+vec2(0,e.y))+T(vUv-vec2(0,e.y)))*.25)*uAdj[9]*2.5,0.,1.); }
  o=vec4(mix(b,grade(c,vUv,gl_FragCoord.xy),uMix),1); }`;

export const FS_TRANS = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uTex,uB; uniform vec2 uRes; uniform int uId; uniform float uP;
vec3 A(vec2 p){ return texture(uTex,p).rgb; } vec3 B(vec2 p){ return texture(uB,p).rgb; }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 mir(vec2 p){ return 1.-abs(1.-mod(p,2.)); }
void main(){ vec2 p=vUv; float t=uP, e=t<.5?4.*t*t*t:1.-pow(2.-2.*t,3.)*.5; vec3 c; float asp=uRes.x/uRes.y;
  if(uId==0) c=mix(A(p),B(p),t);
  else if(uId==1||uId==2){ vec3 k=vec3(uId==2?1.:0.); c=t<.5?mix(A(p),k,smoothstep(0.,1.,t*2.)):mix(k,B(p),smoothstep(0.,1.,t*2.-1.)); }
  else if(uId==3) c=p.x+e<1.?A(p+vec2(e,0)):B(p+vec2(e-1.,0));
  else if(uId==4) c=p.x>e?A(p-vec2(e,0)):B(p+vec2(1.-e,0));
  else if(uId==5) c=p.y>e?A(p-vec2(0,e)):B(p+vec2(0,1.-e));
  else if(uId==6) c=p.y+e<1.?A(p+vec2(0,e)):B(p+vec2(0,e-1.));
  else if(uId==7){ float x=1.-e; c=p.x<x?A(p+vec2(e*.25,0))*(1.-.45*e):B(p-vec2(x,0)); }
  else if(uId==8) c=mix(B(p),A(p),smoothstep(-.02,.02,p.x-e*1.04+.02));
  else if(uId==9){ float d=length((p-.5)*vec2(asp,1)), r=e*length(vec2(asp,1))*.52; c=mix(B(p),A(p),smoothstep(-.004,.004,d-r)); }
  else if(uId==10){ vec3 a=vec3(0),b=vec3(0); for(int i=0;i<12;i++){ float k=float(i)/12.; a+=A((p-.5)/(1.+e*2.2*(1.-.12*k))+.5); b+=B(mir((p-.5)/(.45+.55*e*(1.-.06*k*(1.-e)))+.5)); } c=mix(a,b,smoothstep(.35,.65,t))/12.; }
  else if(uId==11){ vec3 a=vec3(0),b=vec3(0); for(int i=0;i<12;i++){ float k=(float(i)/12.-.5)*.5*sin(3.14159*t), x=e*3.14159+k; vec2 q=(p-.5)*vec2(asp,1); mat2 m=mat2(cos(x),-sin(x),sin(x),cos(x)); x-=3.14159; mat2 n=mat2(cos(x),-sin(x),sin(x),cos(x)); a+=A(mir(m*q/vec2(asp,1)+.5)); b+=B(mir(n*q/vec2(asp,1)+.5)); } c=(t<.5?a:b)/12.; }
  else if(uId==12){ float r=sin(3.14159*t)*.07; vec3 s=vec3(0); float m=smoothstep(.2,.8,t); for(int i=0;i<32;i++){ float a=float(i)*2.39996,d=sqrt((float(i)+.5)/32.)*r; vec2 q=p+vec2(cos(a)/asp,sin(a))*d; s+=mix(A(q),B(q),m); } c=s/32.; }
  else if(uId==13){ float k=floor(t*16.), w=sin(3.14159*t), y=floor(p.y*16.); vec2 q=mir(p+vec2((hash(vec2(y,k))-.5)*w*.5*step(.4,hash(vec2(y,k+7.))),0)), d=vec2(w*.03,0); c=hash(vec2(k,y+3.))>t?vec3(A(q+d).r,A(q).g,A(q-d).b):vec3(B(q+d).r,B(q).g,B(q-d).b); }
  else if(uId==14){ float n=mix(400.,14.,sin(3.14159*t)); vec2 g=vec2(n,floor(n/asp)); vec2 q=(floor(p*g)+.5)/g; c=mix(A(q),B(q),smoothstep(.4,.6,t)); if(t<=0.)c=A(p); if(t>=1.)c=B(p); }
  else if(uId==16){ float w=sin(3.14159*t)*.35; vec3 a=vec3(0); for(int i=0;i<24;i++){ vec2 q=p+vec2(e+(float(i)/23.-.5)*w,0); a+=q.x<1.?A(vec2(max(q.x,0.),q.y)):B(vec2(min(q.x-1.,1.),q.y)); } c=a/24.; }
  else if(uId==17){ vec2 q=(p-.5)*vec2(asp,1); float a=fract(atan(q.x,q.y)/6.28318+1.); c=mix(A(p),B(p),1.-smoothstep(-.002,.002,a-e*1.004)); if(t<=0.)c=A(p); }
  else if(uId==18){ float l=dot(B(p),vec3(.2126,.7152,.0722)); c=mix(A(p),B(p),smoothstep(0.,.25,e*1.25-(1.-l))); if(t<=0.)c=A(p); if(t>=1.)c=B(p); }
  else if(uId==19){ float f=exp(-pow((t-.5)*7.,2.)); c=(t<.5?A(p):B(p)); c=1.-(1.-c)*(1.-vec3(1,.93,.8)*f); c+=f*.4; }
  else if(uId==20){ float k=floor(p.y*7.), d=mod(k,2.)*2.-1.; float x=p.x+d*e; c=x<0.?B(vec2(x+1.,p.y)):x>1.?B(vec2(x-1.,p.y)):A(vec2(x,p.y)); }
  else if(uId==21){ float x=e; c=p.x<x?B(vec2(p.x/max(x,1e-4),p.y)):A(vec2((p.x-x)/max(1.-x,1e-4),p.y)); }
  else { float k=floor(p.x*8.)/8.; float x=clamp(e*1.7-k*.7,0.,1.); c=(mod(p.x*8.,2.)<1.?p.y:1.-p.y)<x?B(p):A(p); }
  o=vec4(c,1); }`;

export const FS_COPY = HEAD + `in vec2 vUv; out vec4 o; uniform sampler2D uTex; void main(){ o=vec4(texture(uTex,vUv).rgb,1); }`;
export const FS_BLUR = HEAD + `in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uDir; void main(){ vec3 s=vec3(0); float w=0.; for(int i=-8;i<=8;i++){ float g=exp(-float(i*i)/26.); s+=texture(uTex,vUv+uDir*float(i)).rgb*g; w+=g; } o=vec4(s/w,1); }`;
