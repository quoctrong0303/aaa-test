// Percentage-Closer Soft Shadows for the sun (Fernando 2005), adapted to an orthographic
// (directional) shadow map. Shadow-map depth is linear for an ortho camera, so the
// receiver–blocker distance in metres is (zR - zB) * (far - near) and the penumbra width is
//   w = d * tan(theta)          theta = effective angular diameter of the sun
// The real disc is 0.53 deg; forward-scattered skylight around it widens the visible
// penumbra, so an effective 1.4 deg is used (contact-sharp at the base of a post, soft
// 30-50 cm edges under a tree crown 15 m up).
// Only lights whose shadow.radius >= 2.5 take this path (the sun); spot/key lights keep PCF.
import * as THREE from 'three';

export function installPCSS({ frustumWidth = 68, depthRange = 159, angleDeg = 1.4, blockerSamples = 12, filterSamples = 20 } = {}) {
  const tanT = Math.tan(THREE.MathUtils.degToRad(angleDeg));
  const pars = /* glsl */`
  #define PCSS_BLOCK ${blockerSamples}
  #define PCSS_FILT ${filterSamples}
  const float PCSS_TAN = ${tanT.toFixed(6)};
  const float PCSS_W = ${frustumWidth.toFixed(2)};
  const float PCSS_RANGE = ${depthRange.toFixed(2)};
  // Vogel (golden-angle) disc: even coverage for any sample count, rotated per pixel
  vec2 pcssVogel(int i, int n, float rot) {
    float r = sqrt((float(i) + 0.5) / float(n));
    float a = float(i) * 2.39996323 + rot;
    return vec2(cos(a), sin(a)) * r;
  }
  float pcssIGN(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  float pcssSun(sampler2D sm, vec2 size, vec4 sc) {
    float rot = pcssIGN(gl_FragCoord.xy) * 6.2831853;
    // 1) blocker search: region sized for the widest penumbra we allow (25 m occluder distance)
    float searchUV = 25.0 * PCSS_TAN / PCSS_W;
    float zB = 0.0; float nB = 0.0;
    for (int i = 0; i < PCSS_BLOCK; i++) {
      vec2 o = pcssVogel(i, PCSS_BLOCK, rot) * searchUV;
      float z = unpackRGBAToDepth(texture2D(sm, sc.xy + o));
      if (z < sc.z) { zB += z; nB += 1.0; }
    }
    if (nB < 0.5) return 1.0;
    zB /= nB;
    // 2) penumbra estimate in metres -> shadow-map uv, at least ~1.5 texels so edges never alias
    float dist = max(sc.z - zB, 0.0) * PCSS_RANGE;
    float wUV = max(dist * PCSS_TAN / PCSS_W, 1.5 / size.x);
    // 3) PCF over the penumbra
    float s = 0.0;
    for (int i = 0; i < PCSS_FILT; i++) {
      vec2 o = pcssVogel(i, PCSS_FILT, rot + 1.7) * wUV;
      s += step(sc.z, unpackRGBAToDepth(texture2D(sm, sc.xy + o)));
    }
    return s / float(PCSS_FILT);
  }`;
  let src = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (src.includes('pcssSun')) return;
  src = src.replace('float texture2DCompare(', pars + '\n\tfloat texture2DCompare(');
  // first occurrence = getShadow (point shadows come later); whitespace differs between builds
  src = src.replace(/if\s*\(\s*frustumTest\s*\)\s*\{(\s*)#if defined\(\s*SHADOWMAP_TYPE_PCF\s*\)/,
    'if ( frustumTest && shadowRadius >= 2.5 ) { return mix( 1.0, pcssSun( shadowMap, shadowMapSize, shadowCoord ), shadowIntensity ); }\n\t\tif ( frustumTest ) {$1#if defined( SHADOWMAP_TYPE_PCF )');
  if (!src.includes('pcssSun( shadowMap')) { console.warn('PCSS: shadow chunk layout changed, keeping PCF'); return; }
  THREE.ShaderChunk.shadowmap_pars_fragment = src;
}
