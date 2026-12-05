import * as T from 'three'

const oxidised = new WeakSet<T.Material>()
const luma = 'vec3(.2126,.7152,.0722)'

/** Forged iron with dark, desaturated iron oxide instead of the scan's bright orange rust.
 * Idempotent per material instance; clones need their own call because onBeforeCompile is not copied. */
export function oxideIron(material: T.MeshStandardMaterial) {
  if (oxidised.has(material)) return material
  oxidised.add(material)
  const base = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float ironL = dot(diffuseColor.rgb, ${luma});
        float ironHi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
        float ironLo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float oxide = smoothstep(.16, .52, (ironHi - ironLo) / max(ironHi, 1e-3));
        diffuseColor.rgb = mix(vec3(ironL) * vec3(.46, .47, .49) + .018, vec3(.085, .058, .044) * (.75 + ironL * 1.3), oxide);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .9, oxide);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor *= 1. - .85 * oxide;`)
  }
  material.customProgramCacheKey = () => 'oxide-iron' + material.vertexColors
  return material
}

/** Pillar masonry: the TRELLIS atlas supplies only the broad tone (a heavily biased mip),
 * while object-anchored tri-planar courtyard stone supplies grain and a derivative bump.
 * Coordinates follow the mesh, so loose shards carry their texture with them. */
export function pillarStone(source: T.MeshStandardMaterial, detail: T.Texture | null | undefined) {
  const material = source.clone()
  material.name = 'pillar-stone'
  if (!detail) return material
  detail.wrapS = detail.wrapT = T.RepeatWrapping
  material.onBeforeCompile = shader => {
    shader.uniforms.stoneDetail = { value: detail }
    shader.vertexShader = 'varying vec3 vStoneP, vStoneN;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vStoneP = mat3(modelMatrix) * position;
      vStoneN = mat3(modelMatrix) * normal;`)
    shader.fragmentShader = 'uniform sampler2D stoneDetail; varying vec3 vStoneP, vStoneN;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 stoneW = pow(abs(normalize(vStoneN)), vec3(4.));
        stoneW /= dot(stoneW, vec3(1.));
        vec3 sp = vStoneP;
        vec3 grain = (texture2D(stoneDetail, sp.zy * .85).rgb * stoneW.x + texture2D(stoneDetail, sp.xz * .85).rgb * stoneW.y
          + texture2D(stoneDetail, sp.xy * .85).rgb * stoneW.z) * .62
          + (texture2D(stoneDetail, sp.yz * 2.3 + .37).rgb * stoneW.x + texture2D(stoneDetail, sp.zx * 2.3 + .61).rgb * stoneW.y
          + texture2D(stoneDetail, sp.yx * 2.3 + .19).rgb * stoneW.z) * .38;
        float stoneH = dot(grain, ${luma});
        vec3 broad = texture2D(map, vMapUv, 3.5).rgb;
        float broadL = dot(broad, ${luma});
        /* Keep the course-to-course tone, drop the smeared hue; lean toward the curtain wall's stone. */
        vec3 tone = mix(vec3(broadL), broad, .25) * mix(vec3(1.), vec3(1.12, .97, .82), .8);
        diffuseColor.rgb *= tone * pow(clamp(grain / vec3(.1604, .1191, .0841), .3, 2.4), vec3(1.6)) * 1.02;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          /* stoneH is 0-1 luminance; scale to a few millimetres of world-space relief. */
          vec2 dh = vec2(dFdx(stoneH), dFdy(stoneH)) * .022;
          normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
        }`)
  }
  material.customProgramCacheKey = () => 'pillar-stone' + material.vertexColors
  return material
}

export function inPillar(object: T.Object3D) {
  for (let o: T.Object3D | null = object; o; o = o.parent) if (/pillar/.test(o.name)) return true
  return false
}

const seasoned = new WeakSet<T.Material>()
/** Fresh-split crate wood: darker, less saturated, with contrast pulled from its own fibre map
 * and fine end-grain streaks, instead of a flat bright orange cut face. */
export function seasonedFibres(material: T.MeshStandardMaterial) {
  if (seasoned.has(material)) return material
  seasoned.add(material)
  const base = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    base.call(material, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        float fibreL = dot(diffuseColor.rgb, ${luma});
        vec3 split = mix(vec3(fibreL), diffuseColor.rgb, .55);
        float streak = sin(vMapUv.x * 210. + sin(vMapUv.y * 23.) * 2.4) * sin(vMapUv.x * 67. - vMapUv.y * 9.);
        split *= pow(max(fibreL, 1e-3) / .32, .45) * (.86 + .14 * streak);
        diffuseColor.rgb = split * vec3(.60, .52, .44);
      }`)
  }
  material.customProgramCacheKey = () => 'seasoned-fibres' + material.vertexColors
  return material
}
