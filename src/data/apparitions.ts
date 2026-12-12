import type { EnemyAttack, EnemyDefinition } from './enemies'

export type Spirit = 1 | 2 | 3 | 4
/** Same region index as the terrain and texture atlas. */
function spirit(name:string, hint:string, tint:number, hp:number, speed:number, radius:number, attack?:EnemyAttack) {
  const def:EnemyDefinition={
    role:'normal', weight:0, movement:{kind:'chase'}, traits:[], drop:'throwerDrop',
    stats:{hp,speed,radius,xp:attack?5:24,score:attack?45:240,poise:0,groggy:0},
    attacks:attack?[attack]:[],
  }
  return {name,hint,tint,def}
}
const ring=(reach:number)=>({shape:'circle' as const, reach, width:0, angle:360})
export const spirits={
  1:spirit('금빛 풍뎅이','첫째·둘째 보스 뒤에 나타난다. 도망치기 전 잡으면 영웅 이상 장비를 준다.',0xffbf32,395,3.8,.54),
  2:spirit('급류 아귀','물살을 타고 직진한다. 옆으로 피하면 뒤에 있는 병사들도 휩쓸린다.',0x36efdf,215,4.35,.52,{
    wind:43, active:22, cool:104, grade:'medium', damage:68, reach:7.4, push:1.65,
    area:{shape:'box',reach:9,width:1.28,angle:0}, charge:{speed:24.5,lock:26,stun:64},
  }),
  3:spirit('서리 송곳니','착지점을 먼저 노린다. 도약을 끊거나 원 밖으로 빠져 한기를 피하자.',0x84dfff,188,4.6,.5,{
    wind:49, active:1, cool:110, grade:'weak', damage:53, reach:7.8, area:ring(1.86),
  }),
  4:spirit('용광로 원혼','기폭을 강타로 끊거나 병사들을 폭발에 휘말리게 하자.',0xff6624,245,5.15,.5,{
    wind:61, active:1, cool:155, grade:'medium', damage:93, reach:2.35, area:ring(3.15),
  }),
} as const
export const flightTicks=17
