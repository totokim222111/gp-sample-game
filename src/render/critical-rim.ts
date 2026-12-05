import type { MeshStandardMaterial } from 'three'

export function addCriticalRim(material: MeshStandardMaterial, strength: { value: number }, armor = { value: 0 }) {
  material.onBeforeCompile = shader => {
    shader.uniforms.criticalRim = strength
    shader.uniforms.armorRim = armor
    shader.fragmentShader = 'uniform float criticalRim, armorRim;\n' + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      if (max(criticalRim,armorRim)>0.) {
        float edge = 1.-abs(dot(nonPerturbedNormal,normalize(vViewPosition)));
        totalEmissiveRadiance += vec3(1.24,.93,.59)*criticalRim*smoothstep(.72,1.,edge);
        totalEmissiveRadiance += vec3(.46,.53,.58)*armorRim*smoothstep(.6,1.,edge);
      }`,
    )
  }
}
