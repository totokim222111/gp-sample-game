import { practiceResult,rivalArt } from './practice'
import { EliteTags } from './elite-tags'
import { Threats } from './threats'
import { bossName } from '../data/realms'
import { ObjectiveHUD, objectiveMarkup } from './objective'
import { relics, type Relic } from '../data/relics'
import { itemLevel } from '../progression/equipment'
import { potionSlots } from './potions'
import type { Bus, Sound } from '../audio/sound'
import { saveRejected } from '../progression/save'
import type { Game, Phase } from '../core/game'
import type { Vec } from '../core/math'
import { tuning } from '../data/tuning'
import { dropLevel } from '../data/stages'
import { record, type RunRecord } from '../progression/run'
import { campaignStart, inventoryLimit, type Profile } from '../progression/profile'
import type { Equipment } from '../progression/equipment'
import { type Destination, gearEffects, itemName, number, Preparation, rarityText } from './preparation'
import {
  actionLabels,
  bindingKeys,
  keyLabel,
  shortcutWarning,
  stickyKeysNote,
  type Binding,
  type Bindings,
} from './bindings'
import { supportsKeyboardLock } from './controls'
import type { TouchControls } from './touch'
import { outfitPicker, savedOutfit, usesBlade } from './outfit-pick'
import { isVisualEffect, visualEffects, visualLabels, type VisualSettings } from './visual-settings'
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const clock = (s: number) =>
  Math.floor(s / 60)
    .toString()
    .padStart(2, '0') +
  '∶' +
  Math.floor(s % 60)
    .toString()
    .padStart(2, '0')
const guide = (keys: Bindings) => {
  const label = (key: Binding) => keyLabel(keys[key])
  const rows = [
    [['forward', 'left', 'back', 'right'].map((key) => label(key as Binding)).join(' '), '이동'],
    ['마우스', '시점 회전'],
    [label('light'), '평타 · 4타 연계'],
    [label('heavy'), '스매시 · 4타 뒤 길게 눌러 선풍'],
    ['스매시 크리', label('heavy') + ' 다시 눌러 퓨리'],
    [label('roll') + ' / ' + label('rollAlt'), '정밀 회피 뒤 스매시로 추격 반격'],
    [label('focus'), '중간보스 · 보스 조준 / 해제'],
    [label('use'), '기물 들기 · 놓기'],
    [['p1', 'p2', 'p3', 'p4'].map((key) => label(key as Binding)).join(' '), '물약 사용'],
    [label('light') + ' + ' + label('heavy'), '혈기 해방 · 레벨 8'],
    [label('awaken'), '흑염 각성 · 레벨 15'],
    [label('mute') + ' / ' + label('pause'), '음소거 / 일시정지'],
  ]
  const touchRows = [
    ['왼쪽 빈 곳', '끌어서 달리기'],
    ['오른쪽 빈 곳', '끌어서 시점 회전'],
    ['평타', '연달아 탭하면 4타 연계'],
    ['스매시', '4타 뒤 길게 누르면 선풍'],
    ['퓨리', '스매시 버튼이 빛날 때 다시 탭'],
    ['정밀 회피', '공격 직전 구르기 → 추격 반격'],
    ['구르기', '굴러서 공격 피하기'],
    ['목표 터치', '중간보스 · 보스 조준 / 해제'],
    ['들기 · 기술', '쓸 수 있을 때만 버튼이 나타남'],
  ]
  if (usesBlade()) {
    rows.splice(3,3,
      [label('roll')+' / '+label('rollAlt'),'어깨치기 · 첫 8틱 완전 흡수, 이후 피해 76% 흡수'],
      [label('roll')+' → '+label('heavy'),'스매시 2연타 · 내려찍은 뒤 다시 어깨치기'],
      [label('heavy'),'올려베기 · 한 번 더 눌러 내려찍기'],
      ['스태미나','어깨치기 16 · 올려베기 20 · 내려찍기 12'],
      ['한계 돌파','모자란 만큼 체력으로 대체 · 4초 안에 적중시켜 회수'],
      ['충격 흡수','다음 스매시 피해 42% 증가'])
    rows[rows.findIndex(([k])=>k===label('use'))+1][1]='회복 · 재생 · 스태미나 충전 · 스태미나 재생'
    touchRows.splice(3,4,['어깨치기','돌진하며 충격 흡수 · 다음 스매시 강화'],
      ['스매시','어깨치기 뒤 한 번 탭하면 2연타'],
      ['재돌진','내려찍은 직후 다시 어깨치기'],
      ['스태미나','부족하면 체력으로 연계 · 4초 안에 공격을 맞혀 회수'])
  }
  const list = (mode: string, items: string[][]) =>
    `<dl class="keys ${mode}">${items.map(([key, desc]) => `<div><dt>${key}</dt><dd>${desc}</dd></div>`).join('')}</dl>`
  return list('desktop-only', rows) + list('touch-only', touchRows)
}
function seen(key: string) {
  try {
    return localStorage.getItem('courtyard.notice.' + key) === '1'
  } catch {
    return false
  }
}
function markSeen(key: string) {
  try {
    localStorage.setItem('courtyard.notice.' + key, '1')
  } catch {}
}
const emblem = `<svg viewBox="0 0 40 50" aria-hidden="true"><path d="m20 1 5 14-5 7-5-7zm-2 22h4v23l-2 3-2-3zM7 15l8 6v5l-8-6zm26 0-8 6v5l8-6z" fill="currentColor"/></svg>`
const portraitFrame=`<div class="status-portrait" aria-hidden="true"><i></i>
  <svg width="86" height="86" viewBox="0 0 86 86" fill="none" stroke="currentColor">
    <circle cx="43" cy="43" r="32.5"/><circle cx="43" cy="43" r="37" stroke-opacity=".66" stroke-dasharray="50 8" transform="rotate(7 43 43)"/>
    <path d="m43 1 3 5-3 7-3-7ZM43 85l3-5-3-7-3 7ZM1 43l5 3 7-3-7-3ZM85 43l-5 3-7-3 7-3Z" fill="currentColor"/>
    <path d="M10 23 15 15l8-5M63 10l8 5 5 8M76 63l-5 8-8 5M23 76l-8-5-5-8"/>
  </svg></div>`
