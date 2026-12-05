import { copyFileSync, existsSync } from 'node:fs'
import sharp from 'sharp'

const frames='art/out/g5b-frames',dest='art/previews/g5b'
const kinds=['armored','mace','houndmaster','tower','gunner']
for(const n of ['lineup-front','lineup-silhouette',...kinds.map(k=>k+'-quarter')])
  copyFileSync(frames+'/'+n+'.png',dest+'/'+n+'.png')

async function sheet(name,rows,w,h){
  const caption=38
  const tiles=[]
  for(const [y,row] of rows.entries())for(const [x,[file,label]] of row.entries()){
    const left=x*w,top=y*(h+caption)
    tiles.push({input:frames+'/'+file+'.png',left,top})
    tiles.push({input:Buffer.from(
      '<svg width="'+w+'" height="'+caption+'"><text x="15" y="24" fill="#eee9e0"'+
      ' font-family="Malgun Gothic, Arial, sans-serif" font-size="17">'+label+'</text></svg>'),left,top:top+h})
  }
  await sharp({create:{width:w*rows[0].length,height:(h+caption)*rows.length,channels:3,background:'#22282c'}})
    .composite(tiles).png().toFile(dest+'/'+name+'.png')
}
const captions={
  armored:['예고','타격 직전','내려찍기','후딜'],
  mace:['예고','첫 휩쓸기','두 타 사이','둘째 휩쓸기'],
  houndmaster:['예고','채찍 풀기','7 m 타격','채찍 회수'],
  tower:['예고','방패 들기','내려찍기','후딜'],
  gunner:['첫 포격','반동 회복','둘째 포격','셋째 포격'],
}
for(const kind of kinds){
  const slots=captions[kind].map((label,i)=>[kind+'-contact-'+i,label])
  await sheet(kind+'-contact',[slots.slice(0,2),slots.slice(2,4)],585,380)
}
if(existsSync(frames+'/behemoth-before-front.png') && existsSync('art/out/g5b-before/behemoth-color.png')){
  await sheet('behemoth-before-after',[
    [['behemoth-before-front','수정 전 · 정면'],['behemoth-after-front','수정 후 · 정면']],
    [['behemoth-before-side','수정 전 · 측면'],['behemoth-after-side','수정 후 · 측면']],
  ],860,530)
}
if(existsSync(frames+'/breaker-before.png') && existsSync('art/out/g5b-before/breaker-color.png'))
  await sheet('breaker-armor-before-after',[
    [['breaker-before','수정 전'],['breaker-after','수정 후']],
  ],920,690)
