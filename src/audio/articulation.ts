/** Small animation track for the five vowel shapes on the original 3D faces.
 * Audio energy decides mouth opening and pauses. Written vowels provide a
 * timing approximation between voiced frames, independent of game speed. */
export interface Mouth { aa:number; ih:number; ou:number; ee:number; oh:number }
const vowels:Array<keyof Mouth>=['aa','ee','aa','ee','oh','ee','oh','ee','oh','aa','ee',
  'ee','oh','ou','oh','ee','ih','ou','ih','ih','ih']
const fps=60
export class Articulation {
  private poses:Mouth[]=[]
  private value:Mouth={aa:0,ih:0,ou:0,ee:0,oh:0}
  constructor(samples:Float32Array,rate:number,text:string) {
    const sequence=Array.from(text).flatMap(ch=>{
      const i=ch.charCodeAt(0)-0xac00
      return i<0||i>=11172?[]:[vowels[Math.floor(i/28)%21]]
    })
    const length=Math.ceil(samples.length*fps/rate)
    const curve=new Float32Array(length)
    let total=0
    for(let i=0;i<length;i++){
      const lo=Math.max(0,Math.floor((i-1)*rate/fps))
      const hi=Math.min(samples.length,Math.ceil((i+2)*rate/fps))
      let sum=0
      for(let j=lo;j<hi;j++)sum+=samples[j]*samples[j]
      const rms=Math.sqrt(sum/Math.max(1,hi-lo))
      curve[i]=Math.min(1,Math.max(0,(rms-.009)*6))
      total+=Math.sqrt(curve[i])
    }
    let elapsed=0
    for(let i=0;i<length;i++){
      const amount=curve[i], voiced=Math.sqrt(amount)
      const index=Math.floor((elapsed+voiced*.5)*sequence.length/Math.max(1e-5,total))
      const key=sequence[index]??'aa'
      elapsed+=voiced
      const pose={aa:.1*amount,ih:0,ou:0,ee:0,oh:0}
      pose[key]+=.58*amount
      this.poses.push(pose)
    }
  }
  at(time:number):Mouth|undefined{
    const index=time*fps,i=Math.floor(index)
    const a=this.poses[i]
    if(!a)return
    const b=this.poses[i+1]??a
    const t=index-i
    for(const k in this.value){
      const key=k as keyof Mouth
      this.value[key]=a[key]+(b[key]-a[key])*t
    }
    return this.value
  }
}
