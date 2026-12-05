import type { GameEvent } from '../core/events'
import type { Game } from '../core/game'
import { isSmash, type Attack } from '../data/moves'
import type { Sound } from './sound'

/**
 * Decides which voice and which music plays, by watching the game from outside.
 *
 * It only reads: the replay hash covers the event list, so new triggers must not be pushed into
 * the simulation. Voice lines are tied to what the player can already see (a swing starting, a
 * body falling, a boss winding up) rather than to new game events.
 */
export class AudioDirector {
  private kills = 0
  private alive = 0
  private winding = 0
  private dead = false
  private phase = ''
  private known = new Map<number, { state: string; second: boolean }>()
  private pending: { at: number; run: () => void }[] = []

  constructor(private sound: Sound) {}

  reset() {
    this.kills = this.alive = this.winding = 0
    this.dead = false
    this.known.clear()
    this.pending.length = 0
  }
  private later(seconds: number, run: () => void) {
    this.pending.push({ at: performance.now() + seconds * 1000, run })
  }

  /** Every simulation event, in order. */
  event(e: GameEvent, g: Game) {
    const s = this.sound, p = g.player
    if (e.kind === 'sound') {
      switch (e.name) {
        case 'swing': {
          const a = p.state as Attack
          if (a === 'heavy4') s.cue('hero-whirl', { gap: 1.4 })
          else if (isSmash(a)) s.cue('hero-smash', { gap: 0.35 })
          // Light swings are constant; voicing every one would wear thin within a minute.
          else s.cue('hero-light', { gap: 0.3, chance: 0.5 })
          break
        }
        case 'furyWind': s.cue('hero-fury', { gap: 0.5, rate: 0.03 }); break
        case 'roll': s.cue('hero-roll', { gap: 0.5, chance: 0.5 }); break
        case 'hurt': s.cue(p.state === 'down' ? 'hero-down' : 'hero-hurt', { gap: 0.25 }); break
        case 'awaken': s.cue('hero-awaken'); s.duck(2.2); break
        case 'blood': s.cue('hero-blood'); break
        case 'beastRoar': s.cue('boss-behemoth-roar', { gap: 1 }); s.duck(1.8, 0.5); break
        case 'hoof': s.cue('boss-behemoth-charge', { gap: 2.5 }); break
        case 'chargeStep': s.cue('raider-charge', { gap: 1.6, chance: 0.6 }); break
        case 'houndWhistle':
          if (!s.cue('mini-houndmaster-whistle', { gap: 1 })) s.cue('mini-houndmaster-command', { gap: 1 })
          else this.later(0.35, () => s.cue('mini-houndmaster-command', { gap: 1 }))
          break
        case 'mortarFire': s.cue('mini-gunner-fire', { gap: 2.5, chance: 0.7 }); break
      }
    } else if (e.kind === 'hit') {
      // A thin layer of pain under the steel; the death cries carry most of it.
      s.cue('raider-hurt', { gap: 0.22, chance: e.crit ? 0.3 : 0.1 })
    } else if (e.kind === 'armorBreak') {
      const boss = g.bosses.find((b) => b.id === e.id)
      const mini = boss ? undefined : g.enemies.find((m) => m.id === e.id)
      if (boss) s.cue(boss.type === 'behemoth' ? 'boss-behemoth-hurt' : `boss-${boss.type}-stagger`)
      else if (mini) s.cue(`mini-${mini.kind}-hurt`)
    } else if (e.kind === 'bossDeath') {
      this.later(1.1, () => s.cue('hero-victory'))
    } else if (e.kind === 'breakthrough') {
      s.cue('stinger-victory')
      s.duck(4, 0.25)
    }
  }

