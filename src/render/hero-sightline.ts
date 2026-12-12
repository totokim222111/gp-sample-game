/**
 * A small depth-tested cutaway on soldiers between the camera and the lancer.
 * Screen-door coverage keeps opaque batching, depth and hit flashes outside the cutaway.
 */
export const sightline = `
vec3 eyeHero = -(viewMatrix*vec4(armyHero+vec3(0.,1.,0.),1.)).xyz;
if (eyeHero.z > 0. && vViewPosition.z < eyeHero.z - .20) {
  vec2 rel = vViewPosition.xy * (eyeHero.z / max(.01, vViewPosition.z)) - eyeHero.xy;
  float r = dot(rel * vec2(1.63,.88), rel * vec2(1.63,.88));
  float coverage = smoothstep(.10,1.32,r);
  float threshold = fract(52.982 * fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.005837))));
  if (threshold > coverage) discard;
}`
