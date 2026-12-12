import * as T from 'three'
import { panorama, type Skyline } from './skyline'
import { sunDirection } from './sun'

/** Dusk horizon colour for a view direction. Shared by the sky dome and the distant marches,
 * so far hills dissolve into the same air the sky shows behind them. Linear, pre-tonemap. */
export const duskHorizon = `
vec3 duskHorizon(vec3 dir, vec3 sun) {
  vec2 level = normalize(dir.xz + vec2(1e-5));
  float toward = .5 + .5 * dot(level, normalize(sun.xz));
  vec3 away = vec3(.51, .321, .32);
  vec3 sunward = vec3(1.52, .659, .292);
  return mix(away, sunward, toward * toward * toward) + vec3(.07, .035, .01);
}`

const vertexShader = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position * 100., 1.);
  gl_Position = clip.xyww;
}`

const fragmentShader = `
uniform sampler2D sky;
uniform vec3 sun;
varying vec3 vDir;
${duskHorizon}
${panorama}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + 1.), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0., a = .5;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; }
  return s;
}
void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  vec2 equirect = vec2(atan(dir.z, dir.x) * .1591549 + .5, asin(clamp(h, -1., 1.)) * .3183099 + .5);
  vec3 base = texture2D(sky, equirect).rgb * .72;
  /* Compress the baked glow so no direction blows out to flat white. */
  float baseL = dot(base, vec3(.2126, .7152, .0722));
  base *= 1. / (1. + max(0., baseL - .55) * 1.1);
  float toward = .5 + .5 * dot(normalize(dir.xz + vec2(1e-5)), normalize(sun.xz));
  float sunDot = max(dot(dir, sun), 0.);
  vec3 horizon = duskHorizon(dir, sun);
  vec3 upper = mix(vec3(.23, .25, .45), vec3(.38, .31, .46), toward);
  vec3 zenith = vec3(.10, .125, .27);
  vec3 grad = mix(horizon, upper, smoothstep(.0, .28, h));
  grad = mix(grad, zenith, smoothstep(.28, .95, h));
  vec3 color = mix(base, grad, .74);
  /* Two cloud decks on a curved ceiling: broken altocumulus and long cirrus streaks. */
  vec2 deck = dir.xz / (max(h, 0.) + .11);
  float lumps = fbm(deck * .55 + vec2(3.1, -1.7));
  float streak = fbm(vec2(deck.x * .22 - deck.y * .08, deck.y * 1.35 + deck.x * .3) + 11.);
  float fade = smoothstep(.015, .16, h) * (1. - smoothstep(.62, .95, h) * .6);
  float cover = smoothstep(.50, .76, lumps) * fade;
  float cirrus = smoothstep(.52, .80, streak) * fade * (1. - cover) * .55;
  float lit = pow(toward, 2.2);
  vec3 shade = mix(vec3(.13, .12, .19), vec3(.30, .21, .24), lit);
  vec3 glow = mix(vec3(.58, .46, .52), vec3(1.55, .74, .38), lit);
  float thick = smoothstep(.55, .95, lumps);
  vec3 cloud = mix(glow, shade, thick * .75) + vec3(1.4, .7, .3) * pow(sunDot, 12.) * (1. - thick) * .8;
  color = mix(color, cloud, cover * .95);
  color = mix(color, glow * 1.05, cirrus);
  /* Depth haze hugging the horizon, and the sun itself. */
  color = mix(color, horizon, 1. - smoothstep(-.03, .062, h));
  color += vec3(1.6, .82, .42) * (pow(sunDot, 7.) * .22 + pow(sunDot, 90.) * 1.1 + pow(sunDot, 1800.) * 9.);
  gl_FragColor = vec4(skyline(dir,color), 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** Replaces the flat lavender background: dusk gradient from every direction, warm horizon
 * towards the sun, layered clouds and horizon haze. Drawn last among opaques at the far plane,
 * so it only shades pixels nothing else covered. Lighting probes are untouched. */
export function skyDome(sky: T.Texture, skyline: Skyline) {
  const material = new T.ShaderMaterial({
    uniforms: { ...skyline.uniforms, sky: { value: sky }, sun: { value: sunDirection } },
    vertexShader, fragmentShader, depthWrite: false, side: T.BackSide,
  })
  const mesh = new T.Mesh(new T.SphereGeometry(1, 48, 24), material)
  mesh.name = 'Dusk sky'
  mesh.frustumCulled = false
  mesh.renderOrder = 1e6
  mesh.matrixAutoUpdate = false
  return mesh
}
