/* Procedural materials, painted once on the GPU per board size and design.
 * One full-board "bake" gives colour, roughness/metalness/height and a normal map, all in the same
 * pixel space as computeGeo() in ui.js, so inlays line up exactly with the points you tap. */
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const NOISE = /* glsl */`
precision highp float; varying vec2 vUv;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; a*=.5; } return s; }
vec3 vor(vec2 p){ vec2 i=floor(p), f=fract(p); float a=9., b=9., id=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 c=i+g; vec2 r=g+h22(c)*.86+.07-f; float d=dot(r,r);
    if(d<a){ b=a; a=d; id=h21(c+3.7); } else if(d<b) b=d; }
  return vec3(sqrt(a), sqrt(b), id); }
struct M { vec3 c; float r; float m; float h; };
M mixM(M a, M b, float k){ return M(mix(a.c,b.c,k), mix(a.r,b.r,k), mix(a.m,b.m,k), mix(a.h,b.h,k)); }

/* q.x runs along the grain */
M wood(vec2 q, vec3 lo, vec3 mid, vec3 hi, float seed){
  q += seed*37.;
  float wob = (fbm(vec2(q.x*.010, q.y*.035)+seed)-.5)*16.;
  float y = q.y + wob;
  float band = fbm(vec2(q.x*.004, y*.16)+seed*3.);
  float ring = .5+.5*sin(y*.62 + fbm(vec2(q.x*.008, y*.08))*9.);
  float fine = fbm(vec2(q.x*.05, y*1.5)+9.);
  float pore = smoothstep(.66,.80, vn(vec2(q.x*.055+seed, y*2.3)))*(.45+.55*ring);
  float figure = fbm(vec2(q.x*.028, q.y*.012)+seed*5.);
  float t = clamp(band*.75 + ring*.22 + (fine-.5)*.42, 0., 1.);
  vec3 c = t<.5 ? mix(lo,mid,t*2.) : mix(mid,hi,t*2.-1.);
  c *= .84 + .32*figure; c *= 1. - .48*pore;
  return M(c, .30+.09*fine+.14*pore, 0., -.085*pore + .012*fine);
}
/* s = px per pebble */
M leather(vec2 p, vec3 c0, float s){
  vec2 q = p/s; q += (vec2(fbm(q*.5),fbm(q*.5+11.))-.5)*1.5;
  vec3 v = vor(q), w = vor(q*2.1+5.);
  float e = smoothstep(.0,.34, v.y-v.x), e2 = smoothstep(0.,.30,w.y-w.x);
  float dome = e*(1.-.35*v.x);
  float big = fbm(p/(s*26.)), mid = fbm(p/(s*7.)+4.);
  vec3 c = c0*(.80+.30*big+.14*mid)*(.87+.13*e)*(.96+.07*v.z)*(.95+.05*e2);
  return M(c, .66-.11*dome+.08*mid, 0., (dome*.62+e2*.14)*s*.058);
}
M saffiano(vec2 p, vec3 c0, float s){
  float a=.61; vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*p/s;
  float k = vn(p/(s*2.))*.35;
  float x=abs(fract(q.x+k)-.5)*2., y=abs(fract(q.y*1.0-k)-.5)*2.;
  float r = max(smoothstep(.25,.9,x), smoothstep(.25,.9,y)*.85);
  float big = fbm(p/(s*30.));
  return M(c0*(.78+.34*big)*(.82+.20*r), .58-.08*r, 0., r*s*.05);
}
M felt(vec2 p, vec3 c0, float s){
  c0*=.95+.10*fbm(vec2(p.x*.45+p.y*.9,p.y*.45-p.x*.9)*vec2(.4,1.)/(s*34.)+50.);
  float f=0., a=1., n=0.; vec2 q=p/s;
  for(int i=0;i<4;i++){ float t=float(i)*2.1+.4+ (vn(p/(s*9.)+float(i)*7.)-.5)*2.2; mat2 R=mat2(cos(t),-sin(t),sin(t),cos(t));
    vec2 r=R*q; f+=a*smoothstep(.48,.86,vn(vec2(r.x*.20,r.y*1.25)+float(i)*13.)); n+=a; a*=.85; }
  f/=n; float big=fbm(p/(s*60.)), mid=fbm(p/(s*11.)+3.), nap=vn(q*.9+31.);
  return M(c0*(.86+.20*big+.14*mid)*(.80+.42*f)*(.93+.14*nap), .93, 0., (f*.6+nap*.5)*s*.22);
}
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
`;

