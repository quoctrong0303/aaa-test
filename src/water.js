// Pool water: analytic waves + drip ripples, planar reflection (oblique-clipped mirror
// camera), refraction of the pool interior (separate layer render), Beer–Lambert depth
// absorption, Schlick Fresnel, sun glints gated by the building apertures and
// flashlight specular.
import * as THREE from 'three';
import { U, GLSL_COMMON } from './materials.js';
import { POOL, LAYER_POOL, poolFloorY } from './world.js';

const MAX_RIP = 10;

export class PoolWater {
  constructor(renderer, scene, camera, q) {
    this.renderer = renderer; this.scene = scene; this.camera = camera; this.q = q;
    this.level = POOL.level;
    U.uWaterLevel.value = this.level;
    const w = POOL.x1 - POOL.x0, d = POOL.z1 - POOL.z0;
    const geo = new THREE.PlaneGeometry(w, d, 96, 48);
    geo.rotateX(-Math.PI / 2);

    this.reflRT = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
    this.refrRT = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
    this.textureMatrix = new THREE.Matrix4();
    this.mirrorCam = new THREE.PerspectiveCamera();
    this.refrCam = new THREE.PerspectiveCamera();
    this.refrCam.layers.set(LAYER_POOL);
    this.ripples = Array.from({ length: MAX_RIP }, () => new THREE.Vector4(0, 0, -100, 0));
    this.ripIdx = 0;

    this.uniforms = Object.assign({}, U, {
      tRefl: { value: this.reflRT.texture },
      tRefr: { value: this.refrRT.texture },
      uTexMat: { value: this.textureMatrix },
      uRip: { value: this.ripples },
      uLevel: { value: this.level },
      uPool: { value: new THREE.Vector4(POOL.x0, POOL.z0, POOL.x1, POOL.z1) },
      uUseRefl: { value: q.reflection > 0 ? 1 : 0 },
      uSkyCol: { value: new THREE.Color(0.4, 0.5, 0.6) },
      uRes: { value: new THREE.Vector2(1, 1) },
      uFlashPos: { value: new THREE.Vector3() },
      uFlashDir: { value: new THREE.Vector3() },
      uFlashOn: { value: 0 },
      uFogCol: { value: new THREE.Color() },
    });

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`
        uniform float uTime; uniform vec4 uRip[${MAX_RIP}];
        varying vec3 vW; varying vec4 vRefl; varying vec4 vClip;
        uniform mat4 uTexMat;
        float waves(vec2 p){
          float h = sin(p.x*1.3 + uTime*0.9)*0.006 + sin(p.y*1.7 - uTime*0.7 + p.x*0.4)*0.005 + sin((p.x+p.y)*3.1 + uTime*1.6)*0.002;
          for(int i=0;i<${MAX_RIP};i++){
            float age = uTime - uRip[i].z; if(age<0.0||age>6.0) continue;
            float dd = distance(p, uRip[i].xy); float fr = age*0.55;
            h += sin((dd-fr)*28.0) * exp(-pow((dd-fr)*5.0,2.0)) * exp(-age*0.9) * uRip[i].w / (1.0+dd*3.0);
          }
          return h;
        }
        void main(){
          vec3 p = (modelMatrix*vec4(position,1.0)).xyz;
          p.y += waves(p.xz);
          vW = p;
          vRefl = uTexMat * vec4(p,1.0);
          vClip = projectionMatrix * viewMatrix * vec4(p,1.0);
          gl_Position = vClip;
        }`,
      fragmentShader: /* glsl */`
        ${GLSL_COMMON}
        uniform vec4 uRip[${MAX_RIP}];
        uniform sampler2D tRefl; uniform sampler2D tRefr;
        uniform vec4 uPool; uniform float uLevel; uniform float uUseRefl; uniform vec3 uSkyCol; uniform vec3 uFogCol;
        uniform vec3 uFlashPos; uniform vec3 uFlashDir; uniform float uFlashOn;
        varying vec3 vW; varying vec4 vRefl; varying vec4 vClip;
        float waves(vec2 p){
          float h = sin(p.x*1.3 + uTime*0.9)*0.006 + sin(p.y*1.7 - uTime*0.7 + p.x*0.4)*0.005 + sin((p.x+p.y)*3.1 + uTime*1.6)*0.002;
          for(int i=0;i<${MAX_RIP};i++){
            float age = uTime - uRip[i].z; if(age<0.0||age>6.0) continue;
            float dd = distance(p, uRip[i].xy); float fr = age*0.55;
            h += sin((dd-fr)*28.0) * exp(-pow((dd-fr)*5.0,2.0)) * exp(-age*0.9) * uRip[i].w / (1.0+dd*3.0);
          }
          return h;
        }
        vec2 dnoise(vec2 p){ // gradient of value noise via finite differences
          float e = 0.05; float c = vn(p);
          return vec2(vn(p+vec2(e,0.))-c, vn(p+vec2(0.,e))-c)/e;
        }
        float floorY(float x){ float t = clamp((x+2.0)/6.0,0.0,1.0); t=t*t*(3.0-2.0*t); return mix(-2.4,-1.25,t); }
        void main(){
          vec2 p = vW.xz;
          float e = 0.02;
          float h0 = waves(p);
          vec2 g = vec2(waves(p+vec2(e,0.))-h0, waves(p+vec2(0.,e))-h0)/e;
          g += dnoise(p*1.6 + uTime*vec2(0.08,0.05))*0.02 + dnoise(p*3.1 - uTime*vec2(0.06,0.11))*0.008;
          vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
          vec3 V = normalize(cameraPosition - vW);
          float NdV = max(dot(N,V), 0.0);
          float F = 0.02 + 0.98*pow(1.0-NdV, 5.0);
          vec2 suv = vClip.xy/vClip.w*0.5+0.5;

          // refraction through the water column
          vec3 Rf = refract(-V, N, 1.0/1.333);
          float depthBelow = uLevel - floorY(vW.x);
          float path = depthBelow / max(-Rf.y, 0.05);
          vec2 ruv = suv + N.xz*0.04*clamp(path*0.4,0.0,1.0);
          vec3 refr = texture2D(tRefr, ruv).rgb;
          vec3 absorb = exp(-vec3(2.3, 1.05, 1.2) * path);
          vec3 scatter = vec3(0.016, 0.034, 0.026) * (uAmbient*0.6 + length(uSunCol)*0.05);
          // flashlight in-scatter inside the water column
          if (uFlashOn > 0.5) {
            vec3 Lf = vW - uFlashPos; float df = length(Lf);
            float cone = smoothstep(0.82, 0.96, dot(Lf/df, uFlashDir));
            scatter += vec3(0.05, 0.16, 0.14) * cone * 6.0 / (1.0 + df*df*0.15);
          }
          vec3 under = refr*absorb + scatter*(1.0-absorb);

          // reflection
          vec3 refl;
          vec2 luv = vRefl.xy/vRefl.w + N.xz*0.02;
          if (uUseRefl > 0.5) refl = texture2D(tRefl, luv).rgb;
          else refl = mix(uFogCol*0.4, uSkyCol, clamp(reflect(-V,N).y*2.0,0.0,1.0)) * 0.35;

          vec3 col = mix(under, refl, F);

          // sun glint only where sunlight actually enters the hall
          vec3 R = reflect(-V, N);
          float lit = apertureLight(vW + vec3(0.0,0.01,0.0));
          col += uSunCol * pow(max(dot(R, uSunDir),0.0), 900.0) * 6.0 * lit;
          col += uSunCol * 0.06 * lit * (1.0-F) * vec3(0.4,0.8,0.75);

          // flashlight specular
          if (uFlashOn > 0.5) {
            vec3 Lf = uFlashPos - vW; float df = length(Lf); Lf/=df;
            float cone = smoothstep(0.82, 0.96, dot(-Lf, uFlashDir));
            vec3 H = normalize(Lf+V);
            col += vec3(1.0,0.95,0.85) * pow(max(dot(N,H),0.0), 600.0) * 40.0 * cone / (1.0+df*df*0.2);
          }
          // signature touches: a foam meniscus that clings to the tiled walls, and star-like
          // glitter where the sun catches tiny wavelets
          float dw = min(min(p.x - uPool.x, uPool.z - p.x), min(p.y - uPool.y, uPool.w - p.y));
          float fn = vn(p * 7.0 + vec2(uTime * 0.15, -uTime * 0.11)) * 0.6 + vn(p * 19.0 - uTime * 0.2) * 0.4;
          float foam = smoothstep(0.22, 0.02, dw + (fn - 0.5) * 0.16) * smoothstep(0.25, 0.6, fn + 0.2);
          vec3 foamCol = vec3(0.72, 0.78, 0.74) * (uAmbient * 0.5 + length(uSunCol) * 0.12 + lit * 0.5);
          col = mix(col, foamCol, foam * 0.6);
          col *= 1.0 - smoothstep(0.05, 0.0, dw) * 0.35;  // wet dark line at the waterline
          float gl = step(0.93, vn(p * 46.0 + N.xz * 9.0 + uTime * vec2(0.9, 0.6)));
          col += uSunCol * gl * pow(max(dot(R, uSunDir), 0.0), 40.0) * 2.5 * lit;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set((POOL.x0 + POOL.x1) / 2, this.level, (POOL.z0 + POOL.z1) / 2);
    this.mesh.layers.set(0);
    scene.add(this.mesh);
    this.setQuality(q);
  }

  setQuality(q) {
    this.q = q;
    this.uniforms.uUseRefl.value = q.reflection > 0 ? 1 : 0;
  }
  resize(w, h) {
    const s = Math.max(this.q.reflection, 0.25);
    this.reflRT.setSize(Math.max(2, Math.floor(w * s)), Math.max(2, Math.floor(h * s)));
    this.refrRT.setSize(Math.max(2, Math.floor(w * 0.5)), Math.max(2, Math.floor(h * 0.5)));
  }
  addRipple(x, z, strength = 0.012) {
    const t = U.uTime.value;
    this.ripples[this.ripIdx].set(x, z, t, strength);
    this.ripIdx = (this.ripIdx + 1) % MAX_RIP;
  }

  // Render reflection + refraction targets before the main pass
  render(hideList) {
    const { renderer, scene, camera } = this;
    const cam = camera;
    // skip when the pool is far away or behind the camera
    const center = this.mesh.position;
    const toPool = center.clone().sub(cam.position);
    const dist = toPool.length();
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    // a real frustum test on the pool's bounds: the two extra scene renders only run when
    // some of the water is actually on screen
    if (!this._fr) { this._fr = new THREE.Frustum(); this._pm = new THREE.Matrix4(); this._bb = new THREE.Box3(); }
    this.mesh.geometry.boundingBox || this.mesh.geometry.computeBoundingBox();
    this.mesh.updateMatrixWorld();
    this._bb.copy(this.mesh.geometry.boundingBox).applyMatrix4(this.mesh.matrixWorld).expandByScalar(0.3);
    this._fr.setFromProjectionMatrix(this._pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const visible = dist < 45 && this._fr.intersectsBox(this._bb) && toPool.dot(fwd) > -6;
    this.mesh.visible = visible;
    if (!visible) return;

    const prevAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const prevTarget = renderer.getRenderTarget();
    this.mesh.visible = false;
    for (const o of hideList) o.userData._v = o.visible, o.visible = false;

    // ----- refraction (pool interior layer)
    this.refrCam.copy(cam); this.refrCam.layers.set(LAYER_POOL);
    renderer.setRenderTarget(this.refrRT);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, this.refrCam);

    // ----- reflection via mirrored camera with oblique near plane
    if (this.q.reflection > 0 && cam.position.y > this.level) {
      const normal = new THREE.Vector3(0, 1, 0);
      const mirrorPos = new THREE.Vector3(0, this.level, 0);
      const camPos = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
      const rot = new THREE.Matrix4().extractRotation(cam.matrixWorld);
      const view = mirrorPos.clone().sub(camPos).reflect(normal).negate().add(mirrorPos);
      const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(camPos);
      const target = mirrorPos.clone().sub(look).reflect(normal).negate().add(mirrorPos);
      const mc = this.mirrorCam;
      mc.position.copy(view);
      mc.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
      mc.lookAt(target);
      mc.far = cam.far; mc.near = cam.near;
      mc.updateMatrixWorld(); mc.projectionMatrix.copy(cam.projectionMatrix);
      mc.layers.set(0);
      this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      this.textureMatrix.multiply(mc.projectionMatrix).multiply(mc.matrixWorldInverse);
      // oblique clip plane
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, mirrorPos);
      plane.applyMatrix4(mc.matrixWorldInverse);
      const cp = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const pm = mc.projectionMatrix;
      const qv = new THREE.Vector4(
        (Math.sign(cp.x) + pm.elements[8]) / pm.elements[0],
        (Math.sign(cp.y) + pm.elements[9]) / pm.elements[5], -1.0,
        (1.0 + pm.elements[10]) / pm.elements[14]);
      cp.multiplyScalar(2.0 / cp.dot(qv));
      pm.elements[2] = cp.x; pm.elements[6] = cp.y; pm.elements[10] = cp.z + 1.0 - 0.003; pm.elements[14] = cp.w;
      renderer.setRenderTarget(this.reflRT);
      renderer.clear();
      renderer.render(scene, mc);
    }
    for (const o of hideList) o.visible = o.userData._v;
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevAuto;
    this.mesh.visible = true;
  }
}
