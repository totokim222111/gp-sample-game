import { major,opponents,opponentName,type Match,type Opponent } from '../combat/practice'
import type { Game } from '../core/game'
import { stages } from '../data/stages'
import { surge,type Realm } from '../data/realms'

const notes:Record<Opponent,string>={
  breaker:'커다란 망치가 정점에 닿은 순간을 보세요. 휘두르는 쪽으로 피한 뒤 반격하세요.',
  stalker:'빠른 연속 베기가 끝나면 잠깐 틈이 납니다. 반격 자세를 취하면 공격을 멈추세요.',
  behemoth:'뿔을 낮추면 돌진합니다. 옆으로 피하고 방향을 돌리기 전에 옆구리를 치세요.',
  gunner:'포격 표식에서 벗어나 기술자에게 붙으세요. 포대만 부수면 다시 설치합니다.',
  armored:'강한 공격을 연달아 맞혀 갑옷을 깨세요. 자세를 무너뜨리면 큰 피해를 줄 수 있습니다.',
  tower:'돌진을 옆으로 피하고 등이 보일 때 파고드세요. 정면 공격은 방패가 막습니다.',
  mace:'철퇴를 바닥에 찍은 뒤 한 번 더 휘두릅니다. 두 번째 궤적을 보고 파고드세요.',
  houndmaster:'명령이 떨어지면 사냥개들이 뛰어듭니다. 거리를 좁혀 조련사부터 쓰러뜨리세요.',
}
const shortNames=['요새','수로','고갯길','왕도']
export const rivalArt=(kind:Opponent)=>{
  const i=opponents.indexOf(kind)
  return 'background-position:'+(i%3*50)+'% '+(Math.floor(i/3)*50)+'%'
}
let previous:Match|undefined

export function showPractice(stage:number,start:(match:Match)=>void){
  const choice={...(previous??{id:stage,opponent:'gunner',eased:true})} as Match
  const d=document.createElement('dialog')
  d.className='practice'
  d.setAttribute('aria-labelledby','practice-title')
  document.body.appendChild(d)
  d.innerHTML=`<form method="dialog">
      <button aria-label="연습장 닫기" class="practice-close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4L20 20M4 20L20 4"/></svg></button></form>
    <div class="duel-art"><i class="duel-portrait" aria-hidden="true"></i>
      <div class="duel-rival" aria-live="polite"><small></small><h3></h3><p></p></div>
    </div>
    <div class="duel-choices">
      <header><h2 id="practice-title">연습장</h2><span>보상과 기록은 남지 않습니다</span></header>
      <nav aria-label="연습 전장">${stages.map(({id,name})=>
        `<button type="button" data-place="${id}" title="${name}">${shortNames[id-1]}</button>`).join('')}</nav>
      <div class="duel-picks" role="group" aria-label="상대 선택">${opponents.map(o=>
        `<button type="button" data-match="${o}"><i class="duel-portrait" style="${rivalArt(o)}"></i><span></span></button>`).join('')}</div>
      <div class="duel-settings">
        <div role="group" aria-label="연습 난이도">
          <button type="button" data-ease="1">약화</button><button type="button" data-ease="0">실전</button>
        </div>
        <p aria-live="polite"></p>
      </div>
      <button type="button" class="primary" data-practice>연습 시작 <span aria-hidden="true">→</span></button>
    </div>`
  const find=(q:string)=>d.querySelector<HTMLElement>(q)!
  const select=(b:HTMLElement,value:boolean)=>b.setAttribute('aria-pressed',String(value))
  function update(){
    const {id,opponent,eased}=choice
    const realm=surge[id as Realm]
    find('.duel-art .duel-portrait').style.cssText=rivalArt(opponent)
    find('small').textContent=stages[id-1].name+'  ·  '+(major(opponent)?'보스':'중간보스')
    find('h3').textContent=opponentName(choice)
    find('.duel-art p').textContent=notes[opponent]
    for(const b of d.querySelectorAll<HTMLElement>('[data-place]'))select(b,id===Number(b.dataset.place))
    for(const b of d.querySelectorAll<HTMLElement>('[data-match]')){
      const enemy=b.dataset.match as Opponent
      b.querySelector('span')!.textContent=opponentName({...choice,opponent:enemy})
      select(b,enemy===opponent)
    }
    for(const b of d.querySelectorAll<HTMLElement>('[data-ease]'))select(b,eased===(b.dataset.ease==='1'))
    find('.duel-settings p').textContent=(eased?'적 공격력 50% · 체력 '+(major(opponent)?'45':'80')+'%':'승천 0과 같은 적 능력치')+(realm?' · '+realm.name:'')
  }
  d.addEventListener('click',event=>{
    const b=(event.target as HTMLElement).closest('button')
    if(!b)return
    if(b.hasAttribute('data-practice')){
      previous={...choice}
      d.close()
      start(choice)
      return
    }
    if(b.dataset.place)choice.id=Number(b.dataset.place)
    else if(b.dataset.match)choice.opponent=b.dataset.match as Opponent
    else if(b.dataset.ease)choice.eased=b.dataset.ease==='1'
    else return
    update()
  })
  d.addEventListener('close',()=>d.remove(),{once:true})
  update()
  d.showModal()
  find('[data-match][aria-pressed=true]').focus({preventScroll:true})
}

export function practiceResult(g:Game,time:string) {
  const m=g.practice!
  const health=Math.ceil(Math.max(0,m.target.hp)/m.target.maxHp*100)
  return `<main class="drill-end sheet">
    <div class="duel-portrait" style="${rivalArt(m.opponent)}"></div>
    <div>
      <small>${g.stage.name} · ${m.eased?'약화':'실전'} 연습</small>
      <h2>${m.won!==undefined?'격파 성공':g.player.hp<=0?'재도전':'연습 종료'}</h2>
      <strong>${opponentName(m)} · 남은 체력 ${health}%</strong>
      <p>${time}　최대 피해 ${Math.round(g.maxHit).toLocaleString('ko-KR')}</p>
      <div class="duel-actions">
        <button class="primary" data-act="repeat">다시 연습</button>
        <button class="secondary" data-act="practice">상대 변경</button>
        <button class="secondary" data-act="prepare">준비 화면</button>
      </div>
    </div>
  </main>`
}
