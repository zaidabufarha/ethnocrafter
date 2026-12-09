import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import countriesData from './countries.json'
import { createFace } from './face.ts'
import {
  RACES, RACE_LABEL, addItem, decode, encode, faceWeights, raceWeights, randomItems, removeItem, setPct, total,
  type Country, type Item, type Mode, type Race,
} from './mix.ts'

const COUNTRIES = countriesData as Country[]
const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]))
const ids = (m: Mode): string[] => (m === 'r' ? [...RACES] : COUNTRIES.map((c) => c.code))
const name = (m: Mode, id: string) => (m === 'r' ? RACE_LABEL[id as Race] : BY_CODE.get(id)!.name)
const label = (m: Mode, id: string) => (m === 'r' ? RACE_LABEL[id as Race] : `${BY_CODE.get(id)!.flag} ${BY_CODE.get(id)!.name}`)
// random faces are fully male or fully female; in-between blends only come from the slider
const randomGender = () => (Math.random() < 0.5 ? 0 : 100)
const COLORS: Record<Race, string> = {
  white: '#6C4CF5', black: '#FF4F9A', latino_hispanic: '#FF8A1F', east_asian: '#12B5A5',
  southeast_asian: '#2D8CFF', indian: '#2FB64A', middle_eastern: '#8A7FB0',
}