const BOARD = NOISE + /* glsl */`
uniform vec2 uSize; uniform vec4 uG;   /* fx, top, bot, u */
uniform vec4 uB;                        /* barL, barW, trayL, trayW */
uniform vec3 uP;                        /* pointH, inset, radius */
uniform vec3 uFr[3], uFd[2], uPa, uPb, uBar, uTray, uTrim, uStitch, uBand, uNum;
uniform ivec3 uKind;                    /* frame, field, points: 0 wood 1 leather 2 saffiano 3 felt */
uniform vec4 uOpt;                      /* trim inlay, stitch, corners, band */
uniform float uPx, uS, uPipe; uniform sampler2D uMask; uniform int uPass;

M surf(int k, vec2 p, vec3 a, vec3 b, vec3 c, bool vert, float seed){
  float s = max(uS, uPx*.9);
  if(k==0) return wood((vert? p.yx : p)/max(uS,.5), a, b, c, seed);
  if(k==1) return leather(p+seed*91., mix(b,c,.5), max(uS*1.75, uPx*2.9));
  if(k==2) return saffiano(p+seed*91., mix(b,c,.5), max(uS*1.9, uPx*2.8));
  return felt(p+seed*91., mix(b,c,.5), max(uS*1.15, uPx*1.3));
}
float box(vec2 p, vec2 c, vec2 h, float r){ vec2 q=abs(p-c)-h+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float aa(float d){ return smoothstep(-.7*uPx,.7*uPx,d); }
void thread(inout M m, float d, float along, float w, vec3 col){
  float L=w*4.6, a=mod(along,L)/L, i=floor(along/L);
  float cap=1.-smoothstep(.30,.36,abs(a-.5)); float prof=1.-smoothstep(w*.42,w*.55,abs(d));
  float hole=(1.-smoothstep(.0,.10,abs(abs(a-.5)-.40)))*(1.-smoothstep(w*.2,w*.6,abs(d)));
  m.c*=1.-.65*hole; float k=cap*prof;
  float tw=.82+.18*sin((along+d*1.4)*6.2832/(w*1.1));
  m=mixM(m, M(col*tw*(.9+.2*h21(vec2(i,3.))), .72, 0., m.h+sqrt(max(0.,1.-pow(d/(w*.55),2.)))*w*.45), k);
  m.c*=1.-.35*(1.-smoothstep(w*.5,w*1.1,abs(d)))*(1.-k);
}
void main(){
  vec2 p=vec2(vUv.x*uSize.x,(1.-vUv.y)*uSize.y);
  float fx=uG.x, top=uG.y, bot=uG.z, u=uG.w, W=uSize.x, H=uSize.y, barL=uB.x, barW=uB.y, trL=uB.z, trW=uB.w, cy=(top+bot)*.5, hh=(bot-top)*.5;
  float wl=box(p,vec2(fx+3.*u,cy),vec2(3.*u,hh),0.), wr=box(p,vec2(barL+barW+3.*u,cy),vec2(3.*u,hh),0.);
  float th=hh-u*.12, t1=box(p,vec2(trL+trW*.5,top+th*.5),vec2(trW*.5,th*.5),3.), t2=box(p,vec2(trL+trW*.5,bot-th*.5),vec2(trW*.5,th*.5),3.);
  float well=min(wl,wr), tray=min(t1,t2); M m;
  if(well<.5*u*.02 || tray<0.){
    float d = well<0. ? -well : -tray;
    bool inW = well<.5*u*.02; vec3 f1=inW?uFd[1]:uTray, f0=inW?uFd[0]:uTray; m=surf(uKind.y,p,f1,f0,f0,true,inW?1.:2.);
    if(well<.5*u*.02){
      float lx = wl<wr ? (p.x-fx)/u : (p.x-barL-barW)/u+6.; float col=clamp(floor(lx),0.,11.), dx=abs(lx-col-.5)*u;
      bool up=p.y<cy; float t=up?(p.y-top):(bot-p.y); float hw=u*(.5-uP.y);
      float sd=(hw*(1.-t/uP.x)-dx)*uP.x/length(vec2(uP.x,hw));
      bool b = (mod(col,2.)<.5)==up; vec3 pc=b?uPb:uPa;
      M q=surf(uKind.z,p,pc*.62,pc,pc*1.16,true,3.+col+(up?0.:20.));
      if(uKind.z==0) q.r=.36;
      q.h -= uS*.5; float k=aa(sd);
      m=mixM(m,q,k);
      float seam=1.-smoothstep(0.,max(1.*uPx,uS*.6),abs(sd)); m.c*=1.-.34*seam; m.h-=seam*uS*.55; m.r=mix(m.r,.8,seam*.6);
      m.c*=1.-.16*(1.-smoothstep(0.,u*.10,sd))*k;
    }
    /* occlusion where the field meets the rails */
    m.c*=1.-.46*exp(-d/(u*.075))-.16*exp(-d/(u*.34));
  } else {
    vec2 e=min(p,uSize-p); bool side=e.x<e.y; float edge=min(e.x,e.y);
    bool mid = p.x>fx+6.*u-1. && p.x<barL+barW+1. && p.y>top && p.y<bot; bool post = p.x>barL+barW+6.*u-1. && p.x<trL+1. && p.y>top && p.y<bot;
    float seed = mid? (p.x<barL+barW*.5?7.:8.) : post? 9. : side? (p.x<W*.5?4.:5.) : (p.y<H*.5?2.:3.);
    vec3 A=uFr[0],B=uFr[1],C=uFr[2]; if(mid){ A=uBar*.62;B=uBar;C=uBar*1.45; }
    m=surf(uKind.x,p,A,B,C,side||mid||post,seed);
    if(!mid&&!post&&uKind.x==0){ float mt=1.-smoothstep(0.,1.1*uPx,abs(e.x-e.y)*.707); if(edge<max(fx,uG.y)*1.05){ m.c*=1.-.55*mt; m.h-=mt*.3; } }
    if(mid){ float s=1.-smoothstep(0.,1.2*uPx,abs(p.x-barL-barW*.5)); m.c*=1.-.8*s; m.h-=s*.6; }
    float rim=box(p,uSize*.5,uSize*.5,uP.z);           /* <0 inside */
    float ins=-rim;
    float along = side? p.y : p.x;
    if(uOpt.w>.5 && !mid && !post){                       /* marquetry band: dark/light lozenges between two stringings */
      float bw=max(1.8,fx*.17), b0=fx*.40, q=(ins-b0)/bw; float k=1.-aa((abs(q)-.5)*bw);
      float per=bw*1.5, a=abs(fract(along/per)-.5)*2.; float loz=step(abs(q)*2.,a); vec3 bc=mix(uBand*.55,vec3(.72,.50,.23),loz);
      M g=wood(vec2(along,ins)*2.2,bc*.8,bc,bc*1.15,11.); m=mixM(m,g,k);
      float st=1.-smoothstep(0.,1.1*uPx,abs(abs(q)-.5)*bw); m.c=mix(m.c,vec3(.02,.012,.006),st*.85);
    }
    if(uOpt.x>.01){                                       /* metal inlay line around the wells */
      float w=max(.9*uPx,uS*.62), off=max(1.6,fx*.17), d=abs(min(well,tray)-off)-w*.5; float k=(1.-aa(d))*(mid?0.:1.);
      m=mixM(m,M(uTrim*(.86+.2*vn(p*.9)),.30,1.,m.h+.12),k*uOpt.x); m.c*=1.-.4*(1.-smoothstep(0.,1.2*uPx,abs(d)))*(1.-k)*(mid?0.:1.);
    }
    if(uPipe>.5&&!mid&&!post){ float w=max(1.5,fx*.17), d=(ins-fx*.42)/(w*.5); float k=1.-smoothstep(.85,1.05,abs(d));
      m=mixM(m,M(uTrim,.26,1.,m.h+sqrt(max(0.,1.-d*d))*w*.5),k); m.c*=1.-.45*(1.-smoothstep(1.,2.,abs(d)))*(1.-k); }
    if(uOpt.y>.5){ float w=clamp(u*.045,1.2,2.2);
      if(!mid&&!post) thread(m, ins-fx*.42, along, w, uStitch);
      else if(mid){ thread(m,p.x-barL-barW*.2,p.y,w,uStitch); thread(m,p.x-barL-barW*.8,p.y,w,uStitch); } }
    if(uOpt.z>.5){ float c=uG.y*1.12, d=e.x+e.y-c; float k=1.-aa(d*.707); vec2 sc=e-c*.32; float r=length(sc), R=max(1.3,c*.10);
      M g=M(uTrim*(.82+.3*fbm(p*vec2(.3,1.2))),.30,1.,.9); g.h-= (1.-smoothstep(R*.8,R,r))*.8; g.c*=1.-.6*(1.-smoothstep(0.,1.2*uPx,abs(r-R))); g.c*=1.-.7*(1.-step(r,R)*0.-step(R,r))*(1.-smoothstep(0.,1.1*uPx,abs(sc.x-sc.y)*.7));
      m=mixM(m,g,k); m.c*=1.-.5*(1.-smoothstep(0.,1.6*uPx,abs(d)*.707))*(1.-k); }
    float n=texture2D(uMask,vUv).r; m=mixM(m,M(uNum,.34,uPipe>.5||uOpt.x>.01?.85:0.,m.h-.45),n);
    m.c*=1.-.10*(1.-smoothstep(0.,u*.10,well));
  }
  if(uPass==0) gl_FragColor=vec4(max(m.c,vec3(0.)),1.); else gl_FragColor=vec4(m.h,m.r,m.m,1.);
}`;

