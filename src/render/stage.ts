import * as T from 'three'
import { LancerSkin, type HeroOverride, type Outfit } from './lancer-skin'
import { Court } from './court'
import type { Boss } from '../entities/boss/boss'
import { Lancer, type SpearSkin } from './model'
import { tuning } from '../data/tuning'
import { MotionBlur, type BlurMode } from './blur'
import type { CombatFx } from './combat-fx'
import { MiniLabels } from './mini-labels'
import { loadFortress, type FortressAssets } from './fortress'
import { installSunDepth,sunDirection,sunColor,sunStrength } from './sun'
import { Atmosphere } from './atmosphere'
import type { GraphicsQuality, Quality } from './quality'
import { DestructionAssets } from './destruction-assets'
import { DestructionEffects } from './destruction-fx'
import { pillarStage } from '../world/objects'
import { Weather } from './weather'
import { Standards } from './standards'
import { gateGuard } from './gate-guard'
import { Garden } from './garden'
import { Regalia } from './regalia'
import { RealmFx } from './realm-fx'
import { SpiritSkin } from './spirit-skin'
import { Revetment } from './revetment'
import { Landscape, atmospheres } from './landscape'
import { Skyline } from './skyline'
import { stagePillars } from '../world/layout'
import { skyDome } from './sky-dome'
import { SoldierShadows } from './soldier-shadows'
import type { Vec } from '../core/math'
import type { Game } from '../core/game'
import { uploadUsed } from './buffers'
import type { CameraView } from './camera-view'
import { ChaseCamera } from './chase-camera'

const columnShadowLayer = 2
const outfitKey = 'ccta.outfit'
function storedOutfit(): Outfit {
  try {
    if (localStorage.getItem(outfitKey) === 'gem') return 'gem'
    if (localStorage.getItem(outfitKey) === 'light') return 'light'
  } catch { /* Storage can be disabled. */ }
  return 'jacket'
}

