import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addItem, setPct, removeItem, total, raceWeights, faceWeights, encode, decode, randomItems, type Country } from './mix.ts'

test('slider budget: first 100, second splits 50/50, later 0, capped at unallocated, never moves others', () => {
  let items = addItem([], 'MX')
  assert.deepEqual(items, [{ id: 'MX', pct: 100 }])
  items = addItem(items, 'CN')
  assert.deepEqual(items, [{ id: 'MX', pct: 50 }, { id: 'CN', pct: 50 }])
  assert.equal(addItem(items, 'CN'), items) // duplicates ignored
  items = addItem(items, 'US')
  assert.deepEqual(items[2], { id: 'US', pct: 0 })
  items = setPct(items, 'US', 30) // no room yet
  assert.equal(items[2].pct, 0)
  items = removeItem(items, 'US')
  items = setPct(items, 'MX', 40)
  items = setPct(items, 'CN', 90) // caps at the free 60
  assert.deepEqual(items, [{ id: 'MX', pct: 40 }, { id: 'CN', pct: 60 }])
  items = removeItem(items, 'MX')
  assert.equal(total(items), 60)
  assert.deepEqual(addItem([], 'X'), [{ id: 'X', pct: 100 }])
})

test('nationality mixes sum country mixes by slider and normalize', () => {
  const mix = (o: Partial<Country['mix']>) => ({ white: 0, black: 0, latino_hispanic: 0, east_asian: 0, southeast_asian: 0, indian: 0, middle_eastern: 0, ...o })
  const countries = new Map<string, Country>([
    ['A', { code: 'A', name: 'A', flag: '', mix: mix({ white: 100 }) }],
    ['B', { code: 'B', name: 'B', flag: '', mix: mix({ white: 50, black: 50 }) }],
  ])
  const w = raceWeights('n', [{ id: 'A', pct: 30 }, { id: 'B', pct: 20 }], countries) // 50% unallocated
  assert.ok(Math.abs(w.white - 0.8) < 1e-9 && Math.abs(w.black - 0.2) < 1e-9)
  const f = faceWeights(w, 25)
  assert.ok(Math.abs(f.reduce((a, b) => a + b) - 1) < 1e-9)
  assert.ok(Math.abs(f[0] - 0.2) < 1e-9 && Math.abs(f[1] - 0.6) < 1e-9)
  assert.ok(Math.abs(raceWeights('r', [], countries).indian - 1 / 7) < 1e-9)
})

test('share link round-trips and rejects junk', () => {
  const valid = () => new Set(['MX', 'CN', 'US'])
  const s = { mode: 'n' as const, items: [{ id: 'MX', pct: 40 }, { id: 'CN', pct: 30 }, { id: 'US', pct: 30 }], male: 60 }
  assert.deepEqual(decode('#' + encode(s), valid), s)
  const bad = decode('m=n&g=999&MX=90&EVIL=5&CN=50&MX=10', valid)!
  assert.deepEqual(bad, { mode: 'n', male: 100, items: [{ id: 'MX', pct: 90 }, { id: 'CN', pct: 10 }] })
  assert.equal(decode('m=zzz', valid), null)
})

test('randomize gives 2-4 distinct nonzero picks summing to 100', () => {
  for (let k = 0; k < 2000; k++) {
    const r = randomItems(['a', 'b', 'c', 'd', 'e'])
    assert.ok(r.length >= 2 && r.length <= 4 && total(r) === 100 && new Set(r.map((i) => i.id)).size === r.length)
    assert.ok(r.every((i) => i.pct > 0), JSON.stringify(r))
  }
})
