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

/** Anime helpers: a painted moon with maria, craters and limb darkening. Needs NOISE. */
export const MOON = /* glsl */ `
vec2 moonUV(vec3 dir, vec3 moonDir, float moonR){
  vec3 right = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, moonDir);
  return vec2(dot(dir, right), dot(dir, up)) / moonR;
}
vec3 moonSurface(vec2 uv, vec3 tint){
  float r2 = dot(uv, uv);
  float z = sqrt(max(1.0 - r2, 0.0));
  float maria = smoothstep(0.5, 0.7, fbm(uv * 2.2 + 4.3));
  float mid = fbm(uv * 4.2 + 1.7);
  float fine = vnoise(uv * 16.0);
  // sparse craters on two offset grids
  float floorDark = 0.0, rimLit = 0.0;
  for (int k = 0; k < 2; k++) {
    vec2 g = uv * (k == 0 ? 3.1 : 6.3) + float(k) * 17.3;
    vec2 ci = floor(g);
    vec2 cf = fract(g) - 0.5;
    float keep = step(k == 0 ? 0.55 : 0.7, hash12(ci + 5.1));
    vec2 o = vec2(hash12(ci), hash12(ci + 11.7)) - 0.5;
    float cr = length(cf - o * 0.5);
    float rad = 0.08 + 0.14 * hash12(ci + 3.3);
    floorDark += smoothstep(rad, rad * 0.5, cr) * 0.06 * keep;
    rimLit += smoothstep(rad * 1.3, rad, cr) * smoothstep(rad * 0.7, rad, cr) * 0.05 * keep;
  }
  float alb = 1.0 - maria * 0.24 - (mid - 0.5) * 0.12 - (fine - 0.5) * 0.05 - floorDark + rimLit;
  float limb = mix(0.7, 1.0, pow(z, 0.4));
  return tint * alb * limb;
}
`;

/** Soft shadow lookup from the custom shadow map (5 taps). Needs shared uniforms. */
export const SHADOW = /* glsl */ `
uniform sampler2D uShadowMap; uniform mat4 uShadowMatrix; uniform float uShadowOn; uniform vec2 uShadowTexel;
uniform vec3 uShadowTint; uniform vec3 uShadowDir;
float shadowAt(vec3 wp, vec3 n){
  if (uShadowOn < 0.5) return 1.0;
  vec4 sc = uShadowMatrix * vec4(wp + uShadowDir * 0.1 + n * 0.04, 1.0);
  vec3 p = sc.xyz * 0.5 + 0.5;
  if (p.x <= 0.002 || p.x >= 0.998 || p.y <= 0.002 || p.y >= 0.998 || p.z >= 1.0) return 1.0;
  float b = 0.0005;
  // 3x3 taps on a slightly rotated grid, jittered per pixel, for soft edges
  float ang = hash12(gl_FragCoord.xy) * 6.2831;
  mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  float s = 0.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      vec2 o = rot * vec2(float(i), float(j)) * uShadowTexel * 1.6;
      s += step(p.z - b, texture2D(uShadowMap, p.xy + o).r);
    }
  }
  s /= 9.0;
  vec2 e = smoothstep(0.0, 0.12, p.xy) * smoothstep(1.0, 0.88, p.xy);
  return mix(1.0, s, e.x * e.y);
}
`;