export class HUD {
  private threats: Threats
  private objective: ObjectiveHUD
  private eliteTags: EliteTags
  private phase?: Phase
  private preparation?: Preparation
  private saveOk = true
  private lootTimer?: number
  private viewTimer?: number
  private procUntil = 0
  private stock: {
    slot: HTMLElement
    key: HTMLElement
    count: HTMLElement
    drink: HTMLElement
    duration: HTMLElement
  }[] = []
  private dots: HTMLElement[] = []
  private stragglers: HTMLElement[] = []
  private warned = seen('shortcuts')
  /** Set by main once the mixer exists; the settings sheet shows volume sliders when present. */
  sound?: Pick<Sound,'originalMusic'|'volumes'|'setVolume'|'spoken'|'subtitles'>
  touch?: TouchControls
  constructor(
    private profile: () => Profile,
    private save: () => void,
    private bindings: () => Bindings,
    private visuals: VisualSettings,
    private destination: Destination,
    private act: (id: string) => void,
  ) {
    el('ui').innerHTML =
      `<div id="battle" hidden><div id="awaken-veil" hidden></div><div id="blood-pulse" hidden></div><div id="insight-flash" hidden></div><div id="elite-tags" aria-hidden="true"></div>${objectiveMarkup}<div id="flanks" hidden aria-hidden="true"></div><div id="stragglers" aria-hidden="true"></div><header class="top"><div class="time">${emblem}<b id="time"></b></div><div class="run-totals"><div><small>처치</small><b id="kills"></b></div><div><small>점수</small><b id="score"></b></div><div id="chain-hud"><small>연속</small><b id="chain"></b></div></div><div class="gate"><b id="act"></b><small id="next-boss"></small><span id="gate-track" aria-hidden="true"><i></i><i></i><i></i><i></i></span></div><small id="gate-notice" role="status" hidden></small></header><div id="breakthrough" role="status" hidden><strong>돌파</strong><span id="clear-notice"></span></div><p id="relic-toast" role="status" hidden></p><p id="loot-toast" role="status"></p><p id="view-toast" role="status" hidden></p>
    <section class="vitals">${portraitFrame}<div class="stat"><span>체력</span><b id="hpText"></b></div><div class="meter"><i id="hp-echo" class="impact-loss"></i><i id="oath-reserve"></i><i id="blood-loss"></i><i id="hp"></i></div><div class="stat"><span id="resource-name">스태미나</span><b id="stText"></b></div><div class="meter st"><i id="st"></i><mark id="notch"></mark></div>
    <div class="potion-grid" id="potions">${potionSlots(this.bindings())}</div><div id="skill-hud"><span id="blood-cooldown"></span><span id="awaken-cooldown"></span></div></section><section class="combo"><p id="voice-sub"></p><span id="oath-feedback"></span><span id="prompt"></span><strong id="fury"></strong><div id="dots" aria-label="콤보 단계"></div><div id="fury-time" role="progressbar" aria-label="퓨리 입력 가능 시간" aria-valuemin="0" hidden><i id="fury-fill"></i></div></section>
    <section id="bossbar" aria-label="보스 상태" hidden></section><div id="bossIntro" hidden></div><div id="edge"></div></div>
    <div id="screen"></div><p id="shortcut-warning" role="status" hidden></p><p id="save-error" role="status" hidden>브라우저 저장 공간에 기록하지 못했습니다.</p><p id="save-rejected" role="status" hidden>이전 저장을 읽지 못해 새로 시작했습니다. 이전 기록은 지우지 않고 따로 보관했습니다.</p>`
    this.eliteTags = new EliteTags()
    this.threats = new Threats()
    this.objective = new ObjectiveHUD(() => this.act('focus'))
    el('bossbar').addEventListener('click',event=>{
      const button=(event.target as Element).closest<HTMLElement>('[data-boss-focus]')
      if(button)this.act('focus/'+button.dataset.bossFocus)
    })
    this.stock = Array.from(el('potions').querySelectorAll<HTMLElement>('.potion-slot')).map((slot) => ({
      slot,
      key: slot.querySelector('kbd')!,
      count: slot.querySelector('b')!,
      drink: slot.querySelector('.potion-drink')!,
      duration: slot.querySelector('.potion-duration')!,
    }))
    for (let i = 0; i < 4; i++) {
      const d = document.createElement('i')
      el('dots').append(d)
      this.dots.push(d)
    }
    el('screen').addEventListener('click', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act
      if (!id) return
      if (id === 'guide') {
        el('manual-keys').innerHTML=guide(this.bindings())
        el<HTMLDialogElement>('field-manual').showModal()
        return
      }
      if (this.phase === 'prepare' && id !== 'deploy' && id !== 'practice' && id !== 'settings' && !id.startsWith('outfit/'))
        this.preparation?.action(id)
      else this.act(id)
    })
    el('screen').addEventListener('change', (e) => {
      const graphics = this.visuals.graphics
      if(e.target instanceof HTMLSelectElement && e.target.id==='music-style' && this.sound)
        this.sound.originalMusic=e.target.value==='original'
      if(e.target instanceof HTMLInputElement&&e.target.id==='voice-captions'&&this.sound)
        this.sound.subtitles=e.target.checked
      if (e.target instanceof HTMLSelectElement && e.target.id === 'gfx-quality')
        graphics.set(e.target.value as typeof graphics.selected, graphics.auto)
      if (e.target instanceof HTMLInputElement && e.target.id === 'gfx-auto')
        graphics.set(graphics.selected, e.target.checked)
      if (e.target instanceof HTMLSelectElement && e.target.id === 'ascension') {
        this.preparation?.action('ascension/' + e.target.value)
        el('ascension').focus({ preventScroll: true })
      }
    })
    el('screen').addEventListener('input', (e) => {
      if (!(e.target instanceof HTMLInputElement)) return
      if (e.target.id === 'touch-sensitivity' && this.touch) {
        this.touch.setSensitivity(e.target.valueAsNumber)
        el('touch-sensitivity-value').textContent = this.touch.sensitivity + '%'
        return
      }
      const bus = e.target.dataset.volume as Bus | undefined
      if (bus && this.sound) {
        this.sound.setVolume(bus, Number(e.target.value) / 100)
        el('volume-' + bus).textContent = e.target.value + '%'
        return
      }
      const effect = e.target.dataset.effect
      if (!isVisualEffect(effect)) return
      this.visuals.set(effect, e.target.valueAsNumber)
      el(`value-${effect}`).textContent = `${this.visuals.get(effect)}%`
    })
  }
  reset() {
    this.objective.reset()
    this.procUntil = 0
    el('relic-toast').hidden = true
    this.phase = undefined
    el('breakthrough').hidden = true
    window.clearTimeout(this.lootTimer)
    el('loot-toast').replaceChildren()
  }
  updateStragglers(g: Game, project: (p: Vec, y?: number) => { x: number; y: number; z: number }) {
    this.eliteTags.update(g, project)
    this.threats.update(g,project)
    this.objective.update(g, project, this.touch?.enabled ? '터치' : keyLabel(this.bindings().focus))
    const targets = g.phase === 'play' && g.progress.phase === 'cleanup' ? g.normalEnemies : []
    let count = 0
    if (targets.length <= 10) for (const e of targets) {
      const { x, y, z } = project(e.pos)
      if (z >= -1 && z <= 1 && Math.abs(x) <= 1 && Math.abs(y) <= 1) continue
      const scale = (z > 1 ? -1 : 1) / (Math.max(Math.abs(x), Math.abs(y)) || 1)
      let marker = this.stragglers[count]
      if (!marker) {
        marker = document.createElement('span')
        marker.textContent = '◆'
        this.stragglers.push(marker)
        el('stragglers').append(marker)
      }
      count++
      marker.hidden = false
      marker.style.left = 50 * (1 + x * scale) + '%'
      marker.style.top = 50 * (1 - y * scale) + '%'
    }
    for (let i = count; i < this.stragglers.length; i++) this.stragglers[i].hidden = true
  }
  acknowledgeIntro() {
    markSeen('sticky-keys')
    if (!supportsKeyboardLock()) {
      this.warned = true
      markSeen('shortcuts')
    }
  }
  warnKeyboardLock() {
    if (this.warned) return
    this.warned = true
    markSeen('shortcuts')
    const notice = el('shortcut-warning')
    notice.textContent = shortcutWarning
    notice.hidden = false
    window.setTimeout(() => {
      notice.hidden = true
    }, 9500)
  }
  settings(pending?: Binding) {
    const keys = this.bindings()
    const labels=usesBlade()?{...actionLabels,heavy:'스매시 · 2연타',roll:'어깨치기',rollAlt:'어깨치기 보조'}:actionLabels
    el('screen').innerHTML = `<main class="sheet key-settings"><h2>설정</h2><div class="sheet-body">
      <div class="graphics-settings"><label>그래픽 품질 <select id="gfx-quality">${(['low','medium','high'] as const).map((q,i) =>
        `<option value="${q}" ${this.visuals.graphics.selected===q?'selected':''}>${['낮음','보통','높음'][i]}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="gfx-auto" ${this.visuals.graphics.auto?'checked':''}> 품질 자동 조절</label></div>
      <div class="effect-settings touch-only"><div><label for="touch-sensitivity">시점 감도</label>
        <input id="touch-sensitivity" type="range" min="25" max="200" step="5" value="${this.touch?.sensitivity ?? 100}">
        <output id="touch-sensitivity-value" for="touch-sensitivity">${this.touch?.sensitivity ?? 100}%</output></div></div>
      <div class="effect-settings">${visualEffects
        .map((effect) => {
          const value = this.visuals.get(effect)
          return `<div><label for="effect-${effect}">${visualLabels[effect]}</label>
          <input id="effect-${effect}" data-effect="${effect}" type="range" min="0" max="100" value="${value}">
          <output id="value-${effect}" for="effect-${effect}">${value}%</output></div>`
        })
        .join('')}</div>
      ${this.sound ? `<h3 class="settings-group">소리</h3>
        <div class="graphics-settings"><label>음악 <select id="music-style">
          <option value="campaign" ${this.sound.originalMusic?'':'selected'}>전장별 연주</option>
          <option value="original" ${this.sound.originalMusic?'selected':''}>기존 음악</option>
        </select></label>
          <label><input id="voice-captions" type="checkbox" ${this.sound.subtitles?'checked':''}> 캐릭터 대사 자막</label>
        </div>
        <div class="effect-settings">${([['master', '전체'], ['music', '배경음악'], ['voice', '음성'], ['effects', '효과음']] as const)
        .map(([bus, label]) => {
          const value = Math.round(this.sound!.volumes[bus] * 100)
          return `<div><label for="vol-${bus}">${label}</label>
          <input id="vol-${bus}" data-volume="${bus}" type="range" min="0" max="100" value="${value}">
          <output id="volume-${bus}" for="vol-${bus}">${value}%</output></div>`
        })
        .join('')}</div>` : ''}
      <div class="binding-grid desktop-only">${bindingKeys.map((key) => `<div><span>${labels[key]}</span><button class="secondary" aria-label="${labels[key]} 키 바꾸기" data-act="bind/${key}">${keyLabel(keys[key])}</button></div>`).join('')}</div>
      ${pending ? `<div class="binding-capture desktop-only"><p>${labels[pending]}에 지정할 키를 누르거나 아래 영역을 클릭하세요.</p><button id="bind-target" class="secondary">마우스 버튼 입력</button><button class="secondary" data-act="bind-cancel">취소</button></div>` : ''}
      <p class="shortcut-note desktop-only">${stickyKeysNote}<br>전체 화면에서 나오려면 Esc를 길게 누르세요.</p></div><div class="settings-actions"><button class="secondary desktop-only" data-act="bind-reset">키 기본값 되돌리기</button>
      <button class="secondary" data-act="settings-back">돌아가기</button></div></main>`
    if (pending) el('bind-target').focus()
  }
  private lastCaption=''
  updateCaption(){
    const spoken=this.sound?.subtitles&&this.sound.spoken
    const text=spoken&&performance.now()<spoken.until?spoken.text:''
    if(text!==this.lastCaption){
      el('voice-sub').textContent=text
      this.lastCaption=text
    }
  }
  setSaveStatus(ok: boolean) {
    this.saveOk = ok
    this.updateSaveStatus()
  }
  private updateSaveStatus() {
    el('save-error').hidden = this.saveOk || (this.phase !== 'prepare' && this.phase !== 'result')
    el('save-rejected').hidden = !saveRejected || this.phase !== 'prepare'
  }
  refreshPreparation() {
    if (this.phase === 'prepare') this.preparation?.setProfile(this.profile())
  }
  showBreakthrough(g: Game) {
    el('clear-notice').textContent = '승천 ' + g.ascension + ' 진입 · 장비 Lv.' + (g.rules.tier + 1)
    el('breakthrough').hidden = false
  }
  endBreakthrough() {
    el('breakthrough').hidden = true
  }
  showView(label: string) {
    const toast = el('view-toast')
    toast.textContent = '시점 · ' + label
    toast.hidden = false
    window.clearTimeout(this.viewTimer)
    this.viewTimer = window.setTimeout(() => { toast.hidden = true }, 1100)
  }
  showRelic(key: Relic, tick: number) {
    const toast = el('relic-toast')
    if (tick < this.procUntil - 60 && !toast.hidden) {
      if (!toast.textContent?.includes(relics[key].name) && (toast.textContent?.length ?? 0) < 14)
        toast.textContent += ' · ' + relics[key].name
    } else toast.textContent = relics[key].name
    this.procUntil = tick + 86
    toast.hidden = false
  }
  showLoot(item: Equipment) {
    const toast = el('loot-toast')
    toast.innerHTML = rarityText(item, 'Lv.' + itemLevel(item) + ' ' + itemName(item) + ' 획득')
    window.clearTimeout(this.lootTimer)
    this.lootTimer = window.setTimeout(() => toast.replaceChildren(), 2400)
  }
  update(g: Game, quiet = false) {
    if (this.phase !== g.phase) {
      this.phase = g.phase
      this.preparation = undefined
      this.updateSaveStatus()
      const screen = el('screen')
      screen.className = g.phase
      el('battle').hidden = g.phase !== 'play' && g.phase !== 'paused'
      screen.hidden = g.phase === 'play'
      if (g.phase === 'start')
        screen.innerHTML = `<main class="intro">
          <div class="seal"><img src="/assets/ui/crest.svg" alt="" width="96" height="108"></div>
          <h1 aria-label="AGI키우기"><strong>AGI</strong><span>키우기</span></h1>
          <div class="start-actions">
            <button class="primary" data-act="start"><span class="start-label desktop-only">클릭해서 시작</span><span class="start-label touch-only">시작</span><span aria-hidden="true">→</span></button>
            <button class="secondary" data-act="guide" aria-haspopup="dialog">조작법</button>
          </div>
          ${outfitPicker(savedOutfit(),this.profile())}
          <dialog id="field-manual" aria-labelledby="manual-title">
            <h2 id="manual-title">조작법</h2>
            <div id="manual-keys">${guide(this.bindings())}</div>
            <p class="shortcut-note desktop-only">${stickyKeysNote}</p>
            ${!supportsKeyboardLock() ? `<p class="shortcut-note desktop-only">${shortcutWarning}</p>` : ''}
            <form method="dialog"><button class="primary">닫기</button></form>
          </dialog>
        </main>`
      if (g.phase === 'paused')
        screen.innerHTML = `<main class="sheet"><h2>일시정지</h2>${guide(this.bindings())}<button class="primary" data-act="resume">계속하기 <span aria-hidden="true">↗</span></button><button class="secondary pause-settings" data-act="settings">설정</button> <button class="secondary" data-act="return">귀환</button></main>`
      if (g.phase === 'settings') this.settings()
      if (g.phase === 'prepare') {
        screen.innerHTML = '<main id="preparation" class="sheet preparation"></main>'
        this.preparation = new Preparation(
          el('preparation'),
          this.profile(),
          this.save,
          this.destination,
          this.bindings(),
        )
      }
      if(g.phase==='result' && g.practice) {
        screen.innerHTML=practiceResult(g,clock((g.practice.won??g.tick)/60))
      } else if (g.phase === 'result') {
        const now = record(g)
        const profile = this.profile()
        const high = profile.records
        const resume = campaignStart(profile)
        const campaignClear = !g.ascension && g.cleared
        const resultTitle = campaignClear ? g.stage.id + '막 돌파' : '전투 결과'
        const outcome = g.ascension > 0 ? '다음 출전 · 승천 ' + resume.ascension + ' · 장비 Lv.' + dropLevel(resume.id, resume.ascension)
          : g.clearReward?.newStage ? g.clearReward.newStage + ' 해금'
          : g.clearReward?.newAscension ? '승천 ' + g.clearReward.newAscension + ' 해금 · 장비 Lv.' + dropLevel(resume.id, resume.ascension) : ''
        const names = {
          time: '생존 시간',
          kills: '처치',
          bosses: '보스 처치',
          hit: '최대 한 방',
          spin: '최장 선풍',
        }
        const fmt = (k: keyof RunRecord, n: number) =>
          k === 'time' ? clock(n) : k === 'spin' ? n.toFixed(1) + '초' : n.toLocaleString('ko-KR')
        const rewards = g.loot
          .map((item) => `<details><summary>${rarityText(item, 'Lv.' + itemLevel(item) + ' ' + itemName(item))}</summary>${gearEffects(item)}</details>`)
          .join('')
        screen.innerHTML = `<main class="sheet result-sheet"><h2>${resultTitle}</h2><div class="sheet-body">
          <div class="result-columns"><section class="result-score"><small>${g.stage.name} · 승천 ${g.startAscension}${g.startAscension < g.ascension ? ' → '+g.ascension : ''}</small>
          <h3>점수 <b>${number(g.score.total)}</b></h3>
          <p>${[g.scoreRecord?.stageBest && '단계 기록 갱신', g.scoreRecord?.overallBest && '전체 기록 갱신'].filter(Boolean).join(' · ')}</p>
          <dl class="attributes"><div><dt>처치 점수</dt><dd>${number(Math.round(g.score.kills))}</dd></div><div><dt>기술 보너스</dt><dd>${number(Math.round(g.score.technique))}</dd></div><div><dt>돌파 점수</dt><dd>${number(Math.round(g.score.clear))}</dd></div></dl>
          <p>${g.ascension > g.startAscension ? '최종 ' : ''}승천 ×${g.rules.ascensionScore.toFixed(2)} · 전장 ×${g.rules.stageScore}</p>
          ${outcome ? '<p><strong>'+outcome+'</strong></p>' : ''}
          <p>단계 최고 ${number(profile.scores[g.stage.id + '/' + g.ascension] ?? 0)} · 전체 최고 ${number(profile.highScore)}</p>
          </section><table><thead><tr><th></th><th>이번 기록</th><th>최고 기록</th></tr></thead><tbody>${(Object.keys(now) as (keyof RunRecord)[]).map((k) => `<tr><th scope="row">${names[k]}</th><td>${fmt(k, now[k])}</td><td>${fmt(k, high[k])}</td></tr>`).join('')}</tbody></table></div>
          <dl class="run-rewards"><div><dt>얻은 경험치</dt><dd>+${number(g.xpGained)}</dd></div><div><dt>얻은 장비</dt><dd>${number(g.loot.length)}개</dd></div></dl>
          ${rewards ? `<div class="result-gear">${rewards}</div>` : ''}
          ${profile.overflow.length ? `<p class="muted">보관함 ${profile.inventory.length} / ${inventoryLimit} · 수령 대기 ${profile.overflow.length}개</p>` : ''}</div>
          <button class="primary" data-act="prepare">준비 화면으로 <span aria-hidden="true">↗</span></button></main>`
      }
      if (g.phase === 'play') screen.replaceChildren()
    }
    if (g.phase === 'start' || g.phase === 'prepare' || g.phase === 'settings') return
    const p = g.player
    el('relic-toast').hidden = g.tick >= this.procUntil
    const write = (id: string, v: string) => {
      const o = el(id)
      if (o.textContent !== v) o.textContent = v
    }
    write('time', clock(g.tick / 60))
    write('score', number(g.score.total))
    write('chain', g.score.chain + ' ×' + g.score.chainFactor.toFixed(2))
    el('chain-hud').classList.toggle('expiring', !g.boss && g.score.chain > 0 && g.score.remaining <= 60)
    write('act', g.practice ? '연습' : (g.ascension ? '승천 ' + g.ascension : g.stage.id + '막') + ' · ' + g.act + '/3')
    const { phase, defeated, notice, mini } = g.progress
    const gate = Math.max(0, g.progress.remaining) + '마리 남음'
    const next = mini ? '전투 중' : gate
    let progressText = '중간보스 ' + defeated + '/3 · ' + next
    if (phase === 'final') progressText = '보스까지 ' + gate
    if (phase === 'cleanup') progressText = '남은 졸개 ' + g.normalEnemies.length + '마리'
    if (phase === 'boss') progressText = g.act === 3 ? '보스전 · 남은 졸개 ' + g.normalEnemies.length + '마리' : '보스전'
    if (g.practice) {
      progressText=g.practice.eased?'약화':'실전'
    }
    el('gate-track').hidden=!!g.practice
    write('next-boss', progressText)
    const track = el('gate-track').children
    for (let k=0;k<track.length;k++) {
      const span = track[k] as HTMLElement
      const filled = k < defeated || (k === defeated && mini) ? 1 : k === defeated ? g.progress.gateProgress : 0
      const amount = filled.toFixed(3)
      if (span.style.getPropertyValue('--fill') !== amount) span.style.setProperty('--fill', amount)
      span.classList.toggle('keeper', k === defeated && !!mini)
    }
    el('hp').closest('.vitals')!.classList.toggle('critical', p.hp <= p.maxHp * .28)
    const alert = g.phase === 'play' && notice && g.tick < notice.until ? notice.text : ''
    write('gate-notice', alert)
    el('gate-notice').hidden = !alert || (!!this.touch?.enabled && !!mini && alert === '중간보스 문 돌파')
    write('kills', String(g.kills))
    write('hpText', Math.ceil(p.hp) + ' / ' + Math.round(p.maxHp))
    const guard=p.blade
    el('battle').classList.toggle('blade-mode',!!guard)
    const parry=guard && p.tick<guard.flashUntil
    el('battle').classList.toggle('absorbed',!!parry)
    write('stText',Math.floor(p.stamina)+' / '+Math.round(p.maxStamina))
    el('battle').classList.toggle('overdraw',!!guard&&p.stamina<p.rollCost)
    write('oath-feedback',!guard?'':parry?(guard.perfect?'완전 흡수  ':'흡수  ')+Math.round(guard.blocked)+'  ·  피해 +42%':
      p.tick<guard.recoveredUntil&&guard.recoveredUntil>=guard.paidUntil-6?'체력 +'+Math.ceil(guard.recovered):
      p.tick<guard.paidUntil?'체력 −'+Math.ceil(guard.paid):
      p.bladeCharged?'스매시 +42%':p.stamina<=0?'체력으로 연계':'')
    const bar = (id: string, n: number) => {
      const style = el(id).style
      const transform = 'scaleX(' + Math.min(1, Math.max(0, n)) + ')'
      if (style.transform !== transform) style.transform = transform
    }
    bar('hp', p.hp / p.maxHp)
    bar('hp-echo', p.hp / p.maxHp)
    bar('oath-reserve',guard?(p.hp+guard.reserve)/p.maxHp:0)
    bar('st',p.stamina / p.maxStamina)
    const notch = el('notch').style
    const left = (100 * p.rollCost) / p.maxStamina + '%'
    if (notch.left !== left) notch.left = left
    this.stock.forEach(({ slot, key, count, drink, duration }, i) => {
      const amount = '×' + p.potions[i]
      if (count.textContent !== amount) count.textContent = amount
      const label = keyLabel(this.bindings()[`p${i + 1}` as Binding])
      if (key.textContent !== label) key.textContent = label
      slot.classList.toggle('empty', p.potions[i] === 0)
      slot.classList.toggle('picked', p.tick < p.potionFlash[i])
      const drinking = p.state === 'drink' && p.drinkKind === i
      drink.style.transform = `scaleY(${drinking ? Math.min(1, p.age / tuning.props.drinkTicks) : 0})`
      const remaining =
        i === 1
          ? (p.healUntil - p.tick) / tuning.props.healTicks
          : i === 3
            ? (p.boostUntil - p.tick) / tuning.props.boostTicks
            : 0
      duration.style.transform = `scaleX(${Math.max(0, Math.min(1, remaining))})`
    })
    const blood = p.has('blood')
    const awakened = p.awakened
    el('blood-pulse').hidden = p.tick >= p.bloodFlashUntil
    el('insight-flash').hidden = p.tick >= Math.max(p.insightFlashUntil,p.counterFlashUntil)
    el('battle').classList.toggle('has-counter',p.counterReady||!!parry||p.bladeCharged)
    el('awaken-veil').hidden = !awakened
    bar('blood-loss', p.tick < p.bloodFlashUntil ? p.bloodHpBefore / p.maxHp : 0)
    write(
      'blood-cooldown',
      blood
        ? '혈기 해방 ' +
            (p.tick < p.bloodUntil ? Math.ceil((p.bloodUntil - p.tick) / 60) + '초' : '준비')
        : '',
    )
    write(
      'awaken-cooldown',
      p.has('awaken')
        ? '흑염 각성 ' +
            (awakened
              ? '유지 ' + clock(Math.ceil(p.awakenRemainSec))
              : p.awakenCooldownSec
                ? clock(Math.ceil(p.awakenCooldownSec))
                : '준비')
        : '',
    )
    this.dots.forEach((k, i) => k.classList.toggle('on', i < p.chain))
    const remaining = el('fury-time')
    if (remaining.hidden === p.furyWindowOpen) remaining.hidden = !p.furyWindowOpen
    if (p.furyWindowOpen) {
      remaining.setAttribute('aria-valuemax', String(tuning.player.furyWindow))
      remaining.setAttribute('aria-valuenow', String(p.furyTicks))
      bar('fury-fill', p.furyTicks / tuning.player.furyWindow)
    }
    const touch = this.touch?.enabled
    write('fury', p.furyWindowOpen ? (touch ? '퓨리' : keyLabel(this.bindings().heavy) + ' 다시 · 퓨리') : '')
    el('edge').classList.toggle('lit', p.furyWindowOpen)
    write(
      'prompt',
      guard && p.bladeLink ? (touch?'스매시 2연타':keyLabel(this.bindings().heavy)+'  2연타')
      : guard && p.state==='heavy2' && !p.furyWindowOpen ? (touch?'재돌진':keyLabel(this.bindings().roll)+'  어깨치기')
      : guard && p.state==='heavy1' ? (guard.linked?'올려베기  →  내려찍기':touch?'스매시 한 번 더':keyLabel(this.bindings().heavy)+'  내려찍기')
      : guard && !p.chain && p.tick<330 && p.state!=='drink'&&!p.carrying&&!p.furyWindowOpen ? (touch?'어깨치기 → 스매시':keyLabel(this.bindings().roll)+' 어깨치기  →  '+keyLabel(this.bindings().heavy)+' 스매시')
      : p.counterReady ? (touch?'정밀 회피  ·  반격':'정밀 회피  ·  '+keyLabel(this.bindings().heavy)+' 반격') : p.carrying
        ? touch ? '' : keyLabel(this.bindings().light) +
            ' 던지기  /  ' +
            keyLabel(this.bindings().heavy) +
            ' 내려치기'
        : p.state === 'lift'
          ? '드는 중'
          : p.state === 'drink'
            ? '물약 사용 중'
            : p.tick < p.exhaustUntil
              ? '탈진'
              : g.objects.nearest()
                ? touch ? '기물 들기 가능' : keyLabel(this.bindings().use) + '  ·  기물 들기'
                : p.chain && !p.furyWindowOpen && !p.state.startsWith('heavy') && p.state!=='fury'
                  ? (touch?'스매시':keyLabel(this.bindings().heavy))+' · '+(guard?['','올려베기','내려찍기','회전 베기','회전 베기']:['','찌르기','회전 베기','연속 베기','선풍'])[p.chain]
                : quiet
                  ? '음소거'
                  : '',
    )
    const bossIntro = el('bossIntro'),
      bossbar = el('bossbar')
    const entering = g.bosses.filter((b) => b.intro > 0)
    bossIntro.hidden = !entering.length
    if (entering.length) write('bossIntro', entering.map((b) => bossName(g.stage.id,b.type)).join(' · '))
    bossbar.hidden = !g.bosses.length
    el('battle').classList.toggle('has-boss', !!g.boss)
    if (bossbar.children.length !== g.bosses.length) {
      bossbar.classList.toggle('multiple', g.bosses.length > 1)
      bossbar.innerHTML = g.bosses.map((_, i) => {
        const key = i || ''
        return `<div class="boss-row"><button class="focus-plate" type="button" data-boss-focus="${i}"></button><span class="duel-portrait" aria-hidden="true"></span><div class="boss-caption"><b id="bossName${key}"></b><span id="bossState${key}"></span></div><div class="meter"><i id="lostHp${key}" class="impact-loss"></i><i id="bossHp${key}"></i></div><div class="meter poise"><i id="bossPoise${key}"></i></div></div>`
      }).join('')
    }
    g.bosses.forEach((b, i) => {
      const key = i || ''
      const press=el('bossbar').children[i].firstElementChild!
      const locked=g.focused===b
      const title=bossName(g.stage.id,b.type)
      const accessible=title+' '+(locked?'조준 해제':'조준')
      if(press.getAttribute('aria-label')!==accessible) {
        const portrait=press.nextElementSibling as HTMLElement
        portrait.style.cssText=rivalArt(b.type)
        press.setAttribute('aria-pressed',String(locked))
        press.setAttribute('aria-label',accessible)
        press.setAttribute('data-key',(this.touch?.enabled?'':keyLabel(this.bindings().focus)+' ')+(locked?'해제':'조준'))
      }
      write('bossName' + key,title)
      write('bossState' + key,b.channel?g.regions.hint:b.label())
      bar('bossHp' + key, b.hp / b.maxHp)
      bar('lostHp' + key, b.hp / b.maxHp)
      bar('bossPoise' + key, b.poise.groggy ? 1 : b.poise.value / b.stats.poise)
    })
  }
}
