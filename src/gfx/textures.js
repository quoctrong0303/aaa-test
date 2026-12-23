// All surface textures are baked on the GPU at load: no external image files.
import * as THREE from 'three';

export const NOISE = /* glsl */`
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n*7.1+3.7)); }
float pn(vec2 x,float per){ vec2 i=floor(x),f=fract(x); f=f*f*f*(f*(f*6.-15.)+10.);
  #define C(o) h21(mod(i+o,per)+.17)
  return mix(mix(C(vec2(0,0)),C(vec2(1,0)),f.x),mix(C(vec2(0,1)),C(vec2(1,1)),f.x),f.y); }
float pa(vec2 x,vec2 per){ vec2 i=floor(x),f=fract(x); f=f*f*(3.-2.*f); return mix(mix(C(vec2(0,0)),C(vec2(1,0)),f.x),mix(C(vec2(0,1)),C(vec2(1,1)),f.x),f.y); }
float pf(vec2 u,float per,int oct){ float s=0.,a=.5; for(int i=0;i<oct;i++){ s+=a*pn(u*per+float(i)*per,per); per*=2.; a*=.5; } return s; }
float ridge(vec2 u,float per,int oct){ float s=0.,a=.5; for(int i=0;i<oct;i++){ s+=a*(1.-abs(2.*pn(u*per,per)-1.)); per*=2.; a*=.5; } return s; }
vec3 vor(vec2 u,float per){ vec2 x=u*per,i=floor(x),f=fract(x); float d1=9.,d2=9.,id=0.;
  for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++){ vec2 g=vec2(a,b),o=h22(mod(i+g,per)+.31); vec2 r=g+o*.85+.07-f; float d=dot(r,r); if(d<d1){d2=d1;d1=d;id=h21(mod(i+g,per)+.77);} else if(d<d2)d2=d; }
  return vec3(sqrt(d1),sqrt(d2),id); }
`;

