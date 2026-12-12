import * as T from 'three'
import { isAttack } from '../data/moves'
import type { Pose } from './model'
import { bladeTiming, drive } from '../combat/greatsword'

// Height is relative to the shoulder line. Grip position, arc, blade roll, sternum twist,
// forward inclination and pelvic turn are independent tracks on the same combat clock.
type Key = [number, number,number,number, number,number,number, number,number,number]
const carry:Key=[0,-.133,-.21,.26,-131,48,18,-24,4,-14]
const ready:Key=[0,-.13,-.23,.3,-116,41,16,-26,8,-14]
const settle:Key=[1,...carry.slice(1)] as Key
const right:Key=[0,-.25,-.27,.19,-124,-18,12,-61,15,-25]
const left:Key=[0,.21,-.24,.23,105,11,-11,56,12,21]
const high:Key=[0,.155,.172,.25,140,68,-34,51,-9,20]
const fall:Key=[0,-.145,-.33,.33,-52,-24,54,-39,32,-22]
const at=(t:number,k:Key):Key=>[t,k[1],k[2],k[3],k[4],k[5],k[6],k[7],k[8],k[9]]
// Times 0–1 gather momentum, 1–2 cut through the contact arc, 2–3 follow through.
const keys:Record<string,Key[]>={
  light1:[ready,at(.68,right),[1,-.17,-.22,.32,-65,-11,9,-32,14,-17],
    [1.39,.025,-.147,.49,5,4,10,6,13,0],at(2,left),at(2.5,left),at(3,carry)],
  light2:[left,[.72,.22,-.14,.22,127,22,-16,62,8,29],[1,.19,-.14,.37,69,12,-14,37,12,18],
    [1.42,-.01,-.2,.48,-10,-4,-16,-8,15,-1],at(2,right),at(2.48,right),at(3,carry)],
  light3:[right,[.66,-.189,.05,.21,-146,48,24,-54,2,-21],[1,-.12,.016,.31,-86,31,26,-42,5,-19],
    [1.5,.036,-.22,.47,9,0,32,11,14,4],[2,.18,-.34,.24,102,-18,22,56,20,27],
    [2.47,.19,-.33,.21,103,-12,15,57,18,23],at(3,carry)],
  light4:[left,at(.73,high),[1,.14,.09,.39,64,57,-54,38,-5,18],
    [1.4,.014,-.17,.48,6,16,-71,0,22,5],at(1.98,fall),at(2.36,fall),at(3,carry)],
  heavy1:[ready,[.39,-.192,-.23,.2,-134,-7,-6,-47,11,-21],
    [.72,-.244,-.314,.15,-151,-21,24,-72,22,-34],
    [1,-.216,-.277,.298,-91,-22,29,-51,21,-17],
    [1.34,-.054,-.172,.46,-13,-9,37,-9,14,-3],
    [1.68,.144,-.01,.397,61,20,35,31,3,13],
    [2,.193,.066,.246,110,48,16,58,0,24],at(2.4,high),at(3,carry)],
  heavy2:[[0,.19,.054,.26,108,48,16,52,2,22],
    [.36,.15,.14,.25,131,56,0,64,-8,29],
    [.76,.097,.269,.19,158,67,-52,61,-15,32],
    [1,.081,.205,.335,78,64,-68,42,-6,20],
    [1.36,.043,-.12,.481,12,13,-68,8,17,6],
    [1.58,-.051,-.298,.416,-12,-24,-73,-16,32,-10],
    [1.84,-.108,-.331,.336,-28,-29,-67,-30,38,-18],
    [2.2,-.148,-.327,.335,-45,-27,-59,-38,33,-25],
    [2.57,-.202,-.293,.23,-93,2,-23,-54,23,-26],at(3,carry)],
  spinFinish:[right,[.8,-.25,-.27,.1,-153,9,2,-73,20,-45],
    [1,-.223,-.185,.271,-119,7,3,-67,15,-32],
    [1.34,.006,-.137,.462,-2,-4,4,5,13,1],
    [1.68,.234,-.227,.156,119,-13,7,73,18,48],
    [2,-.008,-.24,-.35,211,-3,5,203,22,194],
    [2.4,-.21,-.15,.255,262,25,17,315,13,333],[3,-.13,-.21,.26,229,48,18,336,4,346]],
  fury:[right,[.78,-.19,-.26,.15,-135,-8,15,-66,24,-30],
    [1,-.2,-.2,.22,-95,-4,3,-51,26,-22],
    [1.42,-.06,-.207,.44,-21,9,14,-21,18,-8],
    [1.85,.185,-.18,.275,103,14,-8,55,16,20],at(2.26,left),at(3,carry)],
  roll:[ready,[.35,-.175,-.21,.153,-151,13,12,-58,34,-27],
    [.93,-.166,-.31,.125,-153,-8,23,-69,43,-33],
    [1.72,-.166,-.279,.134,-141,-16,21,-57,39,-28],
    [2.24,-.19,-.26,.168,-132,-8,15,-48,19,-23],at(3,carry)],
}
const rad=Math.PI/180
const X=new T.Vector3(1,0,0),up=new T.Vector3(0,1,0),forward=new T.Vector3(0,0,1)
const vec=()=>new T.Vector3()
const quat=()=>new T.Quaternion()
const toUnit=(n:number)=>Math.max(0,Math.min(1,n))

