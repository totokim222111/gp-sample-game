import { Random } from '../core/math'
import type { EquipmentKind, Rarity } from './upgrades'

/** Constants are fractions of the named stat, except flat stamina. Timers use simulation ticks. */
export const relics = {
  tempo: { name: '질풍', base: .08, text: (n: string) => '공격속도 +' + n },
  hunter: { name: '거인 사냥', base: .16, text: (n: string) => '중간보스와 보스에게 피해 +' + n },
  shatter: { name: '파성', base: .25, text: (n: string) => '자세 피해 +' + n },
  finish: { name: '잔월', base: .34, text: (n: string) => '체력 30% 이하인 적에게 피해 +' + n },
  lightning: { name: '연쇄 뇌광', base: .95, text: (n: string) => '치명타 시 주변 3명에게 공격력의 ' + n + ' 피해 · 2초마다' },
  quake: { name: '지각 파동', base: 1.35, text: (n: string) => '5회 명중마다 반경 4m에 공격력의 ' + n + ' 피해' },
  nova: { name: '붉은 혜성', base: 1.9, text: (n: string) => '퓨리 명중 시 반경 6m에 공격력의 ' + n + ' 피해 · 3초마다' },
  frenzy: { name: '전장의 열기', base: .18, text: (n: string) => '한 번에 3명 명중 시 4초간 피해 +' + n },
  gale: { name: '바람걸음', base: .22, text: (n: string) => '구르기 후 3초간 공격속도 +' + n },
  mend: { name: '핏빛 서약', base: .04, text: (n: string) => '직접 6명 처치마다 최대 체력의 ' + n + ' 회복' },
  rush: { name: '황금 숨결', base: 10, text: (n: string) => '치명타 시 스태미나 ' + n + ' 회복 · 2초마다' },
  ward: { name: '불사조', base: .24, text: (n: string) => '치명상 대신 체력 ' + n + '로 부활 · 한 판에 한 번' },
} as const
export type Relic = keyof typeof relics
export type Powers = Partial<Record<Relic, number>>
export const relicKeys = Object.keys(relics) as Relic[]
export const relicCount = [0, 1, 2, 4] as const
export const relicScale = (tier: number) => 1 + .035 * tier
export const relicValue = (key: Relic, tier: number) => relics[key].base * relicScale(tier)
export function describeRelic(key: Relic, value: number) {
  const n = key === 'rush' ? Math.round(value * 10) / 10 : Math.round(value * 1000) / 10 + '%'
  return relics[key].text(String(n))
}

type Source = { rarity: Rarity; tier: number; kind: EquipmentKind; relics?: Relic[]; id?: number }
/** A separate stream keeps ordinary rolls and encounter RNG stable, including for migrated saves. */
export function rollRelics(item: Source, seed?: number): Relic[] {
  const count = relicCount[item.rarity]
  if (!count) return []
  const chosen = Array.isArray(item.relics)
    ? [...new Set(item.relics.filter(key => typeof key === 'string' && Object.hasOwn(relics, key)))].slice(0, count) : []
  if (chosen.length === count) return chosen
  const rng = new Random((seed ?? Math.imul(item.id ?? 0, 0x9e3779b1)) ^ 0x2b70351d)
  const pool = relicKeys.filter(key => !chosen.includes(key))
  while (chosen.length < count) {
    const index = Math.floor(rng.next() * pool.length)
    chosen.push(...pool.splice(index, 1))
  }
  return chosen
}

/** Highest roll contributes in full, additional copies at half, independent of slot order. */
export function collectPowers(items: (Source | null)[]) {
  const powers: Powers = {}, best: Powers = {}
  for (const item of items) if (item) {
    for (const key of item.relics ?? []) {
      const value = relicValue(key, item.tier)
      powers[key] = (powers[key] ?? 0) + value / 2
      best[key] = Math.max(best[key] ?? 0, value)
    }
  }
  for (const key of relicKeys) if (best[key]) powers[key] = powers[key]! + best[key]! / 2
  return powers
}
