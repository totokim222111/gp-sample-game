import { inlay } from './fortress-inlay'
import { fetchAsset } from './asset-fetch'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { atlasScale, sunDirection } from './sun'
import { propDimensions } from '../world/scenery'
import { inPillar, oxideIron, pillarStone } from './pillar-look'
import { duskHorizon } from './sky-dome'
import { soldierShade, soldierShadeOn } from './soldier-shadows'

export type PropSkin = keyof typeof propDimensions
export class FortressAssets {
  private materials = new Map<string, T.MeshStandardMaterial>()
  constructor(readonly court: T.Group, private props: T.Group, readonly sky: T.Texture, readonly probe: T.Texture,
    readonly sunDepth: T.Texture, readonly softShadows: {value:boolean}, readonly earth: T.Texture) {
    props.traverse(o => {
      // Prop placement moves the wrapper. The exported model's local transforms are fixed.
      o.updateMatrix()
      o.matrixAutoUpdate = false
      if (o instanceof T.Mesh && o.material instanceof T.MeshStandardMaterial)
        this.materials.set(o.material.name, o.material)
    })
  }
  material(name: string) { return this.materials.get(name) }
  model(kind: PropSkin, crown?: string) {
    const group = new T.Group()
    group.userData.shared = true
    group.add(this.props.getObjectByName(kind)!.clone(true))
    if(crown) group.add(this.props.getObjectByName(crown)!.clone(true))
    return group
  }
  debris(kind: 'wood' | 'stone') {
    // The existing physics boxes have UVs, but no baked vertex-weathering attribute.
    const shards = this.material(kind === 'wood' ? 'wood' : 'trim')!.clone()
    shards.vertexColors = false
    return shards
  }
}