function sample(out:Key,track:Key[],t:number) {
  const i=track.findIndex(k=>k[0]>=t)
  if(i<1)return Object.assign(out,i===0?track[0]:track[track.length-1])
  const a=track[i-1],b=track[i],u=toUnit((t-a[0])/(b[0]-a[0]))
  const s=u*.63+u*u*(3-2*u)*.37
  for(let k=1;k<10;k++)out[k]=a[k]+(b[k]-a[k])*s
  return out
}

class Arm {
  readonly upper:T.Object3D
  readonly lower:T.Object3D
  readonly wrist:T.Object3D
  readonly shoulder=vec()
  readonly grip=vec()
  readonly contact=vec()
  readonly hand=quat()
  readonly turnA=quat()
  readonly turnB=quat()
  readonly l1:number
  readonly l2:number
  readonly fingers:{bone:T.Object3D;rest:T.Quaternion;angle:number}[]=[]
  constructor(node:(k:string)=>T.Object3D,readonly side:1|-1) {
    const name='J_Bip_'+(side===1?'L':'R')+'_'
    this.upper=node(name+'UpperArm')
    this.lower=node(name+'LowerArm')
    this.wrist=node(name+'Hand')
    this.l1=this.lower.position.length()
    this.l2=this.wrist.position.length()
    const axis=X.clone().multiplyScalar(-side)
    this.turnA.setFromUnitVectors(this.lower.position.clone().normalize(),axis)
    this.turnB.setFromUnitVectors(this.wrist.position.clone().normalize(),axis)
    this.wrist.traverse(o=>{
      if(/(Little|Ring|Middle|Index)[123]$/.test(o.name))
        this.fingers.push({bone:o,rest:o.quaternion.clone(),angle:side*[0,.78,1.35,.86][Number(o.name.slice(-1))]})
    })
  }
}