  /** Once per rendered frame. */
  frame(g: Game) {
    const s = this.sound, now = performance.now()
    for (let i = this.pending.length - 1; i >= 0; i--)
      if (now >= this.pending[i].at) this.pending.splice(i, 1)[0].run()

    this.music(g)
    if (g.phase !== this.phase) {
      if (g.phase === 'play' && this.phase !== 'paused') {
        s.preload('hero-light', 'hero-smash', 'hero-whirl', 'hero-fury', 'hero-hurt', 'hero-down',
          'raider-death', 'raider-attack', 'raider-hurt', 'raider-warcry')
        this.later(1.2, () => s.cue('raider-warcry'))
      }
      this.phase = g.phase
    }
    if (g.phase !== 'play') return

    // The horde: falling bodies, weapons going up, a fresh wave pouring in.
    if (g.kills > this.kills) s.cue('raider-death', { gap: 0.09, chance: Math.min(1, 0.4 + 0.15 * (g.kills - this.kills)), rate: 0.08 })
    this.kills = g.kills
    let alive = 0, winding = 0
    for (const e of g.enemies) {
      if (e.hp <= 0) continue
      const mini = e.definition?.role === 'mini'
      if (!mini) {
        alive++
        if (e.state === 'wind') winding++
        continue
      }
      const seen = this.known.get(e.id)
      if (!seen) {
        s.cue(`mini-${e.kind}-entrance`)
        s.preload(`mini-${e.kind}-attack`, `mini-${e.kind}-hurt`, `mini-${e.kind}-death`)
      } else if (e.state === 'wind' && seen.state !== 'wind') s.cue(`mini-${e.kind}-attack`, { gap: 1.8 })
      this.known.set(e.id, { state: e.state, second: false })
    }
    if (winding > this.winding) s.cue('raider-attack', { gap: 0.4, chance: 0.45, rate: 0.08 })
    if (alive - this.alive >= 12) s.cue('raider-warcry', { gap: 9 })
    this.alive = alive
    this.winding = winding

    for (const b of g.bosses) {
      const beast = b.type === 'behemoth', seen = this.known.get(b.id)
      if (!seen) {
        s.cue('stinger-boss')
        s.duck(3, 0.3)
        this.later(0.6, () => s.cue(beast ? 'boss-behemoth-roar' : `boss-${b.type}-entrance`))
        s.preload(...(beast
          ? ['boss-behemoth-roar', 'boss-behemoth-charge', 'boss-behemoth-hurt', 'boss-behemoth-death']
          : ['attack', 'phase', 'stagger', 'death'].map((k) => `boss-${b.type}-${k}`)))
      } else {
        if (b.second && !seen.second) s.cue(beast ? 'boss-behemoth-roar' : `boss-${b.type}-phase`)
        else if (!beast && b.state === 'wind' && seen.state !== 'wind') s.cue(`boss-${b.type}-attack`, { gap: 2.2, chance: 0.7 })
      }
      this.known.set(b.id, { state: b.state, second: b.second })
    }
    // Anyone we were tracking who is gone has died: bosses and minibosses get their own last word.
    for (const [id, _] of this.known) {
      if (g.bosses.some((b) => b.id === id) || g.enemies.some((e) => e.id === id && e.hp > 0)) continue
      this.known.delete(id)
      const fallen = g.fallen.find((f) => f.enemy.id === id)?.enemy
      if (!fallen) continue
      const boss = 'type' in fallen ? (fallen as { type: string }).type : undefined
      s.cue(boss ? `boss-${boss}-death` : `mini-${fallen.kind}-death`)
    }

    if (g.player.hp <= 0 && !this.dead) {
      this.dead = true
      s.cue('hero-death')
      this.later(0.9, () => s.cue('stinger-defeat'))
    }
  }

  private music(g: Game) {
    const s = this.sound
    const pick = (...ids: string[]) => ids.find((id) => s.has(id))
    if (g.phase === 'play' || g.phase === 'paused') {
      const mini = g.enemies.some((e) => e.hp > 0 && e.definition?.role === 'mini')
      const track = g.bosses.length
        ? (g.act === 3 && !g.cleared ? pick('music-duel', 'music-boss', 'music-battle') : pick('music-boss', 'music-battle'))
        : mini ? pick('music-mini', 'music-battle') : pick('music-battle')
      if (track) s.music(track)
    } else if (g.phase === 'settings') {
      // Settings opens over both the menu and a paused fight; keep whatever was playing.
    } else {
      const track = pick('music-prepare')
      if (track) s.music(track, g.phase === 'result' ? 3 : 1.6)
    }
  }
}
