import { offset, vec } from '../core/math'

export const pillars = Array.from({ length: 10 }, (_, i) =>
  offset(vec(), (i * Math.PI) / 5 + 0.17, i % 2 ? 23 : 14),
)
const arcade = [-26,-13,0,13,26].flatMap(z=>[-1,1].map(side=>vec(side*10.2,z)))
const ridge = [[-20,20],[1,25],[23,16],[12,10],[-9,8],[-28,-2],[27,-6],[10,-11],[-12,-17],[-1,-29]]
  .map(([x,z])=>vec(x,z))
const forges = [11.6,26.2].flatMap((r,j)=>Array.from({length:5},(_,k)=>
  offset(vec(),(k*2+1+j)*Math.PI/5,r)))
const layouts = [pillars, arcade, ridge, forges]
export const stagePillars=(id:number)=>layouts[id-1]??pillars
