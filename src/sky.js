// Time of day: physically based sky (Preetham), sun/moon directional light with cached
// shadow map, HDR environment via PMREM, and indirect "bounce" lights that follow the
// sun patches cast through the building's apertures (cheap GI approximation).
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { U, APERTURES } from './materials.js';

const lerpC = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);

export class DayNight {
  constructor(renderer, scene, q) {
    this.renderer = renderer; this.scene = scene; this.q = q;
    this.time = 16.6; // hours
    this.speed = 1 / 45; // game hours per real second (1h = 45 s)
    this.paused = false;

    this.sky = new Sky();
    this.sky.scale.setScalar(4000);
    const su = this.sky.material.uniforms;
    su.turbidity.value = 6; su.rayleigh.value = 1.6; su.mieCoefficient.value = 0.006; su.mieDirectionalG.value = 0.86;
    scene.add(this.sky);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const S = this.sun.shadow;
    S.mapSize.set(q.sunShadow, q.sunShadow);
    S.camera.left = -34; S.camera.right = 34; S.camera.top = 30; S.camera.bottom = -30;
    S.camera.near = 1; S.camera.far = 160;
    S.bias = -0.0004; S.normalBias = 0.03; S.radius = 3;
    S.autoUpdate = false; S.needsUpdate = true;
    this.sun.target.position.set(0, 0, -3);
    scene.add(this.sun, this.sun.target);
    this.sun.layers.enableAll();

    this.hemi = new THREE.HemisphereLight(0x9fb4c8, 0x2b261f, 0.2);
    this.hemi.layers.enableAll();
    scene.add(this.hemi);

    // bounce lights: one per aperture, positioned on the sunlit patch
    this.bounces = APERTURES.map(() => {
      const l = new THREE.PointLight(0xffd8a8, 0, 16, 1.6);
      l.layers.enableAll(); scene.add(l); return l;
    });

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new Sky(); this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    this.envRT = null;
    this.lastEnvT = -99;
    this.lastShadowDir = new THREE.Vector3();
    this.sunDir = new THREE.Vector3();
    this.fog = new THREE.FogExp2(0x8a96a0, 0.0085);
    scene.fog = this.fog;
    this.update(0, true);
  }

  get dayFactor() { return THREE.MathUtils.smoothstep(this.sunDir.y, -0.08, 0.12); }

  update(dt, force = false) {
    if (!this.paused) this.time = (this.time + dt * this.speed) % 24;
    const t = this.time;
    // sun path: rises east (+x), passes south (+z), sets west (-x)
    const dayT = (t - 6) / 12; // 0..1 during day
    const az = dayT * Math.PI;
    const el = Math.sin(dayT * Math.PI) * THREE.MathUtils.degToRad(52) - (dayT < 0 || dayT > 1 ? 0.25 : 0);
    const sd = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el) * 0.9 + 0.25).normalize();
    this.sunDir.copy(sd);
    const day = this.dayFactor;
    const golden = THREE.MathUtils.smoothstep(sd.y, 0.45, 0.05) * day;

    // light direction: sun by day, moon (opposite-ish, high) by night
    const moonDir = new THREE.Vector3(-0.35, 0.75, 0.45).normalize();
    const L = day > 0.02 ? sd : moonDir;
    this.lightDir = L;
    this.sun.position.copy(this.sun.target.position).addScaledVector(L, 80);
    const sunCol = lerpC(0xfff4e8, 0xffa860, golden);
    const moonCol = new THREE.Color(0x8ea6d6);
    const sunI = 6.0 * day * (0.35 + 0.65 * THREE.MathUtils.smoothstep(sd.y, 0, 0.3));
    const moonI = 0.45 * (1 - day);
    this.sun.color.copy(day > 0.02 ? sunCol : moonCol);
    this.sun.intensity = day > 0.02 ? sunI : moonI;

    // shared shader uniforms (volumetrics, caustics, dust)
    U.uSunDir.value.copy(L);
    U.uSunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    U.uAmbient.value = 0.15 + day * 0.85;

    this.hemi.intensity = 0.05 + day * 0.12;
    this.hemi.color.copy(lerpC(0x203048, 0xa8bccc, day));
    this.hemi.groundColor.copy(lerpC(0x0a0b0d, 0x3a3226, day));

    // sky
    const su = this.sky.material.uniforms;
    su.sunPosition.value.copy(sd);
    su.rayleigh.value = THREE.MathUtils.lerp(0.4, 1.6, day);
    this.renderer.toneMappingExposure = 1;
    this.sky.visible = true;
    this.nightSky = 1 - day;

    // fog / aerial perspective
    this.fog.color.copy(lerpC(0x0a0e16, lerpC(0x9aa6b0, 0xc09070, golden * 0.7), day));
    this.fog.density = THREE.MathUtils.lerp(0.012, 0.0075, day);

    // bounce lights where the sun lands on the floor
    APERTURES.forEach((a, i) => {
      const b = this.bounces[i];
      const n = new THREE.Vector3().crossVectors(a.u, a.v).normalize();
      const facing = Math.abs(sd.dot(n));
      // project aperture centre along -sun onto the floor plane y=0 (pool hall) or room floor
      const dy = a.c.y - 0.2;
      const p = a.c.clone().addScaledVector(sd, -dy / Math.max(sd.y, 0.15));
      p.clamp(a.min.clone().addScalar(0.5), a.max.clone().subScalar(0.5));
      p.y = 1.2;
      // check light actually passes through the aperture's side
      const side = sd.dot(new THREE.Vector3().subVectors(a.c, new THREE.Vector3((a.min.x + a.max.x) / 2, (a.min.y + a.max.y) / 2, (a.min.z + a.max.z) / 2))) > 0 ? 1 : 0;
      const area = a.u.length() * a.v.length();
      b.position.copy(p);
      b.color.copy(sunCol).lerp(new THREE.Color(0xc8b8a0), 0.3);
      b.intensity = day * side * facing * Math.min(area, 30) * 0.16 * (sunI / 6.0);
    });

    // environment map refresh (throttled)
    const envNeeded = force || Math.abs(t - this.lastEnvT) > 0.25;
    if (envNeeded) {
      this.lastEnvT = t;
      const eu = this.envSky.material.uniforms;
      for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) eu[k].value = su[k].value;
      eu.sunPosition.value.copy(sd);
      const old = this.envRT;
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = THREE.MathUtils.lerp(0.04, 0.6, day);
      if (old) old.dispose();
    }
    // re-render sun shadows only when the light moved enough
    if (force || this.lastShadowDir.angleTo(L) > 0.004) {
      this.lastShadowDir.copy(L);
      this.sun.shadow.needsUpdate = true;
    }
  }
}