export async function loadFortress(progress: HTMLProgressElement) {
  const base = import.meta.env.BASE_URL + 'assets/'
  const manifest = await fetch(base + 'sizes.json', {signal: AbortSignal.timeout(15000)})
  if (!manifest.ok) throw Error('Asset manifest unavailable')
  const sizes: Record<string, number> = await manifest.json()
  const total = Object.values(sizes).reduce((a,b) => a+b, 0), total_ = total
  const loaded = new Map<string,number>()
  const onProgress = (name: string) => (e: ProgressEvent) => {
    alive = performance.now()
    loaded.set(name, Math.min(e.loaded, sizes[name]))
    progress.value = [...loaded.values()].reduce((a,b) => a+b,0) / total
  }
  const manager = new T.LoadingManager()
  const gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)
  const hdr = new HDRLoader(manager)
  // Give up only when nothing has arrived for a while, not because a slow line needs minutes for 20 MB.
  let timer = 0, alive = performance.now()
  const touch = () => { alive = performance.now() }
  manager.onProgress = touch
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setInterval(() => {
      if (performance.now() - alive < 25000) return
      manager.abort()
      reject(Error('Asset download stalled'))
    }, 1000)
  })
  const courtProgress = (received: number, total?: number) => {
    touch()
    loaded.set('court.glb', total ? Math.min(1, received / total) * sizes['court.glb'] : Math.min(received, sizes['court.glb']))
    progress.value = [...loaded.values()].reduce((a,b) => a+b,0) / total_
  }
  try {
    const [environment, props, irradiance, probe, sky, gateStone, paving, flags, earth, groundLight, groundMask, sunDepth] = await Promise.race([timeout, Promise.all([
      fetchAsset('court.glb', { stall: 25000, progress: courtProgress }).then((bytes) => gltf.parseAsync(bytes, base)),
      gltf.loadAsync(base+'props.glb', onProgress('props.glb')),
      new T.TextureLoader(manager).loadAsync(base+'irradiance.webp'),
      hdr.loadAsync(base+'courtyard-probe.hdr', onProgress('courtyard-probe.hdr')),
      hdr.loadAsync(base+'dusk.hdr', onProgress('dusk.hdr')),
      new T.TextureLoader().loadAsync(base+'campaign/floor1.webp').catch(()=>undefined),
      ...['paving.webp','flags.webp','earth.webp','ground-light.webp','ground-mask.webp','sun-depth.png'].map(name => new T.TextureLoader(manager).loadAsync(base+name)),
    ])])
    for (const name of ['Curtain','Flagstones','Rainwater'])
      if (!environment.scene.getObjectByName(name)) throw Error('Missing courtyard mesh '+name)
    for (const name of [...Object.keys(propDimensions),'standard','firecup'])
      if (!props.scene.getObjectByName(name)) throw Error('Missing intact model '+name)
    groundLight.flipY = false
    groundLight.channel = 1
    groundLight.colorSpace = T.SRGBColorSpace
    sunDepth.generateMipmaps = false
    sunDepth.minFilter = sunDepth.magFilter = T.LinearFilter
    irradiance.flipY = false
    irradiance.channel = 1
    irradiance.colorSpace = T.SRGBColorSpace
    irradiance.generateMipmaps = false
    irradiance.minFilter = T.LinearFilter
    for (const map of [paving,flags,earth]) {
      map.colorSpace = T.SRGBColorSpace
      map.wrapS = map.wrapT = T.RepeatWrapping
      map.anisotropy = 4
    }
    if(gateStone) {
      gateStone.wrapS=gateStone.wrapT=T.MirroredRepeatWrapping
      gateStone.colorSpace=T.SRGBColorSpace
      gateStone.anisotropy=4
    }
    for (const map of [probe,sky]) map.mapping = T.EquirectangularReflectionMapping
    const softShadows = {value:false}
    const courtSurfaces = new Map<string,T.MeshStandardMaterial>()
    environment.scene.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      const source = o.material as T.MeshStandardMaterial
      courtSurfaces.set(source.name,source)
      if (source.map) source.map.anisotropy = 4
      o.receiveShadow = true
      if (o.name === 'Marches' || o.parent?.name === 'Marches') {
        o.material = marchesMaterial(source.map)
        return
      }
      if (o.name === 'SiegeStores' || o.parent?.name === 'SiegeStores') {
        o.material = new T.MeshBasicMaterial({map:source.map,vertexColors:true,side:source.side,
          color:source.color.clone().multiplyScalar(atlasScale)})
        return
      }
      if (source.name === 'water') {
        source.transparent = true
        source.opacity = .66
        source.roughness = .115
        source.envMapIntensity = 1.35
        source.depthWrite = false
        return
      }
      if (/^t3b-(scaffold|stable)-pbr$/.test(source.name)) {
        source.envMapIntensity = .6
        return
      }
      if (!o.geometry.getAttribute('uv1')) throw Error('Missing irradiance coordinates')
      // The atlas already contains sun, sky, occlusion and fire. Modulate this
      // irradiance with the live caster shadow and a small normal-map relief.
      const mat = new T.MeshLambertMaterial({
        map:source.map, color:source.color, vertexColors:source.vertexColors, side:source.side,
        lightMap:source.name === 'ground' ? groundLight : irradiance, lightMapIntensity:atlasScale, normalMap:source.normalMap,
        normalScale:source.normalScale,
      })
      mat.onBeforeCompile = shader => {
        shader.uniforms.softShadows = softShadows
        shader.uniforms.westSun = {value:sunDirection}
        if (source.name === 'ground') {
          shader.uniforms.paving = {value:paving}
          shader.uniforms.gateStone = {value:gateStone??flags}
          shader.uniforms.flagstones = {value:flags}
          shader.uniforms.earth = {value:earth}
          shader.uniforms.controlMap = {value:groundMask}
          shader.uniforms.soldierShade = soldierShade
          shader.uniforms.soldierShadeOn = soldierShadeOn
          shader.fragmentShader = '#define SOLDIER_SHADE\nuniform sampler2D gateStone, paving, flagstones, earth, controlMap, soldierShade;\nuniform float soldierShadeOn;\n'+shader.fragmentShader
            .replace('#include <map_fragment>', `
              vec2 uv=vec2(vMapUv.x,1.-vMapUv.y);
              vec2 p=(uv-.5)*104.;
              vec3 mask=texture2D(controlMap,uv).rgb;
              vec3 sett=texture2D(paving,p/12.).rgb;
              vec3 repair=texture2D(flagstones,vec2(.96*p.x+.28*p.y+2.,-.28*p.x+.96*p.y)/5.6).rgb;
              vec3 soil=texture2D(earth,vec2(p.x+.16*p.y,p.y)/3.6).rgb;
              vec3 dust=pow(.60*pow(soil,vec3(1./2.2))+vec3(.349,.318,.275),vec3(2.2));
              diffuseColor.rgb *= mix(mix(sett,repair*vec3(.93,1.,1.09),mask.g),dust,mask.r)
                *pow(1.15*mask.b,2.2);
              ${inlay}
            `)
        }
        if (source.roughnessMap) {
          shader.uniforms.surfaceRoughness = {value:source.roughnessMap}
          shader.fragmentShader = 'uniform sampler2D surfaceRoughness;\n#define COURT_RELIEF\n'+shader.fragmentShader
        }
        shader.vertexShader = 'varying float courtHeight; varying vec2 courtXZ;\n'+shader.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\nvec4 courtWorld=modelMatrix*vec4(transformed,1.);courtHeight=courtWorld.y;courtXZ=courtWorld.xz;')
        shader.fragmentShader = 'varying float courtHeight; varying vec2 courtXZ;\n'+shader.fragmentShader
          .replace('#include <shadowmap_pars_fragment>', `
            #include <shadowmap_pars_fragment>
            #include <shadowmask_pars_fragment>
            uniform bool softShadows; uniform vec3 westSun;
            float courtShadow() {
              #if NUM_DIR_LIGHT_SHADOWS > 0 && defined(SHADOWMAP_TYPE_PCF)
                if (!softShadows) {
                  vec3 coord = vDirectionalShadowCoord[0].xyz/vDirectionalShadowCoord[0].w;
                  if (any(lessThan(coord,vec3(0.))) || any(greaterThan(coord,vec3(1.)))) return 1.;
                  coord.z += directionalLightShadows[0].shadowBias;
                  return texture(directionalShadowMap[0],coord);
                }
              #endif
              return getShadowMask();
            }`)
          .replace('vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', `
            vec3 baked = texture2D(lightMap,vLightMapUv).rgb;
            vec3 sunDirection = normalize(mat3(viewMatrix)*westSun);
            float relief = dot(normal,sunDirection);
            vec3 irradianceRGB = baked * lightMapIntensity;
            // Only direct sunlight is removed by moving casters. Cool skylight remains.
            vec3 skylight=min(irradianceRGB,vec3(.15,.225,.35));
            float casters = courtShadow();
            #ifdef SOLDIER_SHADE
              /* Ordinary soldiers only block the direct sun; MIN keeps live hero and boss shadows from stacking. */
              if (soldierShadeOn > .5) casters = min(casters, texture2D(soldierShade, courtXZ/104.+.5).r);
            #endif
            vec3 outgoingLight=diffuseColor.rgb*(skylight+(irradianceRGB-skylight)*casters)
              *(.98+.085*relief);
            #ifdef COURT_RELIEF
              float rough = texture2D(surfaceRoughness,vMapUv).g;
              vec3 halfway = normalize(sunDirection + normalize(vViewPosition));
              outgoingLight += baked*.095*(1.-rough)*pow(max(dot(normal,halfway),0.),mix(64.,10.,rough));
            #endif
            float mist = (1.-exp(-vViewPosition.z*.006))*exp(-max(courtHeight,0.)*.19);
            outgoingLight = mix(outgoingLight, vec3(.20,.236,.29), mist*.19);`)
      }
      mat.customProgramCacheKey = () => (source.name === 'ground' ? 'ground' : 'wall') + Boolean(source.roughnessMap)
      o.material = mat
    })
    environment.scene.traverse(o => {
      o.updateMatrix()
      o.matrixAutoUpdate = false
    })
    props.scene.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      const material = o.material as T.MeshStandardMaterial
      const surface = courtSurfaces.get(material.name === 'clay' ? 'soil' : material.name)
      if (surface && !material.map && !material.normalMap) {
        if (material.name !== 'clay') material.map = surface.map
        material.normalMap = surface.normalMap
        material.roughnessMap = surface.roughnessMap
        material.normalScale.copy(surface.normalScale)
        if (material.name === 'clay') material.normalScale.setScalar(.16)
      }
      o.castShadow = true
      o.receiveShadow = true
      material.envMapIntensity = .6
    })
    const stones = new Map<T.Material, T.MeshStandardMaterial>()
    props.scene.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      if (o.material.name === 'iron') oxideIron(o.material)
      if (o.material.name === 'trellis-prop-atlas' && inPillar(o)) {
        if (!stones.has(o.material)) stones.set(o.material, pillarStone(o.material, courtSurfaces.get('trim')?.map))
        o.material = stones.get(o.material)!
      }
    })
    progress.value = 1
    return new FortressAssets(environment.scene,props.scene,sky,probe,sunDepth,softShadows,earth)
  } finally { clearInterval(timer) }
}