export default function App() {
  // both modes start from a random mix; a share link overrides its own mode
  const [init] = useState(() => {
    const shared = decode(location.hash, (m) => new Set(ids(m)))
    const lists: Record<Mode, Item[]> = { r: randomItems(ids('r')), n: randomItems(ids('n')) }
    if (shared) lists[shared.mode] = shared.items
    return { mode: shared?.mode ?? ('n' as Mode), male: shared?.male ?? randomGender(), lists }
  })
  const [mode, setMode] = useState<Mode>(init.mode)
  const [lists, setLists] = useState(init.lists)
  const [male, setMale] = useState(init.male)
  const [draw, setDraw] = useState<((w: number[]) => void) | null>(null)
  const [error, setError] = useState(false)
  const [copied, setCopied] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)

  const items = lists[mode]
  const setItems = (f: (l: Item[]) => Item[]) => setLists((ls) => ({ ...ls, [mode]: f(ls[mode]) }))
  const free = 100 - total(items)
  const races = useMemo(() => raceWeights(mode, items, BY_CODE), [mode, items])

  useEffect(() => {
    createFace(canvas.current!).then((d) => setDraw(() => d), () => setError(true))
  }, [])
  useEffect(() => draw?.(faceWeights(races, male)), [draw, races, male])
  // a share link is read once on load, then dropped so a refresh gives a fresh random face
  useEffect(() => history.replaceState(null, '', location.pathname + location.search), [])

  const recipe = items.filter((i) => i.pct > 0)
  const download = () =>
    canvas.current!.toBlob((b) => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(b!)
      a.download = 'ethnocrafter.png'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    })
  const copy = () =>
    navigator.clipboard.writeText(`${location.origin}${location.pathname}#${encode({ mode, items, male })}`).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    })

  return (
    <div className="page">
      <header>
        <h1>Ethnocrafter</h1>
        <p className="tagline">Mix countries or ethnic groups and watch one face blend them.</p>
      </header>

      <main>
        <section className="stage" aria-label="The face">
          <div className="frame">
            <canvas ref={canvas} width={512} height={512} role="img" aria-label="Blended face" />
            {!draw && <p className="frame-msg">{error ? "This browser can't draw the face. WebGL is off or unsupported." : 'Mixing…'}</p>}
          </div>
          <p className="recipe">
            {recipe.length ? recipe.map((i) => `${i.pct}% ${label(mode, i.id)}`).join(' + ') : 'Everyone, averaged'}
          </p>
        </section>

        <section className="panel" aria-label="Mixer">
          <div className="modes" role="group" aria-label="Mix by">
            {(['n', 'r'] as Mode[]).map((m) => (
              <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
                {m === 'n' ? 'Countries' : 'Ethnic groups'}
              </button>
            ))}
          </div>

          <Picker key={mode} mode={mode} taken={items} onAdd={(id) => setItems((l) => addItem(l, id))} />

          {items.length > 0 ? (
            <ul className="items">
              {items.map((i) => (
                <li key={i.id}>
                  <span className="item-name">{label(mode, i.id)}</span>
                  <input
                    type="range" min={0} max={100} value={i.pct}
                    aria-label={`${name(mode, i.id)} share`}
                    style={{ '--v': `${i.pct}%`, '--cap': `${i.pct + free}%` } as CSSProperties}
                    onChange={(e) => setItems((l) => setPct(l, i.id, +e.target.value))}
                  />
                  <output>{i.pct}%</output>
                  <button className="remove" aria-label={`Remove ${name(mode, i.id)}`} onClick={() => setItems((l) => removeItem(l, i.id))}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Add something above to start mixing. Until then, you're looking at all seven groups averaged together.</p>
          )}

          <p className="budget" aria-live="polite">
            Unallocated: <strong>{free}%</strong>
            {items.length > 0 && (free === 100 ? '. Drag a slider up to use it.' : free > 0 ? '. The face scales the rest up to 100%.' : '. Lower a slider to make room for a new one.')}
          </p>

          {mode === 'n' && (
            <figure className="breakdown">
              <figcaption>What that works out to</figcaption>
              <div className="bar" role="img" aria-label={RACES.map((r) => `${RACE_LABEL[r]} ${Math.round(races[r] * 100)}%`).join(', ')}>
                {RACES.map((r) => races[r] > 0 && <span key={r} style={{ flexGrow: races[r], background: COLORS[r] }} />)}
              </div>
              <ul className="legend">
                {RACES.filter((r) => races[r] >= 0.005).map((r) => (
                  <li key={r}>
                    <i style={{ background: COLORS[r] }} />
                    {RACE_LABEL[r]} {Math.round(races[r] * 100)}%
                  </li>
                ))}
              </ul>
            </figure>
          )}

          <div className="gender">
            <label htmlFor="gender">Gender</label>
            <div className="gender-row">
              <span>Male</span>
              <input id="gender" type="range" min={0} max={100} value={100 - male} onChange={(e) => setMale(100 - +e.target.value)}
                aria-valuetext={`${male}% male, ${100 - male}% female`} />
              <span>Female</span>
            </div>
            <p className="gender-read">{male}% male, {100 - male}% female</p>
          </div>

          <div className="actions">
            <button className="primary" onClick={() => { setItems(() => randomItems(ids(mode))); setMale(randomGender()) }}>
              Randomize
            </button>
            <button onClick={copy} aria-live="polite">{copied ? 'Link copied' : 'Copy link'}</button>
            <button onClick={download} disabled={!draw}>Download face</button>
          </div>
        </section>
      </main>

      <footer>
        Faces are averages of 300 photos per group from{' '}
        <a href="https://github.com/joojs/fairface">FairFace</a> (Kärkkäinen &amp; Joo, 2021), used under{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. The photos were aligned, warped and averaged, then sharpened with{' '}
        <a href="https://github.com/sczhou/CodeFormer">CodeFormer</a>. Flag emoji from <a href="https://github.com/jdecked/twemoji">Twemoji</a>, also CC BY 4.0.
      </footer>
    </div>
  )
}

function Picker({ mode, taken, onAdd }: { mode: Mode; taken: Item[]; onAdd: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const s = q.trim().toLowerCase()
  const avail = ids(mode).filter((id) => !taken.some((i) => i.id === id))
  const n = (id: string) => name(mode, id).toLowerCase()
  // names starting with the query first, then names containing it
  const matches = s ? [...avail.filter((id) => n(id).startsWith(s)), ...avail.filter((id) => !n(id).startsWith(s) && n(id).includes(s))] : avail
  const show = open && matches.length > 0
  const add = (id: string) => { onAdd(id); setQ(''); setActive(0); setOpen(false) }

  const activeId = show ? matches[active] : undefined
  useEffect(() => {
    if (activeId) document.getElementById(`pick-${activeId}`)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  return (
    <div className="picker">
      <label htmlFor="pick">{mode === 'n' ? 'Add a country' : 'Add an ethnic group'}</label>
      <div className="combo">
        <input
          id="pick" role="combobox" aria-expanded={show} aria-controls="pick-list" aria-autocomplete="list"
          aria-activedescendant={activeId && `pick-${activeId}`}
          value={q} autoComplete="off"
          placeholder={mode === 'n' ? 'Type a country' : 'Pick a group'}
          onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
            else if (e.key === 'Enter' && show) { e.preventDefault(); add(matches[active]) }
            else if (e.key === 'Escape') setOpen(false)
          }}
        />
        {show && (
          <ul id="pick-list" role="listbox" className="options">
            {matches.map((id, k) => (
              <li
                key={id} id={`pick-${id}`} role="option" aria-selected={k === active}
                onMouseDown={(e) => { e.preventDefault(); add(id) }} // mousedown + preventDefault keeps focus in the input
                onMouseMove={() => k !== active && setActive(k)}
              >
                {label(mode, id)}
              </li>
            ))}
          </ul>
        )}
        {open && s && matches.length === 0 && (
          <p className="options none">No {mode === 'n' ? 'country' : 'group'} matches "{q.trim()}".</p>
        )}
      </div>
    </div>
  )
}
