// Post pipeline: RenderPass (HDR, depth texture) → Lighting pass (SSAO, SSR on wet
// floors, raymarched volumetric sun shafts + flashlight beam scattering) → Bloom →
// Grade (ACES, exposure, vignette, grain, subtle CA) → FXAA.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { U, GLSL_COMMON } from './materials.js';

// Contrast-adaptive sharpening (after AMD FidelityFX CAS): sharpens more where local contrast is
// low and backs off at strong edges, so an upscaled frame looks crisp without halos.
const casShader = {
  uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) }, uAmt: { value: 0.6 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uAmt; varying vec2 vUv;
    void main(){
      vec3 a = texture2D(tDiffuse, vUv + vec2(0.0, -uTexel.y)).rgb, b = texture2D(tDiffuse, vUv + vec2(-uTexel.x, 0.0)).rgb;
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec3 d = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb, e = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
      vec3 mn = min(min(min(a, b), min(d, e)), c), mx = max(max(max(a, b), max(d, e)), c);
      vec3 amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
      vec3 w = -amp * mix(0.125, 0.2, uAmt);
      gl_FragColor = vec4(clamp((c + (a + b + d + e) * w) / (1.0 + 4.0 * w), 0.0, 1.0), 1.0);
    }`,
};
class DepthShaderPass extends ShaderPass {
  render(renderer, writeBuffer, readBuffer, dt, mask) {
    this.uniforms.tDepth.value = this.lastDepth = readBuffer.depthTexture;
    super.render(renderer, writeBuffer, readBuffer, dt, mask);
  }
}

const lightingShader = (q) => ({
  defines: { AO_SAMPLES: q.aoSamples, VOL_STEPS: q.volSteps, SSR: q.ssr ? 1 : 0, SSR_STEPS: q.ssrSteps || 24 },
  uniforms: Object.assign({}, U, {
    tDiffuse: { value: null }, tDepth: { value: null },
    uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() },
    uView: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() }, uRes: { value: new THREE.Vector2() },
    uNear: { value: 0.05 }, uFar: { value: 400 },
    uFlashPos: { value: new THREE.Vector3() }, uFlashDir: { value: new THREE.Vector3() }, uFlashOn: { value: 0 },
    uFrame: { value: 0 }, uVolStrength: { value: 1 }, uFogCol: { value: new THREE.Color() }, uNight: { value: 0 },
  }),
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
  fragmentShader: /* glsl */`
    ${GLSL_COMMON}
    uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform sampler2D uPuddle;
    uniform mat4 uProj, uProjInv, uView, uCamWorld; uniform vec3 uCamPos; uniform vec2 uRes;
    uniform vec3 uFlashPos, uFlashDir; uniform float uFlashOn, uFrame, uVolStrength, uNight;
    uniform vec3 uFogCol;
    varying vec2 vUv;
    vec3 viewPos(vec2 uv){ float d = min(texture2D(tDepth, uv).r, 0.9995); vec4 c = vec4(uv*2.0-1.0, d*2.0-1.0, 1.0); vec4 v = uProjInv*c; return v.xyz/v.w; }
    vec2 project(vec3 v){ vec4 c = uProj*vec4(v,1.0); return (c.xy/c.w)*0.5+0.5; }
    float ign(vec2 p){ return fract(52.9829189*fract(dot(p+uFrame*vec2(5.588238,5.588238), vec2(0.06711056,0.00583715)))); }
    float hg(float c, float g){ float g2=g*g; return (1.0-g2)/(4.0*3.14159*pow(1.0+g2-2.0*g*c,1.5)); }
    void main(){
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float d = texture2D(tDepth, vUv).r;
      vec2 px = 1.0/uRes;
      float jit = ign(gl_FragCoord.xy);
      vec3 P = viewPos(vUv);
      bool sky = d >= 0.99999;
      vec3 W = (uCamWorld*vec4(P,1.0)).xyz;
      vec3 N = vec3(0.0,0.0,1.0);
      if(!sky){
        // normal reconstruction choosing the smaller depth discontinuity
        vec3 pr = viewPos(vUv+vec2(px.x,0.)), pl = viewPos(vUv-vec2(px.x,0.));
        vec3 pu = viewPos(vUv+vec2(0.,px.y)), pd = viewPos(vUv-vec2(0.,px.y));
        vec3 dx = abs(pr.z-P.z) < abs(P.z-pl.z) ? pr-P : P-pl;
        vec3 dy = abs(pu.z-P.z) < abs(P.z-pd.z) ? pu-P : P-pd;
        N = normalize(cross(dx, dy));
      }
      vec3 Nw = normalize(mat3(uCamWorld)*N);

      // ---------- GTAO (Jimenez et al. 2016, "Practical Real-Time Strategies for Accurate Indirect
      // Occlusion"): per slice, find the two horizon angles h1,h2 around the view vector and
      // integrate the cosine-weighted visible arc analytically:
      //   a(h) = 1/4 (-cos(2h - n) + cos n + 2 h sin n),  n = projected-normal angle.
      // Multi-bounce fit (same paper) brightens occlusion on light albedos instead of greying.
      // AO is a visibility term for ambient/indirect light, so it is faded where the pixel is
      // dominated by direct sun (shadow maps already occlude that).
      #if AO_SAMPLES > 0
      if(!sky){
        const int SLICES = 2;
        const int STEPS = AO_SAMPLES / 2 > 2 ? AO_SAMPLES / 2 : 2;
        float R = 0.6;
        vec2 radUV = vec2(uProj[0][0], uProj[1][1]) * R / -P.z * 0.5;
        vec3 V = normalize(-P);
        float vis = 0.0;
        for (int sl = 0; sl < SLICES; sl++) {
          float phi = (float(sl) + jit) * 3.14159265 / float(SLICES);
          vec2 dir = vec2(cos(phi), sin(phi));
          vec3 d3 = vec3(dir, 0.0);
          vec3 ortho = d3 - dot(d3, V) * V;
          vec3 axis = normalize(cross(d3, V));
          vec3 pN = N - axis * dot(N, axis);
          float pL = max(length(pN), 1e-4);
          float cosN = clamp(dot(pN, V) / pL, -1.0, 1.0);
          float n = sign(dot(ortho, pN)) * acos(cosN);
          float c0 = -1.0, c1 = -1.0;
          for (int j = 0; j < STEPS; j++) {
            float t = (float(j) + fract(jit * 1.618 + float(sl) * 0.5)) / float(STEPS);
            vec2 o = dir * radUV * (t * t * 0.95 + 0.05);
            vec3 s0 = viewPos(vUv + o) - P, s1 = viewPos(vUv - o) - P;
            float l0 = length(s0), l1 = length(s1);
            float w0 = clamp(2.0 - 2.0 * l0 / R, 0.0, 1.0), w1 = clamp(2.0 - 2.0 * l1 / R, 0.0, 1.0);
            c0 = max(c0, mix(-1.0, dot(s0 / max(l0, 1e-4), V), w0));
            c1 = max(c1, mix(-1.0, dot(s1 / max(l1, 1e-4), V), w1));
          }
          float h1 = n + min(acos(clamp(c0, -1.0, 1.0)) - n, 1.5707963);
          float h0 = n + max(-acos(clamp(c1, -1.0, 1.0)) - n, -1.5707963);
          float sn = sin(n);
          vis += pL * 0.25 * ((cosN + 2.0 * h0 * sn - cos(2.0 * h0 - n)) + (cosN + 2.0 * h1 * sn - cos(2.0 * h1 - n)));
        }
        vis = clamp(vis / float(SLICES), 0.0, 1.0);
        float lumC = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 alb = clamp(col / max(lumC, 1e-3) * 0.45, 0.0, 0.9);
        vec3 ga = 2.0404 * alb - 0.3324, gb = -4.7951 * alb + 0.6417, gc = 2.7552 * alb + 0.6903;
        vec3 aoMB = max(vec3(vis), ((vis * ga + gb) * vis + gc) * vis);
        float direct = smoothstep(0.6, 2.6, lumC);
        col *= mix(vec3(1.0), aoMB, 0.95 - 0.6 * direct);
      }
      #endif

      // ---------- SSR on wet floors / puddles
      #if SSR == 1
      bool indoorFloor = W.x > -22.0 && W.x < 22.0 && W.z > -16.0 && W.z < 10.0;
      if(!sky && Nw.y > 0.9 && W.y < 0.12 && W.y > -0.15 && indoorFloor){
        float wet = texture2D(uPuddle, W.xz/24.0).r;
        // dry worn tile: roughness ~0.45 -> a dim, blurred reflection; water film: mirror-like
        float gloss = mix(0.32, 1.0, smoothstep(0.02, 0.4, wet));
        {
          vec3 Vv = normalize(P);
          vec3 Nf = normalize(mat3(uView)*vec3(0.0,1.0,0.0));
          vec3 Rv = normalize(reflect(Vv, Nf));
          // GGX-like lobe: jitter the ray inside a cone that widens with roughness; TAA
          // accumulates the jittered taps into a glossy blur over a few frames
          float rough = 1.0 - gloss;
          vec3 tA = normalize(cross(Rv, abs(Rv.y) < 0.9 ? vec3(0.0,1.0,0.0) : vec3(1.0,0.0,0.0))), tB = cross(Rv, tA);
          float ra = jit * 6.2831853, rr = sqrt(fract(jit * 7.31 + uFrame * 0.618)) * rough * rough * 0.5;
          Rv = normalize(Rv + (tA * cos(ra) + tB * sin(ra)) * rr);
          float F = 0.03 + 0.97*pow(1.0-max(dot(-Vv,Nf),0.0),5.0);
          vec3 hitCol = vec3(0.0); float hit = 0.0;
          float stepLen = 0.18; vec3 ray = P + Nf*0.02;
          vec2 huv;
          for(int i=0;i<SSR_STEPS;i++){
            ray += Rv * stepLen * (1.0 + jit*0.5);
            stepLen *= 1.12;
            huv = project(ray);
            if(huv.x<0.0||huv.x>1.0||huv.y<0.0||huv.y>1.0) break;
            float sz = viewPos(huv).z;
            float diff = sz - ray.z;
            if(diff > 0.0 && diff < stepLen*2.5 + 0.2){
              // binary refine
              vec3 a = ray - Rv*stepLen, b = ray;
              for(int k=0;k<5;k++){ vec3 m=(a+b)*0.5; vec2 mu=project(m); if(viewPos(mu).z - m.z > 0.0) b=m; else a=m; }
              huv = project(b);
              vec2 e = smoothstep(0.0,0.12,huv)*smoothstep(1.0,0.88,huv);
              hit = e.x*e.y * (1.0 - float(i)/float(SSR_STEPS));
              hitCol = texture2D(tDiffuse, huv).rgb;
              break;
            }
          }
          // F0 = 0.04 (dielectric); dry tile reflects ~F, a water film adds up to the mirror term
          float k = F * (0.55 + 1.1 * gloss) * mix(0.6, 1.6, smoothstep(0.02, 0.4, wet));
          col = mix(col, hitCol, clamp(hit * k, 0.0, 0.85));
        }
      }
      #endif

      // ---------- volumetric scattering: sun shafts through apertures + flashlight beam
      #if VOL_STEPS > 0
      {
        vec3 ro = uCamPos;
        vec3 end = sky ? ro + normalize(W-ro)*60.0 : W;
        vec3 rd = end - ro; float len = min(length(rd), 45.0); rd = normalize(rd);
        float dt = len/float(VOL_STEPS);
        float sunPh = hg(dot(rd, uSunDir), 0.45)*1.6 + 0.3;
        vec3 acc = vec3(0.0);
        float flashAcc = 0.0;
        for(int i=0;i<VOL_STEPS;i++){
          float t = (float(i)+jit)*dt;
          vec3 p = ro + rd*t;
          float dens = 0.07 + 1.5*smoothstep(0.35, 0.85, fbm3(p.xz*0.7 + p.y*0.5 + vec2(uTime*0.05, -uTime*0.03)));
          float s = apertureLight(p);
          acc += s * dens * dt;
          if(uFlashOn > 0.5){
            vec3 lf = p - uFlashPos; float dl = length(lf);
            float cone = smoothstep(0.88, 0.97, dot(lf/max(dl,1e-3), uFlashDir));
            flashAcc += cone * dens * dt / (1.0 + dl*dl*0.12);
          }
        }
        vec3 sunV = acc * uSunCol * sunPh * 0.012 * uVolStrength;
        vec3 flashV = flashAcc * vec3(1.0,0.93,0.82) * 0.03 * uVolStrength;
        // faint ambient interior haze, cooler at night
        float haze = 1.0 - exp(-len*0.012);
        col = col*(1.0-haze*0.1) + uFogCol*haze*0.02 + sunV + flashV;
      }
      #endif
      if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }`,
});

const gradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uExposure: { value: 1.0 }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2() },
    uVignette: { value: 0.32 }, uGrain: { value: 0.022 }, uFade: { value: 1 }, uHurt: { value: 0 }, uPunch: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uExposure, uTime, uVignette, uGrain, uFade, uPunch; uniform vec2 uRes;
    varying vec2 vUv;
    // AgX: log2 encoding in a widened gamut, sigmoid in log space. Highlights desaturate toward
    // white like film instead of skewing hue (the Narkowicz ACES fit turns bright skin/fire
    // orange-yellow and clips saturated blues).
    vec3 agxCurve(vec3 x){ vec3 x2=x*x, x4=x2*x2;
      return 15.5*x4*x2 - 40.14*x4*x + 31.96*x4 - 6.868*x2*x + 0.4298*x2 + 0.1191*x - 0.00232; }
    vec3 agx(vec3 v){
      const mat3 m = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                          0.0784335999999992, 0.878468636469772, 0.0784336,
                          0.0792237451477643, 0.0791661274605434, 0.879142973793104);
      const float lo = -12.47393, hi = 4.026069;
      v = clamp(log2(max(m * v, 1e-10)), lo, hi);
      return agxCurve((v - lo) / (hi - lo)); }
    vec3 agxLook(vec3 v){ // ASC-CDL: slope / power / saturation
      v = pow(max(v, 0.0), vec3(1.22));
      float l = dot(v, vec3(0.2126, 0.7152, 0.0722));
      return l + 1.12 * (v - l); }
    vec3 agxEotf(vec3 v){
      const mat3 mi = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                           -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                           -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
      return pow(max(mi * v, 0.0), vec3(2.2)); }
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 c = vUv-0.5; float r2 = dot(c,c);
      // lens: chromatic aberration grows as r^2 (lateral colour of a simple lens); on a combo impact
      // uPunch adds a radial zoom blur (6 taps toward the centre, length ~ r) and a stronger split
      vec2 off = c * r2 * (0.006 + 0.05 * uPunch);
      vec3 col = vec3(0.0);
      float zb = 0.035 * uPunch;
      for (int i = 0; i < 6; i++) {
        float k = 1.0 - zb * float(i) / 5.0;
        vec2 u = 0.5 + c * k;
        col.r += texture2D(tDiffuse, u - off).r; col.g += texture2D(tDiffuse, u).g; col.b += texture2D(tDiffuse, u + off).b;
      }
      col /= 6.0;
      col *= uExposure;
      // gentle split tone: cool shadows, warm highlights, slight desaturation
      float l = dot(col, vec3(0.2126,0.7152,0.0722));
      col = mix(vec3(l), col, 0.9);
      col *= mix(vec3(0.94,1.0,1.04), vec3(1.04,1.0,0.95), smoothstep(0.0, 1.2, l));
      col = clamp(agxEotf(agxLook(agx(col))), 0.0, 1.0);
      col *= 1.0 - uVignette * smoothstep(0.1, 0.65, r2*1.6);
      col = pow(col, vec3(1.0/2.2));
      float g = h(vUv*uRes + fract(uTime*7.3)*91.7) - 0.5;
      col += g * uGrain * (1.0 - l*0.5);
      col *= uFade;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

// ---------- Temporal anti-aliasing (Karis 2014 "High Quality Temporal Supersampling";
// Salvi 2016 variance clipping; Jimenez 2016 Catmull-Rom history fetch).
// The projection is jittered by a Halton(2,3) sequence each frame, every pixel is reprojected
// into the previous frame through depth, and the history colour is clipped to the
// neighbourhood's YCoCg mean +- gamma*sigma so disocclusions and moving objects don't ghost.
// Besides edges, this resolves the per-frame-rotated noise of GTAO, PCSS, glossy SSR and the
// ray-marched volumetrics into smooth integrals.
const taaShader = {
  uniforms: {
    tDiffuse: { value: null }, tHist: { value: null }, tDepth: { value: null },
    uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() },
    uRes: { value: new THREE.Vector2() }, uReset: { value: 1 }, uFeedback: { value: 0.9 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse, tHist, tDepth; uniform mat4 uInvVP, uPrevVP; uniform vec2 uRes;
    uniform float uReset, uFeedback; varying vec2 vUv;
    vec3 toYC(vec3 c){ return vec3(0.25*c.r + 0.5*c.g + 0.25*c.b, 0.5*c.r - 0.5*c.b, -0.25*c.r + 0.5*c.g - 0.25*c.b); }
    vec3 fromYC(vec3 y){ return vec3(y.x + y.y - y.z, y.x + y.z, y.x - y.y - y.z); }
    // luminance-weighted (Karis) so a single HDR firefly can't dominate the blend
    vec3 tw(vec3 c){ return c / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
    vec3 itw(vec3 c){ return c / max(1.0 - dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-3); }
    vec3 histCR(vec2 uv){ // 5-tap Catmull-Rom (bilinear taps), keeps the history sharp
      vec2 p = uv * uRes, t1 = floor(p - 0.5) + 0.5, f = p - t1;
      vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
      vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
      vec2 w12 = w1 + w2, t0 = (t1 - 1.0) / uRes, t3 = (t1 + 2.0) / uRes, t12 = (t1 + w2 / w12) / uRes;
      vec3 r = texture2D(tHist, vec2(t12.x, t0.y)).rgb * w12.x * w0.y
             + texture2D(tHist, vec2(t0.x, t12.y)).rgb * w0.x * w12.y
             + texture2D(tHist, t12).rgb * w12.x * w12.y
             + texture2D(tHist, vec2(t3.x, t12.y)).rgb * w3.x * w12.y
             + texture2D(tHist, vec2(t12.x, t3.y)).rgb * w12.x * w3.y;
      float wt = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
      return max(r / wt, 0.0);
    }
    void main(){
      vec2 px = 1.0 / uRes;
      vec3 cur = tw(texture2D(tDiffuse, vUv).rgb);
      // 3x3 moments + nearest depth (dilated reprojection keeps thin edges attached)
      vec3 m1 = vec3(0.0), m2 = vec3(0.0); float dMin = 1.0; vec2 dUv = vUv;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y)) * px;
        vec3 c = toYC(tw(texture2D(tDiffuse, vUv + o).rgb));
        m1 += c; m2 += c * c;
        float d = texture2D(tDepth, vUv + o).r;
        if (d < dMin) { dMin = d; dUv = vUv + o; }
      }
      vec3 mu = m1 / 9.0, sig = sqrt(max(m2 / 9.0 - mu * mu, 0.0));
      vec4 wp = uInvVP * vec4(vUv * 2.0 - 1.0, dMin * 2.0 - 1.0, 1.0); wp /= wp.w;
      vec4 pc = uPrevVP * wp; vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
      vec2 vel = (puv - vUv) * uRes;
      bool off = any(lessThan(puv, vec2(0.0))) || any(greaterThan(puv, vec2(1.0)));
      vec3 h = toYC(tw(histCR(puv)));
      // clip (not clamp) toward the mean: Playdead / Salvi; tighter box while moving fast
      float g = mix(1.25, 0.75, clamp(length(vel) / 8.0, 0.0, 1.0));
      vec3 bmin = mu - g * sig, bmax = mu + g * sig;
      vec3 cY = toYC(cur), ctr = 0.5 * (bmin + bmax), ext = 0.5 * (bmax - bmin) + 1e-4;
      vec3 v = h - ctr, a = abs(v / ext); float ma = max(a.x, max(a.y, a.z));
      if (ma > 1.0) h = ctr + v / ma;
      float fb = uFeedback - 0.1 * clamp(length(vel) / 12.0, 0.0, 1.0);
      if (off || uReset > 0.5) fb = 0.0;
      vec3 outc = itw(fromYC(mix(cY, h, fb)));
      gl_FragColor = vec4(max(outc, 0.0), 1.0);
    }`,
};
const copyShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }',
};
class TAAPass extends ShaderPass {
  constructor(post) { super(taaShader); this.post = post; this.hist = []; this.cur = 0; this.copy = new ShaderPass(copyShader); }
  setSize(w, h) {
    for (const t of this.hist) t.dispose();
    const o = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.hist = [new THREE.WebGLRenderTarget(w, h, o), new THREE.WebGLRenderTarget(w, h, o)];
    this.uniforms.uRes.value.set(w, h); this.uniforms.uReset.value = 1;
  }
  render(renderer, writeBuffer, readBuffer, dt, mask) {
    if (!this.hist.length) return;
    const u = this.uniforms, prev = this.hist[this.cur], next = this.hist[1 - this.cur];
    u.tHist.value = prev.texture; u.tDepth.value = this.post.lighting.lastDepth;
    u.tDiffuse.value = readBuffer.texture;
    this.fsQuad.material = this.material;
    renderer.setRenderTarget(next); this.fsQuad.render(renderer);
    this.copy.uniforms.tDiffuse.value = next.texture;
    this.copy.fsQuad.material = this.copy.material;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.copy.fsQuad.render(renderer);
    this.cur = 1 - this.cur; u.uReset.value = 0;
  }
  dispose() { for (const t of this.hist) t.dispose(); super.dispose(); }
}
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export class Post {
  constructor(renderer, scene, camera, q, T) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    U.uPuddle.value = T.puddle;
    this.build(q);
  }
  build(q) {
    this.q = q;
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType, samples: q.msaa,
      depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType),
    });
    if (this.composer) this.composer.dispose();
    this.composer = new EffectComposer(r, rt);
    // a clone would share the GL depth texture (same Source) → feedback loop; give each its own
    this.composer.renderTarget2.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType);
    this.composer.setPixelRatio(r.getPixelRatio());
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.lighting = new DepthShaderPass(lightingShader(q));
    for (const k of Object.keys(U)) this.lighting.uniforms[k] = U[k];
    this.composer.addPass(this.lighting);
    if (q.taa) { this.taa = new TAAPass(this); this.composer.addPass(this.taa); } else this.taa = null;
    this.frameIdx = 0; this.prevVP = new THREE.Matrix4(); this.camKey = null;
    if (q.bloom) {
      // soft-knee threshold just under scene white: only emitters, speculars and the sun disc
      // scatter, with a wide knee so there is no visible cut-off ("glow outline")
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.16, 0.42, 0.85);
      this.bloom.highPassUniforms.smoothWidth.value = 0.9;
      this.composer.addPass(this.bloom);
    } else this.bloom = null;
    this.grade = new ShaderPass(gradeShader);
    this.composer.addPass(this.grade);
    this.fxaa = new ShaderPass(FXAAShader);
    if (!q.taa) this.composer.addPass(this.fxaa);
    // TAA softens by ~0.5 px; a light CAS restores texture micro-contrast
    if (q.taa && !q.sharpen) q = Object.assign({}, q, { sharpen: 0.35 });
    if (q.sharpen) { this.sharpen = new ShaderPass(casShader); this.sharpen.uniforms.uAmt.value = q.sharpen; this.composer.addPass(this.sharpen); } else this.sharpen = null;
    this.resize();
  }
  resize() {
    const r = this.renderer;
    const s = r.getSize(new THREE.Vector2());
    this.composer.setPixelRatio(r.getPixelRatio());
    this.composer.setSize(s.x, s.y);
    const d = r.getDrawingBufferSize(new THREE.Vector2());
    this.lighting.uniforms.uRes.value.copy(d);
    this.grade.uniforms.uRes.value.copy(d);
    this.fxaa.uniforms.resolution.value.set(1 / d.x, 1 / d.y);
    if (this.sharpen) this.sharpen.uniforms.uTexel.value.set(1 / d.x, 1 / d.y);
    if (this.taa) this.taa.setSize(d.x, d.y);
  }
  resetHistory() { if (this.taa) this.taa.uniforms.uReset.value = 1; }
  render(dt, state) {
    const u = this.lighting.uniforms, c = this.camera;
    // sub-pixel jitter (Halton 2,3 over 8 frames) applied to the projection for this frame only
    let jx = 0, jy = 0;
    if (this.taa) {
      const n = (this.frameIdx++ % 8) + 1, d = this.lighting.uniforms.uRes.value;
      jx = (halton(n, 2) - 0.5) * 2 / d.x; jy = (halton(n, 3) - 0.5) * 2 / d.y;
      c.updateMatrixWorld();
      if (this.camKey !== c) { this.camKey = c; this.resetHistory(); }
      c.projectionMatrix.elements[8] += jx; c.projectionMatrix.elements[9] += jy;
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
      const t = this.taa.uniforms;
      t.uInvVP.value.multiplyMatrices(c.matrixWorld, c.projectionMatrixInverse);
      t.uPrevVP.value.copy(this.prevVP);
      // a camera cut (teleport / codex) breaks reprojection: drop the history
      const cp = c.position; if (this.lastCamPos && this.lastCamPos.distanceTo(cp) > 3) this.resetHistory();
      (this.lastCamPos || (this.lastCamPos = new THREE.Vector3())).copy(cp);
    }
    u.uProj.value.copy(c.projectionMatrix);
    u.uProjInv.value.copy(c.projectionMatrixInverse);
    u.uView.value.copy(c.matrixWorldInverse);
    u.uCamWorld.value.copy(c.matrixWorld);
    u.uCamPos.value.copy(c.position);
    u.uFrame.value = (u.uFrame.value + 1) % 64;
    u.uFlashOn.value = state.flashOn ? 1 : 0;
    u.uFlashPos.value.copy(state.flashPos);
    u.uFlashDir.value.copy(state.flashDir);
    u.uFogCol.value.copy(state.fogCol);
    u.uVolStrength.value = state.volStrength;
    this.grade.uniforms.uTime.value = U.uTime.value;
    this.grade.uniforms.uExposure.value = state.exposure;
    this.grade.uniforms.uFade.value = state.fade;
    this.grade.uniforms.uPunch.value = state.punch || 0;
    this.composer.render(dt);
    if (this.taa) {
      c.projectionMatrix.elements[8] -= jx; c.projectionMatrix.elements[9] -= jy;
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
      this.prevVP.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    }
  }
}
