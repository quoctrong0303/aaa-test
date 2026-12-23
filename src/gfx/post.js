import * as THREE from 'three';
import { SUN_DIR, shared } from './materials.js';

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const mk = (fs, u, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 vUv;\n' + fs, uniforms: u, defines, depthTest: false, depthWrite: false });
const U = (value) => ({ value });

export class Post {
  constructor(renderer) {
    this.r = renderer; this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.Camera();
    this.waves = Array.from({ length: 4 }, () => ({ pos: new THREE.Vector3(), t: 9, life: 1, amp: 0, speed: 1 }));
    this.heats = Array.from({ length: 4 }, () => ({ pos: new THREE.Vector3(), t: 9, life: 1, r: 1, h: 1 })); // hot air that shakes what stands behind it
    this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.inv = new THREE.Matrix4(); this.first = true;
    this.fx = { dof: 0, focus: 8, radial: 0, chroma: 0, vignette: 0.32, sat: 1, tint: new THREE.Color(1, 1, 1), exposure: 1.2, flash: 0, flashC: new THREE.Color(1, 1, 1), fade: 0, hurt: 0, motion: 1, bars: 0, desat: 0, imp: 0, neg: 0, lines: 0 }; this.clock = 0;
    this.opt = { ao: true, rays: true, motion: true, samples: 4 };
    this.down = mk(`uniform sampler2D t; uniform vec2 px; uniform float first; vec3 ok(vec3 c){ return any(isnan(c))||any(isinf(c))?vec3(0.):max(c,0.); } void main(){ vec3 a=texture2D(t,vUv+px*vec2(-1.,-1.)).rgb,b=texture2D(t,vUv+px*vec2(1.,-1.)).rgb,c=texture2D(t,vUv+px*vec2(-1.,1.)).rgb,d=texture2D(t,vUv+px).rgb,e=texture2D(t,vUv).rgb;
      if(first>.5){ a=ok(a); b=ok(b); c=ok(c); d=ok(d); e=ok(e); a/=1.+max(a.r,max(a.g,a.b)); b/=1.+max(b.r,max(b.g,b.b)); c/=1.+max(c.r,max(c.g,c.b)); d/=1.+max(d.r,max(d.g,d.b)); e/=1.+max(e.r,max(e.g,e.b)); vec3 s=(a+b+c+d)*.2+e*.2; s/=max(1.-max(s.r,max(s.g,s.b)),.02); gl_FragColor=vec4(min(s,vec3(30.)),1.); }
      else gl_FragColor=vec4((a+b+c+d)*.1875+e*.25,1.); }`, { t: U(null), px: U(new THREE.Vector2()), first: U(0) });
    this.bright = mk('uniform sampler2D t; void main(){ vec3 c=texture2D(t,vUv).rgb; float l=max(c.r,max(c.g,c.b)); float k=max(l-1.05,0.); k=k*k/(k+.5); gl_FragColor=vec4(c*k/max(l,.001),1.); }', { t: U(null) });
    this.up = mk('uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 s=texture2D(t,vUv).rgb*4.; s+=(texture2D(t,vUv+vec2(px.x,0.)).rgb+texture2D(t,vUv-vec2(px.x,0.)).rgb+texture2D(t,vUv+vec2(0.,px.y)).rgb+texture2D(t,vUv-vec2(0.,px.y)).rgb)*2.; s+=texture2D(t,vUv+px).rgb+texture2D(t,vUv-px).rgb+texture2D(t,vUv+vec2(px.x,-px.y)).rgb+texture2D(t,vUv+vec2(-px.x,px.y)).rgb; gl_FragColor=vec4(s/16.*k,1.); }', { t: U(null), px: U(new THREE.Vector2()), k: U(1) });
    this.up.blending = THREE.AdditiveBlending; this.up.transparent = true;
    this.rayMat = mk(`uniform sampler2D t,d; uniform vec2 sun; uniform float vis; float ig(vec2 p){ vec2 q=mod(floor(p),4.); return (mod((q.x*4.+q.y)*7.,16.)+.5)/16.; } // sixteen even steps in a 4x4 tile
      
      void main(){ vec2 dt=(sun-vUv)/22.; vec2 u=vUv+dt*ig(gl_FragCoord.xy); float w=1.; vec3 a=vec3(0.); for(int i=0;i<22;i++){ if(u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.){ float z=texture2D(d,u).r; vec3 c=min(texture2D(t,u).rgb,vec3(3.)); a+=c*step(.99999,z)*w*smoothstep(.12,.8,max(c.r,c.g)); } w*=.94; u+=dt; } gl_FragColor=vec4(a/22.*vis,1.); }`, { t: U(null), d: U(null), sun: U(new THREE.Vector2()), vis: U(0) });
    this.raySoft = mk('uniform sampler2D t; uniform vec2 px; void main(){ gl_FragColor=(texture2D(t,vUv+px*vec2(-.5,-.5))+texture2D(t,vUv+px*vec2(1.5,-.5))+texture2D(t,vUv+px*vec2(-.5,1.5))+texture2D(t,vUv+px*1.5))*.25; }', { t: U(null), px: U(new THREE.Vector2()) }); // averages exactly one tile, so its pattern cancels out
    this.aoMat = mk(`uniform sampler2D d; uniform mat4 ip; uniform vec2 px; uniform float ph; float ig(vec2 p){ return fract(52.9829*fract(dot(p,vec2(.06711,.00584)))); }
      vec3 P(vec2 u){ vec4 q=ip*vec4(vec3(u,texture2D(d,u).r)*2.-1.,1.); return q.xyz/q.w; }
      void main(){ float z=texture2D(d,vUv).r; if(z>.9999){ gl_FragColor=vec4(1.); return; } vec3 p=P(vUv);
        vec3 r=P(vUv+vec2(px.x,0.))-p,l=p-P(vUv-vec2(px.x,0.)),u=P(vUv+vec2(0.,px.y))-p,b=p-P(vUv-vec2(0.,px.y)); vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(b.z)?u:b));
        float R=clamp(-p.z*.05,.45,2.2); float sr=min(ph*R/-p.z,.16); float o=0.; float a0=ig(gl_FragCoord.xy)*6.283; for(int i=0;i<10;i++){ float f=(float(i)+.5)/10.; float a=a0+float(i)*2.399; vec2 of=vec2(cos(a),sin(a))*sqrt(f)*sr*vec2(px.x/px.y,1.); vec3 v=P(vUv+of)-p; float vv=dot(v,v); o+=max(dot(v,n)-.02*-p.z*.06-.02,0.)/(vv+.05)*smoothstep(R*R*2.,0.,vv); }
        float ao=clamp(1.-o*R*.22,0.,1.); gl_FragColor=vec4(mix(ao,1.,smoothstep(60.,130.,-p.z)),clamp(-p.z/200.,0.,1.),0.,1.); }`, { d: U(null), ip: U(new THREE.Matrix4()), px: U(new THREE.Vector2()), ph: U(1) });
    this.blurMat = mk('uniform sampler2D t; uniform vec2 px; void main(){ vec2 c=texture2D(t,vUv).rg; float s=c.r,w=1.; for(int x=-1;x<=2;x++)for(int y=-1;y<=2;y++){ vec2 q=texture2D(t,vUv+(vec2(x,y)-.5)*px).rg; float k=step(abs(q.g-c.g),.004+c.g*.06); s+=q.r*k; w+=k; } gl_FragColor=vec4(s/w,c.g,0.,1.); }', { t: U(null), px: U(new THREE.Vector2()) });
    this.fin = mk(/* glsl */`
      uniform sampler2D t,d,bloom,rays,ao,b1,b2; uniform vec2 res; uniform float time,dof,focus,radial,chroma,vig,sat,expo,flash,fade,hurt,motion,near,far,bars,aoK,desat,imp,neg,lines,clock; uniform vec3 tint,flashC; uniform mat4 inv,prev; uniform vec4 wv[4]; uniform vec2 wv2[4]; uniform vec4 ht[4]; uniform vec2 ht2[4];
      float lz(float z){ return near*far/(far-z*(far-near)); }
      float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      vec3 agx(vec3 c){ // AgX (Troy Sobotka), polynomial approximation, with a punchy look
        const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
        const mat3 B=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
        c=A*max(c,vec3(1e-6)); c=clamp((log2(c)+12.47393)/(4.026069+12.47393),0.,1.); vec3 x=c,x2=x*x,x4=x2*x2; c=15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232;
        c=pow(max(c,0.),vec3(1.3)); float l=dot(c,vec3(.2126,.7152,.0722)); c=l+(c-l)*1.35; return pow(max(B*c,0.),vec3(2.2)); }
      void main(){
        vec2 uv=vUv; vec2 asp=vec2(res.x/res.y,1.); float cx=0.;
        for(int i=0;i<4;i++){ if(wv[i].w<=0.) continue; vec2 q=(uv-wv[i].xy)*asp; float r=length(q); float e=(r-wv[i].z)/max(wv2[i].x,.001); float k=exp(-e*e)*wv[i].w; k*=smoothstep(0.,.06,r); uv-=normalize(q+1e-5)/asp*k; cx+=k*.5; }
        float z0=lz(texture2D(d,uv).r); vec2 hz=vec2(0.); for(int i=0;i<4;i++){ if(ht2[i].x<=0.) continue; vec2 q=(vUv-ht[i].xy)*asp; float y=q.y/ht[i].w, x=q.x/(ht[i].z*(.8+.7*clamp(y,0.,1.4))); float m=exp(-x*x*1.6)*smoothstep(-.02,.12,y)*smoothstep(1.5,.6,y)*step(ht2[i].y,z0); if(m<.01) continue; vec2 s=q/ht[i].z; float f=clock*6.283; hz+=vec2(sin(s.y*7.-f*2.+sin(s.x*5.+f)*1.3),.5*sin(s.x*8.+s.y*4.-f*3.))*m*ht2[i].x; } uv+=hz/asp;
        float z=texture2D(d,uv).r, L=lz(z); vec3 c=texture2D(t,uv).rgb;
        if(motion>0.){ vec4 w=inv*vec4(vec3(uv,z)*2.-1.,1.); w/=w.w; vec4 p=prev*w; vec2 v=(uv-(p.xy/p.w*.5+.5))*motion*smoothstep(7.,16.,L); float m=length(v); v*=min(1.,.028/max(m,1e-5)); if(m>.0012){ float j=hash(gl_FragCoord.xy+time)-.5; vec3 s=c; float ws=1.; for(int i=1;i<=5;i++){ vec2 u2=uv-v*((float(i)+j)/5.-.5); float k=step(L*.55,lz(texture2D(d,u2).r)); s+=texture2D(t,u2).rgb*k; ws+=k; } c=s/ws; } }
        vec2 dir=(uv-.5);
        if(radial>.001){ float j=hash(gl_FragCoord.xy+time); vec3 s=c; for(int i=1;i<=7;i++) s+=texture2D(t,uv-dir*radial*(float(i)+j)/7.*smoothstep(.08,.6,length(dir))).rgb; c=s/8.; }
        float ch=(chroma+cx*.6)*dot(dir,dir)*1.6+cx*.12; if(ch>.0004){ vec3 o=texture2D(t,uv).rgb; c.r=max(0.,c.r+(texture2D(t,uv+dir*ch).r-o.r)*.9); c.b=max(0.,c.b+(texture2D(t,uv-dir*ch).b-o.b)*.9); } // added as a difference, so the motion blur survives in every channel
        if(aoK>0.) c*=mix(1.,texture2D(ao,uv).r,aoK);
        if(dof>.001){ float co=smoothstep(.12,1.,abs(L-focus)/max(focus,1.)*(L<focus?1.6:.55))*dof; vec3 x1=texture2D(b1,uv).rgb,x2=texture2D(b2,uv).rgb; c=mix(c,mix(x1,x2,smoothstep(.45,1.,co)),smoothstep(0.,.45,co)); }
        c+=texture2D(bloom,uv).rgb*.62; c+=texture2D(rays,uv).rgb;
        c*=tint*expo; float lum=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(lum),c,sat*(1.-desat)),0.);
        c=mix(c,flashC*4.,flash);
        c=agx(c);
        c=mix(c,c*vec3(.90,.985,1.12),(1.-smoothstep(0.,.32,dot(c,vec3(.33))))*.6); // cool the shadows
        c=mix(c,c*vec3(1.06,1.0,.93),smoothstep(.3,.9,dot(c,vec3(.33)))*.6);
        float v=length((vUv-.5)*vec2(1.05,1.)); c*=1.-smoothstep(.32,.86,v)*(vig+.25);
        c=mix(c,vec3(.32,.0,.008)*(.3+lum),hurt*smoothstep(.25,.75,v));
        if(lines>.01){ vec2 q=(vUv-.5)*asp; float b=floor((atan(q.y,q.x)/6.2832+.5)*110.), h=hash(vec2(b,floor(clock*24.))); float f=fract((atan(q.y,q.x)/6.2832+.5)*110.)-.5; c+=vec3(1.,.72,.45)*step(.86,h)*smoothstep(.30+.25*hash(vec2(b,3.)),.95,length(q))*smoothstep(.5,.1,abs(f))*lines*.5; } // redrawn 24 times a second, like ink on film
        if(imp>.5){ float two=smoothstep(.10,.16,dot(c,vec3(.2126,.7152,.0722))); c=mix(vec3(.010,.003,.005),neg>.5?vec3(.30,.010,.014):vec3(1.,.86,.72),neg>.5?1.-two:two); } // impact frame: two tones, the first one inverted onto blood red, because a white one would flash the whole screen
        c=mix(12.92*c,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));
        c+=(hash(gl_FragCoord.xy*.7+fract(time)*61.)-.5)*.026;
        c*=1.-fade; if(abs(vUv.y-.5)>.5-bars*.115) c=vec3(0.);
        gl_FragColor=vec4(c,1.);
      }`, Object.fromEntries(['t', 'd', 'bloom', 'rays', 'ao', 'b1', 'b2'].map((k) => [k, U(null)]).concat(['time', 'dof', 'focus', 'radial', 'chroma', 'vig', 'sat', 'expo', 'flash', 'fade', 'hurt', 'motion', 'near', 'far', 'bars', 'aoK', 'desat', 'imp', 'neg', 'lines', 'clock'].map((k) => [k, U(0)]), [['res', U(new THREE.Vector2())], ['tint', U(new THREE.Color())], ['flashC', U(new THREE.Color())], ['inv', U(this.inv)], ['prev', U(this.prevVP)], ['wv', U([0, 1, 2, 3].map(() => new THREE.Vector4()))], ['wv2', U([0, 1, 2, 3].map(() => new THREE.Vector2()))], ['ht', U([0, 1, 2, 3].map(() => new THREE.Vector4()))], ['ht2', U([0, 1, 2, 3].map(() => new THREE.Vector2()))]])));
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.black.needsUpdate = true;
    this.targets = [];
  }
  resize(w, h) {
    this.targets.forEach((t) => { t.depthTexture?.dispose(); t.dispose(); }); this.targets = [];
    const rt = (W, H, o = {}) => { const t = new THREE.WebGLRenderTarget(Math.max(1, W | 0), Math.max(1, H | 0), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o }); this.targets.push(t); return t; };
    this.w = w; this.h = h;
    this.main = rt(w, h, { depthBuffer: true, samples: this.opt.samples, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) });
    this.mips = []; let mw = w / 2, mh = h / 2; for (let i = 0; i < 6; i++) { this.mips.push(rt(mw, mh)); mw /= 2; mh /= 2; }
    this.bl = this.mips.map((m) => rt(m.width, m.height)); // separate chain keeps the un-thresholded mips usable for DOF
    this.ray = rt(w / 4, h / 4); this.ray2 = rt(w / 4, h / 4); this.ao1 = rt(w / 2, h / 2); this.ao2 = rt(w / 2, h / 2); this.first = true;
  }
  pass(mat, target, clear = true) { this.quad.material = mat; this.r.setRenderTarget(target); const ac = this.r.autoClear; this.r.autoClear = clear; this.r.render(this.qs, this.qc); this.r.autoClear = ac; }
  wave(pos, amp = 0.03, life = 0.7, speed = 1) { const w = this.waves.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b)); w.pos.copy(pos); w.amp = amp; w.life = life; w.speed = speed; w.t = 0; }
  heat(pos, r, h, life) { if (this.opt.lite) return; const w = this.heats.find((o) => o.t < o.life && o.pos.distanceToSquared(pos) < 2.2) || this.heats.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b)); if (w.t < w.life && w.h > h) { w.life = Math.max(w.life, w.t + life); return; } w.pos.copy(pos); w.r = r; w.h = h; w.life = life; w.t = 0; }
  render(scene, cam, dt) {
    const r = this.r, f = this.fx;
    r.setRenderTarget(this.main); r.clear(); r.render(scene, cam);
    this.calls = r.info.render.calls; this.tris = r.info.render.triangles;
    // blur chain
    let src = this.main.texture, sw = this.w, sh = this.h; const D = this.down.uniforms;
    const N = this.opt.lite ? 4 : 6; for (let i = 0; i < N; i++) { D.t.value = src; D.px.value.set(1 / sw, 1 / sh); D.first.value = i === 0 ? 1 : 0; this.pass(this.down, this.mips[i]); src = this.mips[i].texture; sw = this.mips[i].width; sh = this.mips[i].height; if (i === 2 && f.dof < 0.001) break; }
    this.bright.uniforms.t.value = this.mips[0].texture; this.pass(this.bright, this.bl[0]);
    D.first.value = 0; for (let i = 1; i < N; i++) { D.t.value = this.bl[i - 1].texture; D.px.value.set(1 / this.bl[i - 1].width, 1 / this.bl[i - 1].height); this.pass(this.down, this.bl[i]); }
    for (let i = N - 1; i > 0; i--) { this.up.uniforms.t.value = this.bl[i].texture; this.up.uniforms.px.value.set(1 / this.bl[i].width, 1 / this.bl[i].height); this.up.uniforms.k.value = 0.72; this.pass(this.up, this.bl[i - 1], false); }
    const u = this.fin.uniforms, v = new THREE.Vector3();
    // sun shafts
    v.copy(SUN_DIR).multiplyScalar(400).add(cam.position).project(cam); const facing = cam.getWorldDirection(new THREE.Vector3()).dot(SUN_DIR);
    const vis = this.opt.rays && facing > 0.1 ? Math.min(1, (facing - 0.1) * 2.2) : 0;
    if (vis > 0) { const R = this.rayMat.uniforms; R.t.value = this.mips[0].texture; R.d.value = this.main.depthTexture; R.sun.value.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5); R.vis.value = vis * 0.85; this.pass(this.rayMat, this.ray); const B = this.raySoft.uniforms; B.t.value = this.ray.texture; B.px.value.set(1 / this.ray.width, 1 / this.ray.height); this.pass(this.raySoft, this.ray2); }
    if (this.opt.ao) { const A = this.aoMat.uniforms; A.d.value = this.main.depthTexture; A.ip.value.copy(cam.projectionMatrixInverse); A.px.value.set(1 / this.w, 1 / this.h); A.ph.value = 0.5 / Math.tan((cam.fov * Math.PI) / 360); this.pass(this.aoMat, this.ao1); this.blurMat.uniforms.t.value = this.ao1.texture; this.blurMat.uniforms.px.value.set(2 / this.w, 2 / this.h); this.pass(this.blurMat, this.ao2); }
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.inv.copy(this.vp).invert(); if (this.first) { this.prevVP.copy(this.vp); this.first = false; }
    u.t.value = this.main.texture; u.d.value = this.main.depthTexture; u.bloom.value = this.bl[0].texture; u.rays.value = vis > 0 ? this.ray2.texture : this.black; u.ao.value = this.ao2.texture; u.aoK.value = this.opt.ao ? 0.9 : 0; u.b1.value = this.mips[1].texture; u.b2.value = this.mips[3].texture;
    u.res.value.set(this.w, this.h); this.clock = (this.clock + dt) % 100; u.clock.value = this.clock; u.time.value = (shared.uTime.value % 100) + 0.01; u.near.value = cam.near; u.far.value = cam.far;
    for (const k of ['dof', 'focus', 'radial', 'chroma', 'sat', 'flash', 'fade', 'hurt', 'bars', 'desat', 'imp', 'neg', 'lines']) u[k].value = f[k]; if (this.calm) u.flash.value *= 0.25; u.vig.value = f.vignette; u.expo.value = f.exposure; u.tint.value.copy(f.tint); u.flashC.value.copy(f.flashC); u.motion.value = this.opt.motion ? f.motion * Math.min(1, 0.012 / Math.max(dt, 0.004)) : 0;
    this.waves.forEach((w, i) => { w.t += dt; const k = w.t / w.life, W = u.wv.value[i]; if (k >= 1) { W.w = 0; return; } v.copy(w.pos).project(cam); if (v.z > 1) { W.w = 0; return; } const dist = cam.position.distanceTo(w.pos); W.set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, (1 - (1 - k) ** 2) * 9 * w.speed / Math.max(dist, 3) , Math.min(w.amp, (0.06 + 0.1 * k) * 0.5) * (1 - k) ** 1.5); u.wv2.value[i].set(0.06 + 0.1 * k, 0); });
    this.heats.forEach((w, i) => { w.t += dt; const k = w.t / w.life, H = u.ht2.value[i]; H.x = 0; if (k >= 1) return; v.copy(w.pos).project(cam); if (v.z > 1) return; const D = Math.max(cam.position.distanceTo(w.pos), 2), s = 0.5 / Math.tan((cam.fov * Math.PI) / 360) / D; u.ht.value[i].set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, w.r * s, w.h * s); H.set(Math.min(0.0045, 0.03 / D) * Math.min(1, k * 8) * (1 - k), D * 0.96); });
    this.pass(this.fin, null); this.prevVP.copy(this.vp);
  }
}