/* checker / small-piece top: uv 0..1 across the diameter */
const PIECE = NOISE + /* glsl */`
uniform int uKind, uPass; uniform vec3 uA, uB, uC, uRing; uniform vec3 uRingOpt; uniform float uPx;
void main(){
  vec2 p=vUv-.5; float r=length(p), an=atan(p.y,p.x); M m;
  if(uKind==0){ float a=fbm(vUv*3.+fbm(vUv*2.)*1.6), b=vn(vUv*140.); m=M(uA*(.92+.14*a)*(.992+.016*b),.28+.06*a,0.,0.); }
  else if(uKind==1){ float g=vn(vec2(r*230.,3.))*.55+vn(vec2(r*520.,9.))*.3+vn(vec2(r*300.,an*1.5))*.15; m=M(uA*(.88+.22*g),.36+.09*g,1.,g*.0011); }
  else if(uKind==2){ vec2 q=vec2(p.x*.82-p.y*.57,p.x*.57+p.y*.82); float w=q.y*1.+ (fbm(q*vec2(3.,5.)+2.)-.5)*.42 + sin(q.x*7.+fbm(q*3.)*4.)*.022;
    float b=.5+.5*sin(w*46.), f=fbm(vec2(q.x*9.,w*90.)), g=fbm(vec2(q.x*2.5,w*9.)+7.); float t=clamp(b*.45+g*.75-.12+(f-.5)*.45,0.,1.);
    m=M(t<.5?mix(uC,uA,t*2.):mix(uA,uB,t*2.-1.),.17+.05*f,0.,0.); }
  else if(uKind==3){ vec2 q=p*6.5+(fbm(p*5.)-.5)*1.8; vec3 v=vor(q); float e=smoothstep(0.,.10,v.y-v.x); float a=v.z*6.28+v.x*1.5;
    vec3 ir=.5+.5*cos(vec3(0.,2.1,4.2)+a+p.x*5.); m=M(uA*mix(vec3(1.),.80+.30*ir,.52)*(.90+.10*e),.18+.12*v.z,0.,(v.z-.5)*.012); }
  else if(uKind==4){ m=wood(vec2(p.x,p.y)*62.,uC,uA,uB,2.3); m.r=.32; m.h*=.004; }
  else { float s=smoothstep(.62,.9,fbm(p*9.+3.)); m=M(uA*(1.+.5*s),.14+.05*s,0.,0.); }       /* onyx */
  if(uRingOpt.x>0.){ float k=smoothstep(uRingOpt.x-uPx,uRingOpt.x+uPx,r)*(1.-smoothstep(uRingOpt.y-uPx,uRingOpt.y+uPx,r)); m=mixM(m,M(uRing,.26,uRingOpt.z,m.h),k); }
  m.c*=1.-.20*(1.-smoothstep(.0,.014,abs(r-.424)));         /* dust and shade in the step of the dish */
  if(uPass==0) gl_FragColor=vec4(m.c,1.); else gl_FragColor=vec4(m.h,m.r,m.m,1.);
}`;