export class GemMotion {
  private readonly torso:T.Object3D
  private readonly upperChest:T.Object3D
  private readonly neck:T.Object3D
  private readonly head:T.Object3D
  private readonly pelvis:T.Object3D
  private readonly arms:Arm[]
  private readonly blade:T.Object3D
  private readonly legs:T.Object3D[]
  private readonly skirt:{bone:T.Object3D;side:number;front:number}[]=[]
  private readonly tails:{bone:T.Object3D;side:number;amount:number}[]=[]
  private readonly inverse=new T.Matrix4()
  private readonly space=quat()
  private readonly axis=vec()
  private readonly center=vec()
  private readonly direction=vec()
  private readonly pole=vec()
  private readonly elbow=vec()
  private readonly x=vec()
  private readonly y=vec()
  private readonly z=vec()
  private readonly q=quat()
  private readonly world=quat()
  private readonly rot=new T.Euler(0,0,0,'YXZ')
  private readonly triad=new T.Matrix4()
  private readonly origin:Key=[...carry]
  private readonly frame:Key=[...carry]
  private last=''
  private since=-100
  private lastTime=-100
  constructor(private root:T.Object3D){
    const node=(s:string)=>root.getObjectByName(s)!
    this.blade=node('Astral')
    this.torso=node('J_Bip_C_Chest')
    this.neck=node('J_Bip_C_Neck')
    this.head=node('J_Bip_C_Head')
    this.upperChest=node('J_Bip_C_UpperChest')
    this.pelvis=node('J_Bip_C_Hips')
    this.arms=[new Arm(node,1),new Arm(node,-1)]
    this.legs=[node('J_Bip_L_UpperLeg'),node('J_Bip_R_UpperLeg')]
    root.traverse(bone=>{
      if(/^J_Sec_Skirt_\d+_1$/.test(bone.name)){
        const angle=Number(bone.name.split('_')[3])*Math.PI/12
        this.skirt.push({bone,side:Math.sin(angle),front:Math.cos(angle)})
      }
      if(/^J_Sec_Hair_[LR]_\d$/.test(bone.name))
        this.tails.push({bone,side:bone.name.includes('_L_')?1:-1,amount:bone.name.endsWith('_1')?1:.55})
    })
  }
  private orient(bone:T.Object3D,relative:T.Quaternion) {
    this.world.setFromRotationMatrix(this.triad.extractRotation(bone.parent!.matrixWorld))
    bone.quaternion.copy(this.world.invert()).multiply(this.space).multiply(relative)
    bone.updateWorldMatrix(false,false)
  }
  private armBone(bone:T.Object3D,from:T.Vector3,to:T.Vector3,side:number,adjust:T.Quaternion) {
    this.x.subVectors(to,from).normalize().multiplyScalar(-side)
    this.y.copy(this.pole).addScaledVector(this.x,-this.x.dot(this.pole)).normalize()
    this.z.crossVectors(this.x,this.y)
    this.q.setFromRotationMatrix(this.triad.makeBasis(this.x,this.y,this.z)).multiply(adjust)
    this.orient(bone,this.q)
  }
  private solve(arm:Arm) {
    const {l1,l2,side,shoulder,contact}=arm
    this.direction.subVectors(contact,shoulder)
    const d=T.MathUtils.clamp(this.direction.length(),Math.abs(l1-l2)+.001,l1+l2-.0001)
    this.direction.normalize()
    const foot=(l1*l1-l2*l2+d*d)/(2*d)
    this.pole.set(side*.82,-1,-.41)
    this.pole.addScaledVector(this.direction,-this.pole.dot(this.direction)).normalize()
    this.elbow.copy(shoulder).addScaledVector(this.direction,foot)
      .addScaledVector(this.pole,Math.sqrt(Math.max(0,l1*l1-foot*foot)))
    this.armBone(arm.upper,shoulder,this.elbow,side,arm.turnA)
    this.armBone(arm.lower,this.elbow,contact,side,arm.turnB)
    this.orient(arm.wrist,arm.hand)
    for (const f of arm.fingers) {
      f.bone.quaternion.copy(f.rest)
      f.bone.rotateZ(f.angle)
    }
  }
  private cloth(p:Pose,time:number,turn:number,load:number) {
    const run=p.moving||p.action==='roll'?1:.18,beat=Math.sin(time*.24)
    this.direction.copy(up).applyQuaternion(this.legs[0].quaternion)
    const a=Math.atan2(this.direction.z,this.direction.y)-.13
    this.direction.copy(up).applyQuaternion(this.legs[1].quaternion)
    const b=Math.atan2(this.direction.z,this.direction.y)-.13
    for(const {bone,side,front} of this.skirt){
      const arc=(a+b)*.5+(a-b)*.5*T.MathUtils.clamp(side*2.7,-1,1)
      const lift=Math.max(a,b)*Math.max(0,front)*.86
      const step=front>0?Math.max(lift,arc):Math.min(0,arc)
      const swing=step*(.92-.07*Math.abs(side))
      bone.rotateX(-T.MathUtils.clamp(swing+front*(.108+.078*load)-run*.02,-1.1,1.57))
      bone.rotateZ(-side*(.132+.095*load+run*.061)+turn*.06)
    }
    for(const {bone,side,amount} of this.tails){
      bone.rotateX((.05+.18*run+.082*load+.046*beat)*amount)
      bone.rotateZ((.14*turn-side*(.038*beat+.075*load))*amount)
    }
  }
  pose(p:Pose,time:number,turn:number) {
    const {action,age}=p
    if(this.last!==action||time<this.lastTime-1) {
      Object.assign(this.origin,this.frame)
      this.since=this.last && time>=this.lastTime?time:time-10
      this.last=action
    }
    this.lastTime=time
    const stowed=!!p.carrying||action==='lift'||action==='drink'||action==='toss'||action==='slam'
    const disabled=p.deathAge!==undefined||action==='down'||action==='flinch'
    this.blade.visible=!stowed
    const sweep=isAttack(action)
    const running=action==='walk'||action==='dash'
    let phase=0
    if(sweep) {
      const m=bladeTiming(action)
      const contact=action==='heavy2'?1.43:action==='fury'?1:1.31
      phase=age<m.wind?contact*age/m.wind:age<m.wind+m.active?contact+(2-contact)*(age-m.wind)/m.active:
        2+(age-m.wind-m.active)/m.recovery
    }else if(action==='roll') phase=age*3/drive.duration
    const f=this.frame
    if(keys[action])sample(f,keys[action],phase)
    else {
      Object.assign(f,settle)
      const bob=Math.sin(time*(running?.39:.076))
      if(running) {
        f[1]=-.164; f[2]=-.26+bob*.012;f[3]=.244;f[4]=-146;f[5]=12+5*bob;f[6]=34;f[7]=-33;f[8]=23
      }else{
        f[2]+=bob*.009
        f[5]+=bob*1.7
      }
    }
    const fade=toUnit((time-this.since)*Math.max(1,p.rate??1)/(action==='roll'?2.5:4.5))
    if(fade<1)for(let k=1;k<10;k++){
      let diff=f[k]-this.origin[k]
      if(k===4||k===7||k===9)diff=T.MathUtils.euclideanModulo(diff+180,360)-180
      f[k]=this.origin[k]+diff*fade
    }
    const load=sweep?Math.sin(toUnit(phase/3)*Math.PI):0
    this.cloth(p,time,turn,load)
    if(stowed)return
    this.root.updateWorldMatrix(true,false)
    this.inverse.copy(this.root.matrixWorld).invert()
    this.space.setFromRotationMatrix(this.triad.extractRotation(this.root.matrixWorld))
    if(disabled) {
      this.arms[1].wrist.updateWorldMatrix(true,false)
      this.blade.position.setFromMatrixPosition(this.arms[1].wrist.matrixWorld).applyMatrix4(this.inverse)
      this.blade.quaternion.setFromEuler(this.rot.set(-.15,.1,1.5))
      return
    }
    this.pelvis.updateWorldMatrix(true,false)
    if(!running&&action!=='roll'){
      this.rot.setFromQuaternion(this.q.copy(this.pelvis.quaternion),'YXZ')
      this.rot.y=f[9]*rad
      this.pelvis.quaternion.setFromEuler(this.rot)
      this.pelvis.updateWorldMatrix(false,false)
    }
    this.torso.parent!.updateWorldMatrix(true,false)
    this.q.setFromEuler(this.rot.set(-f[8]*rad,Math.PI+f[7]*rad,-.08*Math.sin(f[7]*rad),'YXZ'))
    if(action==='roll') this.q.premultiply(this.world.setFromAxisAngle(X,.45*Math.sin(phase*Math.PI/3)))
    this.orient(this.torso,this.q)
    this.q.setFromEuler(this.rot.set(-f[8]*rad,Math.PI+f[7]*rad,-.12*Math.sin(f[7]*rad),'YXZ'))
    if(action==='roll') this.q.premultiply(this.world.setFromAxisAngle(X,.45*Math.sin(phase*Math.PI/3)))
    this.orient(this.upperChest,this.q)
    this.q.setFromEuler(this.rot.set(-.02-f[8]*rad*.24,Math.PI+f[7]*rad*(action==='spinFinish'?1:.28),.018,'YXZ'))
    this.orient(this.neck,this.q)
    this.q.setFromEuler(this.rot.set(-.015-f[8]*rad*.24,Math.PI+f[7]*rad*(action==='spinFinish'?1:.21),.012,'YXZ'))
    this.orient(this.head,this.q)
    const yaw=f[4]*rad,elev=f[5]*rad
    this.axis.set(Math.sin(yaw)*Math.cos(elev),Math.sin(elev),Math.cos(yaw)*Math.cos(elev))
    this.center.set(f[1],f[2],f[3])
    for(const arm of this.arms){
      arm.upper.updateWorldMatrix(true,false)
      arm.shoulder.setFromMatrixPosition(arm.upper.matrixWorld).applyMatrix4(this.inverse)
      this.center.addScaledVector(arm.shoulder,.5)
    }
    for (const arm of this.arms) {
      const side=arm.side
      this.z.copy(this.axis).negate()
      this.direction.subVectors(this.center,arm.shoulder).addScaledVector(forward,.11)
      this.direction.x-=side*.047
      this.direction.y-=.025
      this.x.copy(this.direction).addScaledVector(this.axis,-this.direction.dot(this.axis))
      if(this.x.lengthSq()<.001)this.x.crossVectors(this.axis,up)
      this.x.normalize().multiplyScalar(-side)
      this.y.crossVectors(this.z,this.x)
      arm.hand.setFromRotationMatrix(this.triad.makeBasis(this.x,this.y,this.z))
      arm.grip.copy(this.axis).multiplyScalar(-side*.088).addScaledVector(this.x,side*.067).addScaledVector(this.y,.026)
    }
    // Project the grip into the intersection of both arms' reach spheres, never stretching a bone.
    for(let pass=0;pass<4;pass++)for(const arm of this.arms) {
      this.direction.copy(this.center).add(arm.grip).sub(arm.shoulder)
      const length=this.direction.length(),limit=arm.l1+arm.l2-.005
      if(length>limit)this.center.addScaledVector(this.direction,limit/length-1)
    }
    for(const arm of this.arms){
      arm.contact.copy(this.center).add(arm.grip)
      this.solve(arm)
    }
    this.z.set(-Math.sin(yaw)*Math.sin(elev),Math.cos(elev),-Math.cos(yaw)*Math.sin(elev)).applyAxisAngle(this.axis,f[6]*rad)
    this.x.crossVectors(this.axis,this.z)
    this.blade.position.copy(this.center)
    this.blade.quaternion.setFromRotationMatrix(this.triad.makeBasis(this.x,this.axis,this.z))
  }
}
