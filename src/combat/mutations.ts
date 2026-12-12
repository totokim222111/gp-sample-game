import { Random, distance, offset } from '../core/math'
import type { Game } from '../core/game'
import { Enemy } from '../entities/enemy'
import { enemies } from '../data/enemies'
import { slide } from '../world/obstacles'
import { tuning } from '../data/tuning'

export const mutations = {
  iron: { name: '강인', color: 0xe4b66c, tip: '체력 3배. 밀리지 않으니 강타로 제압하세요.' },
  swift: { name: '신속', color: 0x57d9fa, tip: '이동과 공격이 40% 빠릅니다. 짧은 예고를 보자마자 피하세요.' },
  blast: { name: '폭발', color: 0xff703c, tip: '처치 2초 뒤 반경 3m에 폭발합니다. 적들 사이로 날려 보내세요.' },
  ward: { name: '수호', color: 0x91a3ff, tip: '주변 6m의 동료가 받는 피해를 절반으로 줄입니다. 먼저 처치하세요.' },
  mend: { name: '재생', color: 0x54e69f, tip: '3초간 피해를 받지 않으면 초당 체력 10%를 회복합니다.' },
  split: { name: '분열', color: 0xe892ff, tip: '쓰러지면 작은 병사 둘로 갈라집니다. 회전 베기로 마무리하세요.' },
} as const
export type Mutation = keyof typeof mutations
export const mutationKeys = Object.keys(mutations) as Mutation[]
export const mutationNames = (e:Enemy) => e.mutations.map(k=>mutations[k].name).join('·')
export const eliteBlast = { radius:3, damage:115, friendly:360 }

/** Isolated random stream keeps the order of gates, attacks and equipment stable. */
export class MutationCombat {
  private readonly random:Random
  constructor(private g:Game,seed:number){
    this.random = new Random(seed ^ 0x6943fc91)
  }
  roll(e:Enemy) {
    const {rules} = this.g
    if (!rules.eliteChance || e.kind==='mortar' || e.kind==='hound' || e.kind==='boss') return
    if (e.definition?.role === 'mini' ? !rules.miniElite : this.random.next()>=rules.eliteChance) return
    // Powder carriers have a native fuse and cannot have a second one.
    const bag=mutationKeys.filter(k=>k!=='blast'||e.kind!=='powder')
    const count=rules.maxMutations>1 && this.random.next()<.45 ? 2 : 1
    for(let n=0;n<count;n++)this.add(e,bag.splice(Math.floor(this.random.next()*bag.length),1)[0])
  }
  add(e:Enemy,key:Mutation){
    if(e.hasMutation(key) || e.fragment || e.kind==='boss')return
    e.mutations.push(key)
    e.lastWound=this.g.tick
    if (key==='iron') {
      e.maxHp*=3
      e.hp*=3
    }
  }
  prepare() {
    const g=this.g
    if (!g.rules.eliteChance) return
    for(const enemy of g.enemies) enemy.guarded=false
    for(const boss of g.bosses) boss.guarded=false
    for (const e of g.enemies) {
      if (!e.elite || e.hp<=0 || e.fleeing) continue
      if (e.hasMutation('mend') && g.tick-e.lastWound>=180 && e.hp<e.maxHp)
        e.hp=Math.min(e.maxHp,e.hp+e.maxHp/600)
      if (e.hasMutation('ward')) {
        for(const ally of g.grid.near(e.pos,6))
          if(ally!==e && ally.hp>0 && distance(e.pos,ally.pos)<=6) ally.guarded=true
      }
    }
  }
  split(e:Enemy) {
    if(!e.hasMutation('split') || e.fragment || e.bossSummon)return
    const g=this.g
    if(g.act===3 && g.boss)return
    const slots=tuning.director.cap-g.normalEnemies.length
    for(let i=0;i<Math.min(2,slots);i++){
      const stats=enemies.grunt.stats
      const pos=offset(e.pos,e.yaw+(i?1:-1)*Math.PI/2,.69)
      slide(pos,stats.radius*.67,g.standing)
      // Fragments use the basic troop instead of copying mini attacks, summons or mutations.
      const child=new Enemy(g.nextId++,'grunt',pos,stats.hp*g.rules.hp*g.overtimeStrength*.5,stats.radius*.67)
      child.yaw=e.yaw
      child.cool=24
      child.fragment=true
      child.attackNotBefore=g.tick+24
      g.enemies.push(child)
    }
  }
}