// Each surface defines S(uv) -> vec4(height, tint, rough, unused) and col(s,uv).
const SURF = {
  brick: [2.0, `
    vec4 S(vec2 u){ vec2 w=u+(vec2(pf(u,5.,4),pf(u+.5,5.,4))-.5)*.014; float r=mod(floor(w.y*8.),8.),h0=h21(vec2(r,4.7)); // courses of one height, stones of any length
      vec2 q=vec2(w.x*4.+h0*3.+.5*mod(r,2.)+.17*sin(6.2832*(w.x*2.+h0)),w.y*8.); float c=mod(floor(q.x),4.); vec2 f=fract(q); float wide=1.; if(h21(vec2(c,r)+3.1)>.80){ float k=step(.46,f.x); f.x=k>.5?(f.x-.46)/.54:f.x/.46; c+=k*9.; wide=.5; }
      float a=h21(vec2(c,r)+.5),b2=h21(vec2(c,r)+9.3); vec2 e=min(f,1.-f)*vec2(wide,.5); float rr=.05+.07*b2; float ed=min(min(e.x,e.y),rr-length(max(rr-e,0.))); // worn corners
      float n=pf(u,8.,6),g=pf(u+.27,16.,4); float chip=smoothstep(.50,.68,pf(u+.13,11.,4))*smoothstep(.17,.02,min(e.x,e.y)); float b=smoothstep(.0,.045,ed+(g-.5)*.075)*(1.-.75*chip);
      float ck=1.-smoothstep(.965,.995,1.-abs(2.*pn(w*7.+3.,7.)-1.))*step(.80,a)*smoothstep(.47,.60,pf(u+.61,12.,3))*.8; float sunk=step(.93,b2); // a few stones have crumbled back into the wall
      float h=b*(.50+.26*a+(f.x-.5)*(b2-.5)*.22+(f.y-.5)*(a-.5)*.14)*(1.-.55*sunk)+n*.34+g*.08-(1.-ck)*.13; return vec4(h,a*.62+n*.62-.10*sunk-.12*chip,.95-b*.10-n*.13,b*ck); }
    vec3 col(vec4 s,vec2 u){ float soot=smoothstep(.40,.66,pf(u+.7,3.,5)); vec3 c=mix(vec3(.068,.066,.073),vec3(.248,.230,.210),clamp((s.y-.30)*1.25,0.,1.)); c*=mix(vec3(1.05,1.,.94),vec3(.93,.98,1.06),pf(u+.33,4.,3)); return c*1.16*(.42+.58*s.w)*(1.-.34*soot); }`],
  rock: [2.9, `
    vec4 S(vec2 u){ vec2 w=u+(vec2(pf(u,3.,4),pf(u+.43,3.,4))-.5)*.16; float r=ridge(w,3.,6),n=pf(u,8.,6);
      float bed=pa(vec2(w.x*2.+.3,w.y*14.),vec2(2.,14.))*.6+pa(vec2(w.x*4.,w.y*34.),vec2(4.,34.))*.4; // bedding, laid down in courses
      float f1=1.-abs(2.*pn(w*4.+7.,4.)-1.), f2=1.-abs(2.*pn(w.yx*7.+3.,7.)-1.); float ck=1.-smoothstep(.955,.995,f1)*smoothstep(.45,.62,n)-.6*smoothstep(.965,.995,f2)*smoothstep(.55,.42,n); // a few broken fractures, never closed cells
      ck=clamp(ck,0.,1.); float h=r*.50+n*.42+bed*.20-(1.-ck)*.14; return vec4(h,n*.75+bed*.28,.95-n*.2,ck); }
    vec3 col(vec4 s,vec2 u){ vec3 c=mix(vec3(.07,.068,.075),vec3(.25,.235,.22),clamp((s.y-.5)*1.05+.44,0.,1.)); return c*(.6+.4*s.w)*(.72+.42*smoothstep(.3,1.,s.x)); }`],
  ground: [1.7, `
    vec4 S(vec2 u){ float n=pf(u,6.,7); vec3 v=vor(u,18.); vec3 v2=vor(u+.37,40.); float peb=smoothstep(.42,.1,v.x)*step(.55,v.z); float p2=smoothstep(.4,.1,v2.x)*step(.5,v2.z);
      float lie=smoothstep(.46,.66,pf(u+.21,5.,3)); peb*=lie*step(.7,v.z); p2*=.25+.75*lie; // stones gather in drifts, bare sand between
      float rip=.5+.5*sin(6.2832*(u.y*13.+u.x*5.+(pf(u+.6,3.,4)-.5)*5.)); rip=pow(rip,1.6)*(1.-lie)*smoothstep(.35,.6,pf(u+.8,4.,3));
      float h=n*.62+peb*.20+p2*.05+rip*.075+pf(u,60.,2)*.05; return vec4(h,n*.75+peb*.30*v.z+p2*.08+rip*.05,.97-peb*.2,peb); }
    vec3 col(vec4 s,vec2 u){ return mix(vec3(.05,.045,.043),vec3(.21,.19,.175),clamp(s.y-.12,0.,1.)); }`],
  paving: [1.5, `
    vec4 S(vec2 u){ vec2 w=u+(vec2(pf(u,5.,3),pf(u+.3,5.,3))-.5)*.02; vec2 q=w*vec2(5.,5.); float r=mod(floor(q.y),5.); q.x+=h21(vec2(r,3.))*.8; vec2 id=vec2(mod(floor(q.x),5.),r); vec2 f=fract(q),t=f-.5; float hh=h21(id+1.5);
      if(hh>.55){ f=fract(q*2.); t=f-.5; id=mod(floor(q*2.),10.); hh=h21(id+7.); f=min(f,1.-f)*.5; } else f=min(f,1.-f);
      float ed=min(f.x,f.y),h2=h21(id+4.3),n=pf(u,8.,6),g=pf(u+.27,16.,4); float chip=smoothstep(.50,.66,pf(u+.13,12.,4))*smoothstep(.15,.02,ed); float b=smoothstep(.002,.034,ed+(g-.5)*.085)*(1.-.7*chip); // trodden edges, no two alike
      float ck=1.-smoothstep(.965,.995,1.-abs(2.*pn(w*6.+3.,6.)-1.))*step(.55,h2)*smoothstep(.44,.58,pf(u+.61,10.,3))*.85, pit=smoothstep(.56,.72,pf(u+.41,48.,2)),gr=pf(u+.77,90.,3);
      return vec4(b*(.24+h2*.20+(t.x*(hh-.5)+t.y*(h2-.5))*.26)+n*.30+g*.09+gr*.10-pit*.09-(1.-ck)*.10,h2*.46+n*.42+g*.22+(gr-.4)*.28-pit*.18,.8-b*.18-n*.12+(1.-b)*.15,b*ck); }
    vec3 col(vec4 s,vec2 u){ vec3 c=mix(vec3(.07,.068,.075),vec3(.21,.198,.19),clamp(s.y-.15,0.,1.)); return c*(.35+.65*s.w); }`],
  metal: [.9, `
    vec4 S(vec2 u){ float d=pf(u,10.,4); float sc=0.; for(int i=0;i<4;i++){ float a=float(i); vec2 k=vec2(3.+a*2.,40.+a*20.); sc+=smoothstep(.83,.95,pa((i==1||i==3?u.yx:u)*k,k)); }
      vec3 v=vor(u,14.); float dent=smoothstep(.35,.0,v.x)*step(.7,v.z); float g=pf(u+.4,5.,6);
      return vec4(d*.5-sc*.10-dent*.25+pf(u,60.,2)*.12,.75+g*.5+sc*.12-dent*.1,.62+g*.75-.2-sc*.1,1.); }
    vec3 col(vec4 s,vec2 u){ return vec3(clamp(s.y,.0,1.3)); }`],
  bark: [2.2, `
    vec4 S(vec2 u){ vec2 q=vec2(u.x,u.y); float r=ridge(q*vec2(1.,1.)+vec2(pf(u,4.,3)*.12,0.),7.,4); float l=pa(vec2(u.x*24.+pf(u,4.,3)*5.,u.y*4.),vec2(24.,4.)); float n=pf(u,12.,5);
      return vec4(l*.6+r*.4+n*.3,n+l*.3,.95,1.); }
    vec3 col(vec4 s,vec2 u){ return mix(vec3(.03,.027,.026),vec3(.15,.13,.12),clamp(s.x-.3,0.,1.)); }`],
};

