export const RACES = ['white', 'black', 'latino_hispanic', 'east_asian', 'southeast_asian', 'indian', 'middle_eastern'] as const
export type Race = (typeof RACES)[number]
export const RACE_LABEL: Record<Race, string> = {
  white: 'White',
  black: 'Black',
  latino_hispanic: 'Latino/Hispanic',
  east_asian: 'East Asian',
  southeast_asian: 'Southeast Asian',
  indian: 'Indian',
  middle_eastern: 'Middle Eastern',
}
// Composite order: every race, male then female. Matches /faces/{race}_{gender}.webp
export const FACES = RACES.flatMap((r) => [`${r}_male`, `${r}_female`])

export type Mode = 'r' | 'n'
export type Item = { id: string; pct: number }
export type Country = { code: string; name: string; flag: string; mix: Record<Race, number> }
export type State = { mode: Mode; items: Item[]; male: number }

export const total = (items: Item[]) => items.reduce((s, i) => s + i.pct, 0)

/** First item gets 100%, the second makes it a 50/50 split, later ones start at 0 so nothing else moves. */
export function addItem(items: Item[], id: string): Item[] {
  if (items.some((i) => i.id === id)) return items
  if (items.length === 0) return [{ id, pct: 100 }]
  if (items.length === 1) return [{ ...items[0], pct: 50 }, { id, pct: 50 }]
  return [...items, { id, pct: 0 }]
}

export const removeItem = (items: Item[], id: string) => items.filter((i) => i.id !== id)

/** A slider can only take what is unallocated; it never moves the others. */
export function setPct(items: Item[], id: string, v: number): Item[] {
  const others = items.reduce((s, i) => (i.id === id ? s : s + i.pct), 0)
  const pct = Math.max(0, Math.min(Math.round(v), 100 - others))
  return items.map((i) => (i.id === id ? { ...i, pct } : i))
}

/** Race fractions summing to 1, normalized over what is allocated. Nothing allocated = everyone equally. */
export function raceWeights(mode: Mode, items: Item[], countries: Map<string, Country>): Record<Race, number> {
  const w = Object.fromEntries(RACES.map((r) => [r, 0])) as Record<Race, number>
  for (const { id, pct } of items) {
    if (mode === 'r') w[id as Race] += pct
    else for (const r of RACES) w[r] += (pct * countries.get(id)!.mix[r]) / 100
  }
  const sum = RACES.reduce((s, r) => s + w[r], 0)
  for (const r of RACES) w[r] = sum ? w[r] / sum : 1 / RACES.length
  return w
}

/** 14 weights in FACES order. */
export const faceWeights = (races: Record<Race, number>, male: number) =>
  RACES.flatMap((r) => [(races[r] * male) / 100, (races[r] * (100 - male)) / 100])

export function encode({ mode, items, male }: State) {
  const p = new URLSearchParams({ m: mode, g: String(male) })
  for (const i of items) p.append(i.id, String(i.pct))
  return p.toString()
}

/** Parse a share link. Untrusted: unknown ids are dropped and percentages are re-capped. */
export function decode(hash: string, validIds: (mode: Mode) => Set<string>): State | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  const mode = p.get('m')
  if (mode !== 'r' && mode !== 'n') return null
  const male = Math.max(0, Math.min(100, Math.round(Number(p.get('g')) || 0)))
  const ok = validIds(mode)
  let items: Item[] = []
  for (const [id, v] of p) {
    if (!ok.has(id) || items.some((i) => i.id === id)) continue
    items = setPct([...items, { id, pct: 0 }], id, Number(v) || 0)
  }
  return { mode, items, male }
}

/** 2–4 random picks with a random split of 100%. */
export function randomItems(ids: string[], rand = Math.random): Item[] {
  const pool = [...ids]
  const n = Math.min(pool.length, 2 + Math.floor(rand() * 3))
  // distinct cut points in 1..99, so no pick ends up at 0%
  const nums = Array.from({ length: 99 }, (_, i) => i + 1)
  const cuts = Array.from({ length: n - 1 }, () => nums.splice(Math.floor(rand() * nums.length), 1)[0]).sort((a, b) => a - b)
  const edges = [0, ...cuts, 100]
  return Array.from({ length: n }, (_, k) => ({
    id: pool.splice(Math.floor(rand() * pool.length), 1)[0],
    pct: edges[k + 1] - edges[k],
  }))
}
