import * as T from 'three'
import light from '../../art/sun.json'

export const sunDirection = new T.Vector3().fromArray(light.direction).normalize()
export const sunColor = new T.Color().fromArray(light.linearColor)
export const sunStrength = light.strength
export const atlasScale = light.atlasScale

/** The same orthographic projection as Blender's sun-depth pass. Dynamic objects
 * compare against the static fortress without redrawing it into the live shadow map. */
export function installSunDepth(scene: T.Scene, map: T.Texture) {
  const enabled = {value:1}
  const right = new T.Vector3(sunDirection.z, 0, -sunDirection.x).normalize()
  const up = right.clone().cross(sunDirection).normalize()
  const installed = new WeakSet<T.Material>()
  const apply = (root: T.Object3D) => root.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const material = o.material
    if (!(material instanceof T.MeshStandardMaterial) || installed.has(material)) return
    installed.add(material)
    const before = material.onBeforeCompile.bind(material)
    const previousKey = material.customProgramCacheKey()
    material.customProgramCacheKey = () => previousKey + '/fortress-sun'
    material.onBeforeCompile = (s,r) => {
      before(s,r)
      Object.assign(s.uniforms,{fortressEnabled:enabled,fortDepth:{value:map},sunAxis:{value:sunDirection},sunRight:{value:right},sunUp:{value:up}})
      s.vertexShader = 'varying vec3 sunCoord; uniform vec3 sunAxis,sunRight,sunUp;\n'+s.vertexShader
        .replace('#include <project_vertex>',`#include <project_vertex>
          vec4 point = vec4(transformed,1.);
          #ifdef USE_BATCHING
            point=batchingMatrix*point;
          #endif
          #ifdef USE_INSTANCING
            point=instanceMatrix*point;
          #endif
          point=modelMatrix*point;
          sunCoord=vec3(dot(point.xyz,sunRight)/144.+.5,dot(point.xyz,sunUp)/72.+.5,dot(point.xyz,sunAxis));`)
      const lights = T.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
        `getDirectionalLightInfo( directionalLight, directLight );
        vec2 packedDepth=texture2D(fortDepth,sunCoord.xy).rg;
        float blocker=dot(packedDepth,vec2(65280.,255.))/65535.*320.-160.;
        directLight.color*=mix(1.,smoothstep(-.44,.20,sunCoord.z-blocker+.22),fortressEnabled);`)
      s.fragmentShader = 'varying vec3 sunCoord; uniform float fortressEnabled; uniform sampler2D fortDepth;\n'+s.fragmentShader
        .replace('#include <lights_fragment_begin>',lights)
    }
    material.needsUpdate = true
  })
  apply(scene)
  scene.addEventListener('childadded', e=>apply(e.child))
  return enabled
}