export function bakeTextures(renderer, size) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad); const cam = new THREE.Camera();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const bake = (frag, s, half) => {
    const rt = new THREE.WebGLRenderTarget(s, s, { type: half ? THREE.HalfFloatType : THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: aniso, depthBuffer: false });
    const mat = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'varying vec2 vUv;\n' + NOISE + frag, depthTest: false, depthWrite: false });
    quad.material = mat; renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null); mat.dispose(); return rt.texture;
  };
  const out = {};
  for (const [k, [str, src]] of Object.entries(SURF)) {
    const e = (1 / size).toFixed(6);
    out[k] = {
      map: bake(src + 'void main(){ vec4 s=S(vUv); gl_FragColor=vec4(col(s,vUv),1.); }', size, true),
      normalMap: bake(src + `void main(){ float h=S(vUv).x,hx=S(vUv+vec2(${e},0.)).x,hy=S(vUv+vec2(0.,${e})).x; vec3 n=normalize(vec3((h-hx)*${(str * size / 90).toFixed(3)},(h-hy)*${(str * size / 90).toFixed(3)},1.)); gl_FragColor=vec4(n*.5+.5,1.); }`, size, false),
      roughnessMap: bake(src + 'void main(){ vec4 s=S(vUv); gl_FragColor=vec4(1.,clamp(s.z,0.,1.),1.,1.); }', size, false),
    };
  }
  out.noise = bake('void main(){ gl_FragColor=vec4(pf(vUv,4.,7),ridge(vUv+pf(vUv,4.,3)*.1,4.,6),vor(vUv,8.).x,pf(vUv+.5,16.,5)); }', 512, false);
  quad.geometry.dispose();
  return out;
}
