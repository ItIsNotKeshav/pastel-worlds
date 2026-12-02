/** Shared GLSL snippets. Everything is unlit and authored directly in display colours. */

export const NOISE = /* glsl */ `
#ifndef FBM_OCT
#define FBM_OCT 4
#endif
#ifndef FBM3_OCT
#define FBM3_OCT 3
#endif
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * .1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1.0,0.0)), u.x), mix(hash12(i+vec2(0.0,1.0)), hash12(i+vec2(1.0,1.0)), u.x), u.y);
}
float vnoise3(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); vec3 u = f*f*(3.0-2.0*f);
  float a = hash13(i), b = hash13(i+vec3(1,0,0)), c = hash13(i+vec3(0,1,0)), d = hash13(i+vec3(1,1,0));
  float e = hash13(i+vec3(0,0,1)), f1 = hash13(i+vec3(1,0,1)), g = hash13(i+vec3(0,1,1)), h = hash13(i+vec3(1,1,1));
  return mix(mix(mix(a,b,u.x), mix(c,d,u.x), u.y), mix(mix(e,f1,u.x), mix(g,h,u.x), u.y), u.z);
}
float fbm(vec2 p){ float a = 0.5, s = 0.0, m = 0.0; for(int i=0;i<FBM_OCT;i++){ s += a*vnoise(p); m += a; p = p*2.03 + 17.17; a *= 0.5; } return s/m; }
float fbm3(vec3 p){ float a = 0.5, s = 0.0, m = 0.0; for(int i=0;i<FBM3_OCT;i++){ s += a*vnoise3(p); m += a; p = p*2.07 + 11.3; a *= 0.5; } return s/m; }
`;

/** Common uniforms every world material reads. */
export const SHARED_DECL = /* glsl */ `
uniform float uTime;
uniform float uFogNear;
uniform float uFogFar;
`;

/** Applies distance fog that fades toward the sky colour behind the fragment. */
export const FOG_APPLY = /* glsl */ `
vec3 applyFog(vec3 col, vec3 wp, float maxAmount){
  vec3 d = wp - cameraPosition;
  float dist = length(d);
  float f = smoothstep(uFogNear, uFogFar, dist) * maxAmount;
  return mix(col, fogColor(d / max(dist, 1e-4)), f);
}
`;
