import * as THREE from 'three';
import { SUN_DIR, shared } from './materials.js';

export class Sky {
  constructor() {
    this.u = { uTime: shared.uTime, uNoise: shared.uNoise, uSun: { value: SUN_DIR }, uCrimson: shared.uCrimson, uDark: { value: 0 }, uReveal: { value: 0 }, uBake: { value: 0 } };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, side: THREE.BackSide, depthWrite: false, depthTest: true,
      vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: /* glsl */`
      varying vec3 vD; uniform float uTime,uCrimson,uDark,uReveal,uBake; uniform sampler2D uNoise; uniform vec3 uSun;
      float N(vec2 p){ return texture2D(uNoise,p).r; }
      void main(){
        vec3 d=normalize(vD); vec3 sx=normalize(cross(vec3(0,1,0),uSun)),sy=cross(uSun,sx);
        float cs=dot(d,uSun); vec2 q=vec2(dot(d,sx),dot(d,sy)); float r=length(q); if(cs<0.) r=1.-cs; /* no step here, or the glow is cut off along a straight line across the sky */ float a=atan(q.y,q.x);
        const float R=.135; float x=r/R;
        vec3 warm=mix(vec3(1.,.60,.28),vec3(1.,.075,.05),uCrimson), hot=mix(vec3(1.,.90,.74),vec3(1.,.30,.22),uCrimson);
        float h=clamp(d.y,0.,1.);
        vec3 c=mix(vec3(.105,.082,.082),vec3(.013,.016,.028),pow(h,.45)); c=mix(c,c*vec3(1.7,.32,.32),uCrimson);
        // stars
        vec2 sp=d.xz/(abs(d.y)+.35)*22.; vec2 si=floor(sp),sf=fract(sp)-.5; float sh=fract(sin(dot(si,vec2(12.98,78.23)))*43758.5); float st=smoothstep(.09,.0,length(sf+(vec2(fract(sh*7.),fract(sh*13.))-.5)*.7))*step(.90,sh); 
        c+=st*vec3(.75,.8,1.)*.7*h*(.6+.4*sin(uTime*2.+sh*50.));
        // glow around the sun
        c+=warm*(.30*exp(-r*3.4)+.13*exp(-r*1.3)*(1.-h*.5));
        // clouds: two parallax decks swirling around the eclipse
        vec2 cp=d.xz/(max(d.y,0.)+.22); float tw=uTime*.0016;
        float w=N(cp*.055+tw)*.6; float n=N(cp*.10+vec2(tw*2.2,w*.35)); float n2=texture2D(uNoise,cp*.23+vec2(-tw*2.,w*.3)).r; float cl=smoothstep(.40,.74,n*.72+n2*.36);
        float lit=exp(-r*2.4); vec3 cc=mix(vec3(.022,.021,.028),warm*.95,lit*(.25+.75*smoothstep(.75,.35,n2)))+warm*.22*lit; cc=mix(cc,cc*vec3(1.5,.45,.45),uCrimson*.7);
        c=mix(c,cc,cl*.82*smoothstep(-.02,.12,d.y)*smoothstep(.9,1.9,x));
        // corona
        float ex=max(x-1.,0.); vec2 ang=vec2(cos(a),sin(a));
        float ray=N(ang*.21+vec2(uTime*.0035,0.))*.6+texture2D(uNoise,ang*.47-uTime*.005).r*.4; float fil=pow(ray,2.4)*3.2; 
        float str=pow(abs(cos(a*1.5+.6)),6.)*.6+pow(abs(cos(a*2.5+2.)),14.)*.5;
        float cor=exp(-ex*(3.6-1.9*str))*fil*1.5+exp(-ex*15.)*3.2;
        if(cs>0.&&x>.985) c+=(warm*cor+hot*exp(-ex*34.)*5.)*(1.+uCrimson*.5);
        // moon disc, thin prominences
        float disc=smoothstep(1.006,.985,x)*step(0.,cs); vec3 mc=vec3(.0035,.003,.004)+warm*.05*pow(clamp(x,0.,1.),14.); mc+=warm*.012*smoothstep(.45,.7,texture2D(uNoise,q*1.6+.3).g);
        c=mix(c,mc,disc*(1.-uBake)); c=mix(c,min(c,warm*.9),uBake*smoothstep(3.,1.,x)); // the reflection map is far too coarse for a black disc: it would smear into a stain on every puddle
        float pr=smoothstep(.55,.8,N(ang*.9+3.))*exp(-abs(x-1.)*46.)*(1.-uBake); if(cs>0.) c+=vec3(1.,.13,.05)*pr*5.;
        // victory: the moon slides off, a diamond of true sunlight
        if(uReveal>0.&&cs>0.){ vec2 m=q/R-vec2(-.62,.32)*uReveal*1.9; float open=smoothstep(.97,1.,length(m))*smoothstep(1.,.985,x); c=mix(c,vec3(1.,.93,.78)*7.,open); c+=vec3(1.,.8,.55)*(uReveal*.55*exp(-r*2.4)+uReveal*.12); }
        c*=1.-.55*uDark*(1.-exp(-r*3.));
        // horizon haze matched to fog
        gl_FragColor=vec4(c,1.);
      }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 32), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 100;
    this.mesh.matrixAutoUpdate = true;
  }
  env(renderer) { const p = new THREE.PMREMGenerator(renderer), s = new THREE.Scene(); s.add(this.mesh.clone()); this.u.uBake.value = 1; const e = p.fromScene(s, 0.02, 1, 1000).texture; this.u.uBake.value = 0; p.dispose(); return e; }
}