const NORMAL = /* glsl */`precision highp float; varying vec2 vUv; uniform sampler2D uSrc; uniform vec2 uTexel, uScale;
void main(){ float l=texture2D(uSrc,vUv-vec2(uTexel.x,0.)).r, r=texture2D(uSrc,vUv+vec2(uTexel.x,0.)).r, d=texture2D(uSrc,vUv-vec2(0.,uTexel.y)).r, t=texture2D(uSrc,vUv+vec2(0.,uTexel.y)).r;
  vec3 n=normalize(vec3((l-r)*uScale.x,(d-t)*uScale.y,1.)); gl_FragColor=vec4(n*.5+.5,1.); }`;

export const hex = c => new THREE.Color(c);                      // three stores it linear

export function createBaker(renderer) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; scene.add(quad);
  const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const rt = (w, h, type, mip) => new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false, generateMipmaps: !!mip, minFilter: mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
  const nMat = mk(NORMAL, { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uScale: { value: new THREE.Vector2() } });
  function draw(mat, target) { quad.material = mat; const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; renderer.setRenderTarget(target); renderer.render(scene, cam); renderer.setRenderTarget(null); renderer.toneMapping = tm; }
  /** → { map, orm, normal, dispose } ; sx, sy turn one texel of height into slope */
  function run(frag, uniforms, w, h, slope, mip, old) {      // old: a result of the same size whose textures are painted over
    const mat = mk(frag, Object.assign({ uPass: { value: 0 } }, uniforms));
    const [a, b, n] = old ? old.all : [rt(w, h, THREE.HalfFloatType, mip), rt(w, h, THREE.HalfFloatType, mip), rt(w, h, THREE.UnsignedByteType, mip)];
    draw(mat, a); mat.uniforms.uPass.value = 1; draw(mat, b);
    nMat.uniforms.uSrc.value = b.texture; nMat.uniforms.uTexel.value.set(1 / w, 1 / h); nMat.uniforms.uScale.value.set(slope, slope);
    draw(nMat, n); mat.dispose();
    const all = [a, b, n]; all.forEach(t => { t.texture.anisotropy = 4; });
    return { all, w, h, map: a.texture, orm: b.texture, normal: n.texture, dispose() { all.forEach(t => t.dispose()); } };
  }
  return {
    board: (uniforms, w, h, pxRatio, old) => { if (old && (old.w !== w || old.h !== h)) { old.dispose(); old = null; } return run(BOARD, uniforms, w, h, pxRatio * 0.5, false, old); },
    piece: (uniforms, size) => run(PIECE, uniforms, size, size, size * 0.5, true),
  };
}