export class Stage {
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(60, 1, 0.1, 170)
  renderer: T.WebGLRenderer
  hero: SpearSkin = new Lancer()
  private heroOverride?: HeroOverride
  private selectedOutfit: Outfit
  private outfitRequest = 0
  private heroReady = Promise.resolve()
  private heroSkins = new Map<Outfit, Promise<LancerSkin>>()
  get outfit() { return this.selectedOutfit }
  court: Court
  assets?: FortressAssets
  destruction?: DestructionAssets
  breakEffects?: DestructionEffects
  private columnArt: { states: T.Object3D[]; stump: T.Group; phase: number; mounted: number; rising: number }[] = []
  private columnShadows: { batch: T.InstancedMesh; sources: T.Mesh[]; drawn: T.Mesh[] }[] = []
  private columnShadowsDirty = false
  private columnShadowBounds = new T.Sphere()
  mode: 'loading' | 'graybox' | 'fortress' = 'loading'
  private gray = new T.Group()
  private air?: Atmosphere
  private standards?: Standards
  private weather?:Weather
  act=1
  particles=1
  private frontier = new T.Group()
  private region=1
  private garden?:Garden
  private revetment?:Revetment
  private land?:Landscape
  private skies=new Skyline()
  private fortShadow?:{value:number}
  private travel=false
  private ambient = new T.AmbientLight(0xd5e1e1,1.42)
  private quality?: Quality
  private shaderTier?: Quality
  private warmModels?: T.Group
  private warmCamera = new T.PerspectiveCamera(54, 1, .1, 170)
  get tier() { return this.graphics.effective }
  focus = new T.Vector3()
  blur = new MotionBlur()
  miniLabels = new MiniLabels(this.scene)
  spirits = new SpiritSkin(this.scene)
  realmFx = new RealmFx(this.scene)
  regalia = new Regalia(this.scene)
  yaw = 0
  pitch = 12
  readonly chase = new ChaseCamera()
  view: CameraView = 'mid'
  reviewCamera?: {pos:number[];quat:number[];fov:number}
  private target = new T.Vector3()
  private sun = new T.DirectionalLight(0xffe6c5, 2.12)
  private intro = false
  private sight = new T.Vector3()
  private obstacle = new T.Vector3()
  private closest = new T.Vector3()
  private shadowCasters: {
    root: T.Object3D
    visible: boolean
    meshes: { mesh: T.Object3D; world: T.Matrix4 }[]
  }[] = []
  private shadowLight = new T.Vector3(Infinity, 0, 0)
  private shadowTarget = new T.Vector3()
  private lastShadowCheck = -Infinity
  private pendingShadow = false
  constructor(canvas: HTMLCanvasElement, private graphics: GraphicsQuality) {
    const override = new URLSearchParams(location.search).get('hero')
    this.heroOverride = override === 'classic' || override === 'lancer' ? override : undefined
    this.selectedOutfit = this.heroOverride ? 'jacket' : storedOutfit()
    // The scene stays at the origin. Leave moving descendants to mark their own transforms.
    this.scene.matrixAutoUpdate = false
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.debug.checkShaderErrors = !import.meta.env.PROD || new URLSearchParams(location.search).has('shader-check')
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.graphics.pixelRatioLimit))
    this.renderer.shadowMap.enabled = this.graphics.liveShadows
    this.renderer.shadowMap.autoUpdate = false
    this.scene.background = new T.Color(0xb4b8aa)
    this.scene.fog = new T.FogExp2(0xaeb5a9, 0.017)
    this.renderer.outputColorSpace = T.SRGBColorSpace
    this.scene.add(this.ambient, this.sun, this.sun.target, this.gray)
    this.sun.castShadow = this.graphics.liveShadows
    this.sun.shadow.mapSize.set(1024, 1024)
    Object.assign(this.sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, far: 65 })
    this.sun.shadow.bias = -0.0006
    this.court = new Court(this.gray)
    this.scene.add(this.hero.root)
    this.trackShadowCaster(this.hero.root)
    this.scene.onBeforeRender = () => this.updateShadowMap()
    canvas.addEventListener('webglcontextrestored', () => {
      this.shaderTier = undefined
      this.renderer.shadowMap.needsUpdate = true
    })
    this.fitView()
    window.addEventListener('resize', () => this.fitView())
  }
  /** Size of the canvas as the page shows it, which the drawing buffer and camera follow. */
  viewWidth = 0
  viewHeight = 0
  /**
   * Match the drawing buffer and the camera aspect to the canvas's displayed box. Checked every frame:
   * phones change the box during fullscreen, orientation lock and toolbar changes, and their resize events
   * can arrive before innerWidth/innerHeight update, which left the scene stretched. The vertical field of
   * view stays fixed, so a wider screen simply shows more at the sides.
   */
  fitView() {
    const canvas = this.renderer.domElement
    const width = canvas.clientWidth || innerWidth, height = canvas.clientHeight || innerHeight
    if (width === this.viewWidth && height === this.viewHeight) return
    this.viewWidth = width
    this.viewHeight = height
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }
  private loadHero(outfit: Outfit) {
    let pending = this.heroSkins.get(outfit)
    if (!pending) {
      pending = LancerSkin.load(this.renderer, outfit, this.heroOverride).catch((error) => {
        this.heroSkins.delete(outfit)
        throw error
      })
      this.heroSkins.set(outfit, pending)
    }
    return pending
  }
  private replaceHero(skin: LancerSkin) {
    const previous = this.hero
    const old = previous.root
    if (previous instanceof LancerSkin) skin.copyPoseFrom(previous)
    else {
      skin.root.position.copy(old.position)
      skin.root.rotation.copy(old.rotation)
      skin.root.visible = old.visible
      old.traverse(o => { if (o instanceof T.Mesh) { o.geometry.dispose(); o.material.dispose() } })
    }
    this.scene.remove(old)
    this.shadowCasters = this.shadowCasters.filter(c => c.root !== old)
    this.hero = skin
    this.scene.add(skin.root)
    this.trackShadowCaster(skin.root)
  }
  async setOutfit(outfit: Outfit): Promise<void> {
    if (outfit !== 'jacket' && outfit !== 'light' && outfit !== 'gem') throw new RangeError('Unknown outfit '+outfit)
    if (this.heroOverride) return
    const request = ++this.outfitRequest
    await this.heroReady
    if (request !== this.outfitRequest) return
    if (this.mode === 'graybox') {
      this.selectedOutfit=outfit
      try { localStorage.setItem(outfitKey, outfit) } catch {}
      return
    }
    if (outfit === this.outfit && this.hero instanceof LancerSkin) return
    let skin: LancerSkin
    try {
      skin = await this.loadHero(outfit)
    } catch (error) {
      if (request === this.outfitRequest) throw error
      return
    }
    if (request !== this.outfitRequest || this.hero === skin) return
    this.replaceHero(skin)
    this.selectedOutfit = outfit
    try { localStorage.setItem(outfitKey, outfit) } catch { /* Keep the session selection. */ }
    this.renderer.domElement.dispatchEvent(new CustomEvent('ccta:outfitchange', { bubbles: true, detail: { outfit } }))
  }
  async load(graybox: boolean, prepare: (group: T.Group, art?: DestructionAssets)=>Promise<void>) {
    const overlay = document.querySelector<HTMLElement>('#art-loading')!
    if (graybox) {
      this.mode = 'graybox'
      const group = new T.Group()
      await prepare(group)
      this.warmCombat(group)
      return
    }
    overlay.hidden = false
    const fortress = loadFortress(overlay.querySelector('progress')!)
    this.heroReady = fortress.then(async () => {
      try {
        this.replaceHero(await this.loadHero(this.outfit))
      } catch (error) { console.warn('창술사 모델을 불러오지 못해 마네킹을 사용합니다.',error) }
    }, () => {})
    try {
      const assets = await fortress
      await this.heroReady
      const columns = this.court.columns.map((old,index) => {
        const crown = [1,7].includes(index) ? 'standard' : [3,8].includes(index) ? 'firecup' : undefined
        const model = assets.model('pillar',crown)
        model.position.copy(old.position)
        model.updateMatrix()
        model.matrixAutoUpdate = false
        model.visible = old.visible
        this.scene.add(model)
        return model
      })
      this.court.columns = columns
      this.scene.remove(this.gray)
      this.gray.traverse(o => {
        if (o instanceof T.Mesh) { o.geometry.dispose(); o.material.dispose(); if (o instanceof T.InstancedMesh) o.dispose() }
      })
      this.gray.clear()
      this.garden=new Garden(this.scene)
      this.garden.select(1)
      this.revetment=new Revetment(this.scene)
      void this.revetment.select(1)
      this.weather=new Weather(this.scene)
      this.standards=new Standards(this.scene)
      this.standards.update(0,1,this.court.columns)
      this.scene.add(assets.court,this.frontier)
      void gateGuard(this.frontier).catch(error=>console.warn('성문 수호상 로드 실패',error))
      // The dome draws the dusk sky; the equirect stays as the lighting probe's source only.
      this.scene.background = null
      this.scene.add(skyDome(assets.sky,this.skies))
      void this.skies.select(1).catch(err=>console.warn('요새 원경 로딩 실패',err))
      this.scene.environment = assets.probe
      this.scene.environmentIntensity = .47
      this.scene.fog = new T.FogExp2(0x929eaf,.0068)
      this.ambient.color.setRGB(.30,.44,.68)
      this.ambient.intensity = .86
      this.sun.color.copy(sunColor)
      this.sun.intensity = sunStrength
      this.fortShadow=installSunDepth(this.scene,assets.sunDepth)
      this.batchColumnShadows()
      this.renderer.toneMapping = T.ACESFilmicToneMapping
      this.air = new Atmosphere(this.scene)
      this.assets = assets
      try {
        this.destruction = await DestructionAssets.load(this.scene,assets)
        this.columnArt = this.court.columns.map(root => {
          const intact = root.children[0]
          const cracked = this.destruction!.model('pillar-cracked',true)
          const damaged = this.destruction!.model('pillar-damaged',true)
          const stump = this.destruction!.model('pillar-stump',true)
          cracked.visible = damaged.visible = stump.visible = false
          stump.position.copy(root.position)
          return {states:[intact,cracked,damaged],stump,phase:0,mounted:0,rising:-Infinity}
        })
        this.breakEffects = new DestructionEffects(this.destruction.layer,this.destruction.mask)
      } catch (error) { console.warn('파괴 모델을 불러오지 못해 기본 도형을 사용합니다.',error) }
      if (!this.destruction) for (const root of this.court.columns) this.trackShadowCaster(root)
      const warm = new T.Group()
      await prepare(warm,this.destruction)
      this.mode = 'fortress'
      this.warmCombat(warm)
    } catch (error) {
      console.warn('안뜰 에셋을 불러오지 못해 그레이박스를 사용합니다.', error)
      this.mode = 'graybox'
      // Say so: the review found visitors on slow lines dropped into grey mannequins with no explanation.
      const notice = document.querySelector<HTMLElement>('#art-failed')
      if (notice) notice.hidden = false
      const group = new T.Group()
      await prepare(group)
      this.warmCombat(group)
    } finally { overlay.hidden = true }
  }
  warmCombat(group: T.Group) {
    const fallbackDebris = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ flatShading: true }), 1)
    fallbackDebris.setColorAt(0, new T.Color())
    fallbackDebris.count = 0
    group.add(fallbackDebris)
    this.warmModels = group
    const restore = this.destruction?.showForWarmup(group)
    this.breakEffects?.showForWarmup()
    this.miniLabels.warm(this.renderer)
    try {
      this.warmScene([this.scene], true)
    } finally {
      this.breakEffects?.clear()
      restore?.()
    }
  }
  // All warm-up drawing is synchronous and goes to a private target, so an
  // animation frame cannot see temporary visibility or render-target changes.
  warmScene(roots: readonly T.Object3D[], post = false) {
    const r = this.renderer, camera = this.warmCamera
    camera.position.set(0, 3, -7)
    camera.lookAt(0, 2.35, 0)
    const previous = r.getRenderTarget()
    const target = new T.WebGLRenderTarget(8, 8, {type:T.HalfFloatType})
    const hidden: T.Object3D[] = [], culled: T.Object3D[] = []
    const shadows = this.graphics.liveShadows
    r.shadowMap.enabled = this.sun.castShadow = shadows
    if (this.sun.position.lengthSq() < 1) this.sun.position.copy(sunDirection).multiplyScalar(38)
    r.shadowMap.needsUpdate = true
    const all = roots.includes(this.scene)
    if (all && this.warmModels) this.scene.add(this.warmModels)
    try {
      // Graybox can render straight to the canvas or use hit/dash blur.
      if (!this.assets) {
        r.setRenderTarget(null)
        for (const root of roots) r.compile(root, camera, this.scene)
      }
      r.setRenderTarget(target)
      for (const root of roots) {
        root.traverse(object => {
          if (!object.visible) { hidden.push(object); object.visible = true }
          if (object.frustumCulled) { culled.push(object); object.frustumCulled = false }
        })
        r.compile(root, camera, this.scene)
      }
      if (all) this.destruction?.compileShards(r, camera, this.scene)
      r.render(this.scene, camera)
      if (all) SoldierShadows.active?.warm(r)
      if (post) this.blur.warm(r, target)
      r.getContext().finish()
      if (all) this.shaderTier = this.graphics.effective
    } catch (error) {
      console.warn('전투 렌더링 예열을 완료하지 못했습니다.',error)
    } finally {
      for (const object of hidden) object.visible = false
      for (const object of culled) object.frustumCulled = true
      r.setRenderTarget(previous)
      target.dispose()
      if (all) this.warmModels?.removeFromParent()
      r.shadowMap.needsUpdate = true
    }
  }
  get regionId() {return this.region}
  get regionReady() {return !this.travel}
  private swapLight(id:number){
    const base=id===1,climate=atmospheres[id]
    this.scene.fog=new T.FogExp2(base?0x929eaf:climate.fog,base?.0068:climate.density)
    this.scene.environmentIntensity=base?.47:climate.env
    if(base)this.ambient.color.setRGB(.30,.44,.68)
    else this.ambient.color.setHex(climate.ambient)
    this.ambient.intensity=base?.86:climate.fill
    if(base)this.sun.color.copy(sunColor)
    else this.sun.color.setHex(climate.sun)
    this.sun.intensity=base?sunStrength:climate.strength
    if(this.fortShadow)this.fortShadow.value=Number(base)
    this.frontier.visible=base
    this.air?.setActive(base)
    if(this.assets)this.assets.court.visible=base
    this.renderer.shadowMap.needsUpdate=true
  }
  enterRegion(id:number) {
    if(id===this.region)return
    this.region=id
    for(const [i,pos] of stagePillars(id).entries()){
      const root=this.court.columns[i]
      root.position.set(pos.x,0,pos.z)
      root.updateMatrix()
      const stump=this.columnArt[i]?.stump
      if(stump)stump.position.copy(root.position)
    }
    if(!this.assets)return
    const overlay=document.querySelector<HTMLElement>('#art-loading')!
    const bar=overlay.querySelector('progress')!
    this.land?.dispose()
    this.land=undefined
    this.garden?.select(id)
    void this.revetment?.select(id)
    const beasts=this.spirits.select(id)
    this.swapLight(id)
    const sky=this.skies.select(id).catch(err=>console.warn('전장 원경을 불러오지 못했습니다.',err))
    this.travel=id!==1
    overlay.hidden=!this.travel
    if(!this.travel)return
    bar.value=.04
    overlay.style.backgroundPosition='center,center,'+((id-1)%2*100)+'% '+(Math.floor((id-1)/2)*100)+'%'
    const territory=this.land=new Landscape(id,this.skies,n=>{if(this.region===id)bar.value=n})
    void Promise.all([sky,territory.ready,beasts]).then(()=>{
      if(territory!==this.land)return
      this.scene.add(territory.root)
      territory.root.updateMatrixWorld(true)
      this.renderer.shadowMap.needsUpdate=true
    }).catch(error=>{
      if(territory!==this.land)return
      this.swapLight(1)
      console.warn('전장 로드 실패',error)
    }).finally(()=>{
      if(territory!==this.land)return
      this.travel=false
      overlay.hidden=true
    })
  }
  resetColumns() {
    for (const [i,art] of this.columnArt.entries()) {
      art.phase = -1
      art.rising = -Infinity
      art.stump.visible = false
      art.stump.removeFromParent()
      const root = this.court.columns[i]
      root.position.y = 0
      root.updateMatrix()
      this.columnShadowsDirty = true
    }
  }
  private batchColumnShadows() {
    // All intact shafts share geometry. Keep their exact depth silhouettes in
    // one instanced draw per primitive, separate from the regular color pass.
    const groups = new Map<T.BufferGeometry,T.Mesh[]>()
    for (const root of this.court.columns) root.children[0].traverse(object=>{
      if (!(object instanceof T.Mesh) || !object.castShadow) return
      object.castShadow = false
      if (!object.geometry.boundingSphere) object.geometry.computeBoundingSphere()
      const sources = groups.get(object.geometry)
      if (sources) sources.push(object)
      else groups.set(object.geometry,[object])
    })
    this.sun.shadow.camera.layers.enable(columnShadowLayer)
    this.columnShadows = [...groups.values()].map(sources=>{
      const batch = new T.InstancedMesh(sources[0].geometry,sources[0].material,sources.length)
      batch.castShadow = true
      batch.frustumCulled = false
      batch.matrixAutoUpdate = false
      batch.layers.set(columnShadowLayer)
      batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
      this.scene.add(batch)
      return {batch,sources,drawn:[]}
    })
    this.columnShadowsDirty = true
  }
  private updateColumnShadows() {
    this.sun.shadow.updateMatrices(this.sun)
    const frustum = this.sun.shadow.getFrustum()
    for (const {batch,sources,drawn} of this.columnShadows) {
      let dirty = this.columnShadowsDirty
      batch.count = 0
      for (const source of sources) {
        let root: T.Object3D | null = source
        while (root && root !== this.scene && root.visible) root = root.parent
        if (root !== this.scene) continue
        this.columnShadowBounds.copy(source.geometry.boundingSphere!).applyMatrix4(source.matrixWorld)
        if (!frustum.intersectsSphere(this.columnShadowBounds)) continue
        const i = batch.count++
        if (this.columnShadowsDirty || drawn[i] !== source) {
          batch.setMatrixAt(i,source.matrixWorld)
          drawn[i] = source
          dirty = true
        }
      }
      drawn.length = batch.count
      batch.visible = batch.count > 0
      if (dirty) uploadUsed(batch.instanceMatrix,batch.count)
    }
    this.columnShadowsDirty = false
  }
  columnVisuals() {
    return this.columnArt.map(({phase,stump},i)=>({phase,stump:stump.visible,y:this.court.columns[i].position.y}))
  }
  updateColumns(columns: Game['columns'], tick: number, repaired: (pos: Vec)=>void) {
    let changed = false
    for (let i=0;i<this.court.columns.length;i++) {
      const root = this.court.columns[i], column = columns[i]
      const phase = column ? pillarStage(column.hp) : 3
      const art = this.columnArt[i]
      if (!art) {
        changed ||= root.visible !== (phase !== 3)
        root.visible = phase !== 3
        continue
      }
      if (art.phase !== phase) {
        if (phase === 0 && art.phase > 0 && column) {
          if (art.phase === 3) art.rising = tick
          repaired(column.pos)
        }
        art.phase = phase
        root.visible = phase !== 3
        art.states[art.mounted]?.removeFromParent()
        art.stump.removeFromParent()
        art.mounted = phase
        const model = art.states[phase]
        if (model) {
          model.visible = true
          root.add(model)
        }
        art.stump.visible = phase === 3 && !!column
        if (art.stump.visible) this.scene.add(art.stump)
        changed = true
      }
      if (art.rising > -Infinity) {
        const age = tick-art.rising
        const height = 5.24*(T.MathUtils.smoothstep(age,0,23)-1)
        if (root.position.y !== height) {
          root.position.y = height
          root.updateMatrix()
          changed = true
        }
        if (age >= 23) art.rising = -Infinity
      }
    }
    if (changed) {
      this.columnShadowsDirty = true
      this.renderer.shadowMap.needsUpdate = true
    }
  }
  trackShadowCaster(root: T.Object3D) {
    const meshes: { mesh: T.Object3D; world: T.Matrix4 }[] = []
    root.traverse((mesh) => {
      if (mesh.castShadow || mesh instanceof T.Bone) meshes.push({ mesh, world: new T.Matrix4() })
    })
    this.shadowCasters.push({ root, visible: false, meshes })
    this.renderer.shadowMap.needsUpdate = true
  }
  private updateShadowMap() {
    if (!this.renderer.shadowMap.enabled) return
    // Keep simulation-rate shadows on medium and half-rate on low, even on an
    // uncapped display. Carry prop/instancing invalidations to the next update.
    if (this.assets && this.quality !== 'high') {
      const now = performance.now()
      this.pendingShadow ||= this.renderer.shadowMap.needsUpdate
      if (this.sun.shadow.map && now-this.lastShadowCheck < (this.quality === 'low' ? 32 : 16)) {
        this.renderer.shadowMap.needsUpdate = false
        return
      }
      this.lastShadowCheck = now
      this.renderer.shadowMap.needsUpdate = this.pendingShadow
      this.pendingShadow = false
    }
    // Three has already updated world transforms. A static light and identical
    // caster transforms produce the same depth map, even when the camera moves.
    let dirty =
      !this.shadowLight.equals(this.sun.position) || !this.shadowTarget.equals(this.sun.target.position)
    if (this.columnShadows.length && (dirty || this.columnShadowsDirty)) this.updateColumnShadows()
    if (dirty) {
      this.shadowLight.copy(this.sun.position)
      this.shadowTarget.copy(this.sun.target.position)
    }
    for (const caster of this.shadowCasters) {
      if (caster.visible !== caster.root.visible) {
        caster.visible = caster.root.visible
        dirty = true
      }
      if (!caster.visible) continue
      for (const { mesh, world } of caster.meshes) {
        if (mesh.matrixWorld.equals(world)) continue
        world.copy(mesh.matrixWorld)
        dirty = true
      }
    }
    if (dirty) this.renderer.shadowMap.needsUpdate = true
  }
  frame(
    dt: number, title: boolean, shake: number, zoom: number,
    subject: T.Vector3 | undefined, bosses: readonly Boss[],
    blur: number, blurMode: BlurMode, blurYaw: number, fx?: CombatFx,
  ) {
    this.fitView()
    const p = this.hero.root.position
    if (title) {
      // Frame the eyes on the right third without stretching the silhouette on wide screens.
      const aspect = this.camera.aspect, portrait = aspect <= 1
      const offset = portrait ? 0 : Math.min(1.8, .417 * aspect)
      this.camera.position.set(.24 + offset, 1.09, portrait ? -2.56 : -2.63)
      this.camera.lookAt(offset, portrait ? .99 : 1.16, .05)
    } else {
      this.target.copy(subject ?? p)
      this.target.y += subject ? 1.08 : this.chase.lift
      // Shift the entire rig along camera-right. Moving the eye alone would recenter the player.
      if (!subject) {
        this.target.x -= Math.cos(this.yaw)*this.chase.offset
        this.target.z += Math.sin(this.yaw)*this.chase.offset
      }
      if (this.intro !== Boolean(subject) || this.focus.distanceToSquared(this.target)>3.24) this.focus.copy(this.target)
      else this.focus.lerp(this.target, 1 - Math.exp(-(subject?13:this.chase.follow)*dt))
      this.intro = Boolean(subject)
      const beastIntro=subject && bosses.some(b=>b.intro && b.type==='behemoth')
      const pitch = ((subject?9:this.pitch+this.chase.pitchOffset) * Math.PI) / 180,
        d = subject ? (bosses.length>1?12:beastIntro?7.6:bosses[0]?.type==='breaker'?8.7:5.4) : this.chase.range,
        shoulder = subject ? 0.52 : 0
      const yaw = subject ? Math.atan2(subject.x - p.x, subject.z - p.z) + (beastIntro ? .87 : .46) : this.yaw
      this.camera.position.copy(this.focus)
      this.camera.position.x += -Math.sin(yaw) * Math.cos(pitch) * d - shoulder * Math.cos(yaw)
      this.camera.position.z += -Math.cos(yaw) * Math.cos(pitch) * d + shoulder * Math.sin(yaw)
      this.camera.position.y += Math.sin(pitch) * d
      if (!subject) {
        const recoil=this.chase.kick
        this.camera.position.y=Math.max(.44,this.camera.position.y-.06*recoil)
        this.camera.position.x-=Math.sin(yaw)*.14*recoil
        this.camera.position.z-=Math.cos(yaw)*.14*recoil
      }
      this.camera.position.x += Math.sin(performance.now() * 0.089) * shake
      this.camera.position.y += Math.cos(performance.now() * 0.073) * shake * 0.6
      this.sight.subVectors(this.camera.position, this.focus)
      const length = this.sight.length()
      this.sight.normalize()
      let clearance = length
      const avoid = (x: number, y: number, z: number, r: number) => {
        this.obstacle.set(x, y, z).sub(this.focus)
        const along = this.obstacle.dot(this.sight)
        if (along < 0 || along > length + r) return
        const side = this.closest.copy(this.sight).multiplyScalar(along).distanceToSquared(this.obstacle)
        if (side < r * r)
          clearance = Math.min(clearance, Math.max(1.3, along - Math.sqrt(r * r - side) - 0.15))
      }
      for (const c of this.court.columns)
        if (c.visible) for (const y of [1, 2.5, 4.1, 5]) avoid(c.position.x, y, c.position.z, 1.2)
      if (!subject) for (const boss of bosses) {
        const bottom = boss.height + boss.elevation
        for (const body of boss.bodies()) {
          avoid(body.pos.x, bottom + boss.stats.height * 0.42, body.pos.z, body.radius * 1.45)
          avoid(body.pos.x, bottom + boss.stats.height * 0.8, body.pos.z, body.radius)
        }
      }
      if(!subject) clearance=this.chase.clearance(clearance,dt)
      this.camera.position.copy(this.focus).addScaledVector(this.sight, clearance)
      const edge = Math.hypot(this.camera.position.x, this.camera.position.z)
      if (edge > 43.4) {
        this.camera.position.x *= 43.4 / edge
        this.camera.position.z *= 43.4 / edge
      }
      this.camera.lookAt(this.focus)
      if(!subject) this.camera.rotateZ(this.chase.lean)
    }
    const fov = title ? 35 : subject ? 54 : this.chase.fov - zoom*.36
    if (this.camera.fov !== fov) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
    const ratio = title && this.graphics.effective !== 'low' && this.viewWidth < 1800
      ? Math.min(Math.max(devicePixelRatio,1.5),this.graphics.pixelRatioLimit)
      : Math.min(devicePixelRatio, this.graphics.pixelRatioLimit)
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio)
    if (this.shaderTier !== this.graphics.effective) this.warmScene([this.scene], this.shaderTier === undefined)
    if (this.assets) {
      const quality = this.graphics.effective
      if (this.quality !== quality) {
        this.quality = quality
        this.assets.softShadows.value = quality === 'high'
        const size = quality === 'high' ? 1536 : quality === 'medium' ? 1024 : 512
        this.sun.shadow.mapSize.set(size,size)
        this.sun.shadow.map?.dispose()
        this.sun.shadow.map = null
        this.renderer.shadowMap.needsUpdate = true
      }
      this.weather?.update(dt,this.camera,this.region,this.act,quality,this.particles)
      this.standards?.update(dt,this.region,this.court.columns)
      if(this.region===1)this.air?.update(dt,p,quality)
      this.garden?.step(dt,p)
      this.land?.update(dt,p,this.act)
      this.sun.position.copy(p).addScaledVector(sunDirection,38)
    } else this.sun.position.set(p.x + 12, 22, p.z - 8)
    this.sun.target.position.copy(p)
    if (this.reviewCamera) {
      this.camera.position.fromArray(this.reviewCamera.pos)
      this.camera.quaternion.fromArray(this.reviewCamera.quat)
      this.camera.fov = this.reviewCamera.fov
      this.camera.updateProjectionMatrix()
      this.camera.updateMatrixWorld()
    }
    this.revetment?.step(dt,this.camera,this.quality==='low')
    this.miniLabels.layout(this.camera)
    this.renderer.info.reset()
    this.renderer.info.autoReset = false
    if (this.assets) SoldierShadows.active?.render(this.renderer)
    this.blur.render(this.renderer, this.scene, this.camera, blur, blurMode, blurYaw, this.quality, fx, title&&!this.reviewCamera)
  }
}