/** Distant hills and pines: aerial perspective into the sky's own horizon colour, thicker
 * near the ground and on the far ridge, so the treeline reads as layers of depth, not a card. */
function marchesMaterial(map: T.Texture | null) {
  const material = new T.MeshBasicMaterial({map,vertexColors:true,color:0xb6c4cb})
  material.onBeforeCompile = shader => {
    shader.uniforms.sun = {value:sunDirection}
    shader.vertexShader = 'varying vec3 marchWorld;\n'+shader.vertexShader.replace('#include <fog_vertex>',
      '#include <fog_vertex>\nmarchWorld=(modelMatrix*vec4(transformed,1.)).xyz;')
    shader.fragmentShader = 'uniform vec3 sun; varying vec3 marchWorld;\n'+duskHorizon+'\n'+shader.fragmentShader.replace('#include <fog_fragment>', `
      {
        vec3 ray = marchWorld - cameraPosition;
        float dist = length(ray);
        vec3 air = duskHorizon(ray / dist, sun) * .62;
        float depth = smoothstep(70., 125., dist);
        float mist = 1. - smoothstep(-1., 9., marchWorld.y);
        float sunlit = pow(max(dot(normalize(ray.xz), normalize(sun.xz)), 0.), 3.);
        gl_FragColor.rgb *= mix(vec3(.82, .86, .95), vec3(1.10, .92, .80), sunlit);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, air, clamp(.18 + .42 * depth + .30 * mist, 0., .86));
      }
      #include <fog_fragment>`)
  }
  material.customProgramCacheKey = () => 'marches-air'
  return material
}
