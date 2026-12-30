// Detection of badly entered exercises: values that don't fit the rest of the history,
// loads noted with another convention, and near-duplicate names.
// Pure functions, shared by the review pages and the AI prompt.

export type LoadType = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bodyweight' | 'other'
export type ReviewStatus = 'ok' | 'excluded' | null

export interface ReviewExercise {
  id: string
  name: string
  category: string
  created_by: string | null
  load_type: LoadType | null
  bar_weight_kg: number
}

export interface SetValues {
  reps: number | null
  weight_kg: number | null
  duration_sec: number | null
  review_status: ReviewStatus
}

export interface ReviewSet extends SetValues {
  id: string
  set_number: number
}

// The sets of one person, for one exercise of one session
export interface ReviewEntry {
  session_exercise_id: string
  exercise_id: string
  user_id: string
  session_date: string
  is_superset?: boolean
  sets: ReviewSet[]
}

export interface SetChange extends SetValues {
  id: string
}

export type IssueKind = 'one_side' | 'no_bar' | 'both_dumbbells' | 'high' | 'low' | 'missing' | 'swapped' | 'category'

export interface ReviewIssue {
  key: string
  kind: IssueKind
  message: string
  entry: ReviewEntry
  sets: ReviewSet[] // the suspicious sets
  fix: SetChange[] | null // null when the right value can't be guessed
  unsure?: boolean // the fix has another likely explanation: never applied in bulk
}

// ── Load conventions ──────────────────────────────────────────────────────────

export function normalizeName(name: string): string {
  return name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

// Search: ignores case, accents and punctuation, and accepts the words in any order.
// Near-identical names match too ("Squats" finds "Squat"), so that the exercise is found
// rather than created a second time.
export function matchesSearch(name: string, search: string): boolean {
  const target = normalizeName(name)
  return normalizeName(search).split(' ').every(word => target.includes(word)) || areSimilarNames(name, search)
}

// What the exercise is done with, which tells how its load is noted
export const LOAD_TYPES: { value: LoadType; label: string; note: string }[] = [
  { value: 'barbell', label: 'Barre', note: 'total, barre incluse' },
  { value: 'dumbbell', label: 'Haltères', note: 'poids d’un seul' },
  { value: 'cable', label: 'Poulie', note: 'poids affiché' },
  { value: 'machine', label: 'Machine', note: 'poids affiché, ou disques des deux côtés' },
  { value: 'bodyweight', label: 'Poids du corps', note: 'lest, ou négatif avec élastique' },
  { value: 'other', label: 'Autre', note: 'poids affiché' }
]
export const isLoadType = (v: unknown): v is LoadType => LOAD_TYPES.some(t => t.value === v)
export const loadTypeLabel = (type: LoadType) => LOAD_TYPES.find(t => t.value === type)!.label

export function guessLoadType(name: string): LoadType | null {
  const n = normalizeName(name)
  if (/haltere|dumbbell|\bdb\b/.test(n)) return 'dumbbell'
  if (/poulie|cable|corde/.test(n)) return 'cable'
  if (/machine|smith|presse|leg press|leg curl|leg extension|(chest|shoulder) press|pec deck/.test(n)) return 'machine'
  if (/kettlebell/.test(n)) return 'other'
  if (/traction|pull up|chin up|muscle up|pompe|push up|\bdips?\b|suspendu|gainage|planche|\bl sit\b|front lever|dead hang|pistol/.test(n)) {
    return /assis/.test(n) ? 'machine' : 'bodyweight'
  }
  if (/tirage/.test(n)) return 'cable'
  // Dumbbell, kettlebell, bar or machine: the name alone doesn't tell
  if (/bulgar|goblet|gobelet|hack/.test(n) && !/barre|barbell/.test(n)) return null
  if (/barre|barbell|squat|souleve de terre|deadlift|developpe (couche|militaire)|bench press|hip thrust/.test(n)) return 'barbell'
  return null
}

// No load is the body weight, and a negative one the help of a band: both are normal there.
// "other" was the only choice for these exercises at first.
// Phones only offer the minus key without inputmode="decimal"
export function isBodyweight(ex: { name: string; load_type?: string | null }): boolean {
  return effectiveLoadType(ex) === 'bodyweight' || (ex.load_type === 'other' && guessLoadType(ex.name) === 'bodyweight')
}

export function effectiveLoadType(ex: { name: string; load_type?: string | null }): LoadType | null {
  return (ex.load_type as LoadType | null | undefined) ?? guessLoadType(ex.name)
}

export function loadHint(ex: { name: string; category: string; load_type?: string | null; bar_weight_kg?: number }): string | null {
  if (ex.category === 'cardio') return null
  const type = effectiveLoadType(ex)
  const guessed = ex.load_type ? '' : ' (supposé)'
  if (type === 'barbell') {
    // A bar of 0 kg means that its weight is unknown: only the plates are counted
    return (ex.bar_weight_kg === 0 ? 'Disques des deux côtés, sans la barre' : `Total, barre incluse (${ex.bar_weight_kg ?? 20} kg)`) + guessed
  }
  if (type === 'dumbbell') return `Poids d’un seul haltère${guessed}`
  if (type === 'bodyweight') return `Lest, ou négatif avec élastique${guessed}`
  return null
}

const round = (n: number) => Math.round(n * 100) / 100

// Plates of both sides noted without the bar: the gap is small enough to be a lighter
// session, so both the previous and the next session must sit exactly one bar higher
function looksWithoutBar(points: Point[], p: Point, bar: number): boolean {
  const byDate = [...points].sort((a, b) => a.time - b.time)
  const i = byDate.indexOf(p)
  return [byDate[i - 1], byDate[i + 1]].every(o =>
    o && Math.abs(o.time - p.time) <= NEIGHBOUR_DAYS * DAY && similarReps(o, p) && Math.abs(o.value - (p.value + bar)) <= 2.5)
}

export const sideToTotal = (weight: number, bar: number) => round(2 * weight + bar)

function toChange(set: ReviewSet, values: Partial<SetValues>): SetChange {
  const { id, reps, weight_kg, duration_sec, review_status } = set
  return { id, reps, weight_kg, duration_sec, review_status, ...values }
}

// ── Issues ────────────────────────────────────────────────────────────────────

const DAY = 86400000
const NEIGHBOUR_DAYS = 60
const NEIGHBOUR_COUNT = 10
const TOLERANCE = 0.15

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

const near = (a: number, b: number) => Math.abs(a - b) <= TOLERANCE * b

interface Point { entry: ReviewEntry; time: number; value: number }

// Heavy and light sessions may alternate: only sessions with about as many repetitions
// on their heaviest set tell whether a load is unusual
const SIMILAR_REPS = 3
const topReps = (p: Point) => Math.max(0, ...p.entry.sets.filter(s => s.weight_kg === Math.max(...p.entry.sets.map(o => o.weight_kg ?? 0))).map(s => s.reps ?? 0))
const similarReps = (a: Point, b: Point) => Math.abs(topReps(a) - topReps(b)) <= SIMILAR_REPS

function neighbours(points: Point[], p: Point): Point[] {
  return points
    .filter(o => o !== p && Math.abs(o.time - p.time) <= NEIGHBOUR_DAYS * DAY)
    .sort((a, b) => Math.abs(a.time - p.time) - Math.abs(b.time - p.time))
    .slice(0, NEIGHBOUR_COUNT)
}

function makePoints(entries: ReviewEntry[], valueOf: (e: ReviewEntry) => number): Point[] {
  return entries
    .map(entry => ({ entry, time: Date.parse(entry.session_date), value: valueOf(entry) }))
    .filter(p => p.value > 0)
}

// Other sessions sit where the converted value would be, and few in between: two
// conventions are mixed. Many values in between would be a genuine progression.
function supportsConversion(value: number, converted: number, others: Point[]): boolean {
  const matches = others.filter(o => near(o.value, converted)).length
  const [low, high] = value < converted ? [value, converted] : [converted, value]
  const between = others.filter(o => o.value > low * (1 + TOLERANCE) && o.value < high * (1 - TOLERANCE)).length
  return matches > 0 && matches > between
}

// Entries of ONE exercise, for any number of users
export function detectIssues(exercise: ReviewExercise, entries: ReviewEntry[]): ReviewIssue[] {
  const issues: ReviewIssue[] = []
  for (const userId of new Set(entries.map(e => e.user_id))) {
    const own = entries
      .filter(e => e.user_id === userId)
      // Excluded sets say nothing about the usual values
      .map(entry => ({ entry, sets: entry.sets.filter(s => s.review_status !== 'excluded') }))
      .filter(e => e.sets.length)
      .map(({ entry, sets }) => ({ ...entry, sets }))
    issues.push(...(exercise.category === 'cardio' ? cardioIssues(own) : strengthIssues(exercise, own)))
  }
  return groupBySession(issues).sort((a, b) => b.entry.session_date.localeCompare(a.entry.session_date))
}

// Three sets with the same problem in one session make one issue
function groupBySession(issues: ReviewIssue[]): ReviewIssue[] {
  const groups = new Map<string, ReviewIssue>()
  for (const i of issues) {
    const key = [i.kind, i.entry.session_exercise_id, i.entry.user_id, i.message, !!i.fix].join('|')
    const group = groups.get(key)
    groups.set(key, group
      ? issue(i.kind, i.entry, [...group.sets, ...i.sets], i.message, group.fix && i.fix && [...group.fix, ...i.fix])
      : i)
  }
  return [...groups.values()]
}

function issue(kind: IssueKind, entry: ReviewEntry, sets: ReviewSet[], message: string, fix: SetChange[] | null = null): ReviewIssue {
  return { key: `${kind}:${sets.map(s => s.id).join()}`, kind, entry, sets, message, fix }
}

function strengthIssues(exercise: ReviewExercise, entries: ReviewEntry[]): ReviewIssue[] {
  const issues: ReviewIssue[] = []
  const loadType = effectiveLoadType(exercise)
  const bar = exercise.bar_weight_kg

  const allSets = entries.flatMap(e => e.sets)
  const repsValues = allSets.filter(s => s.reps).map(s => s.reps!)
  const usualReps = repsValues.length ? median(repsValues) : 0
  const bodyweight = isBodyweight(exercise)
  const usuallyLoaded = !bodyweight && allSets.filter(s => s.weight_kg).length > repsValues.length / 2

  // 1. Whole sessions noted with the other convention
  const points = makePoints(entries, e => Math.max(...e.sets.map(s => s.weight_kg ?? 0)))
  const converted = new Map<Point, number>()
  if (loadType === 'barbell' || loadType === 'dumbbell') {
    const convert = (w: number) => loadType === 'barbell' ? sideToTotal(w, bar) : round(w / 2)
    for (const p of points) {
      const open = p.entry.sets.filter(s => s.weight_kg && s.review_status !== 'ok')
      const top = p.entry.sets.find(s => s.weight_kg === p.value)!
      const comparable = neighbours(points.filter(o => o === p || similarReps(o, p)), p)
      if (top.review_status === 'ok' || !supportsConversion(p.value, convert(p.value), comparable)) continue
      converted.set(p, convert(p.value))
      // A warm-up with the empty bar is a total already
      const wrong = open.filter(s => s.weight_kg === p.value || loadType !== 'barbell' || !bar || s.weight_kg !== bar)
      // Exactly half or double may be a light or heavy session, and only the heaviest load was compared
      const plainRatio = loadType === 'dumbbell' || !bar
      const doubt = plainRatio ? ` Ou séance plus ${loadType === 'dumbbell' ? 'lourde' : 'légère'} ?` : ''
      issues.push({
        ...issue(
          loadType === 'barbell' ? 'one_side' : 'both_dumbbells', p.entry, wrong,
          loadType === 'barbell'
            ? `Sans doute un seul côté : 2 × ${p.value}${bar ? ` + barre de ${bar}` : ''} = ${convert(p.value)} kg.${doubt}`
            : `Sans doute les deux haltères additionnés : ${p.value} ÷ 2 = ${convert(p.value)} kg.${doubt}`,
          wrong.map(s => toChange(s, { weight_kg: convert(s.weight_kg!) }))),
        unsure: plainRatio || open.some(s => s.weight_kg !== p.value)
      })
    }
  }
  // Compare what remains with the values as they will be once converted
  const fixedPoints = points.map(p => ({ ...p, value: converted.get(p) ?? p.value }))

  if (loadType === 'barbell' && bar > 5) {
    for (const p of fixedPoints) {
      const open = p.entry.sets.filter(s => s.weight_kg && s.review_status !== 'ok')
      const isOk = p.entry.sets.some(s => s.weight_kg === p.value && s.review_status === 'ok')
      if (isOk || converted.has(points.find(o => o.entry === p.entry)!) || !looksWithoutBar(fixedPoints, p, bar)) continue
      issues.push({
        ...issue('no_bar', p.entry, open,
          `Barre peut-être oubliée : ${p.value} + ${bar} = ${round(p.value + bar)} kg, comme les séances d’avant et d’après. Ou séance plus légère ?`,
          open.map(s => toChange(s, { weight_kg: round(s.weight_kg! + bar) }))),
        unsure: true
      })
    }
  }

  // 2. Set by set
  for (const entry of entries) {
    const index = points.findIndex(p => p.entry === entry)
    const isConverted = index >= 0 && converted.has(points[index]!)
    const self = fixedPoints[index] ?? { entry, time: Date.parse(entry.session_date), value: 0 }
    const others = neighbours(fixedPoints, self)
    const usual = others.length >= 3 ? median(others.map(o => o.value)) : null
    const top = Math.max(...entry.sets.map(s => s.weight_kg ?? 0))
    const loads = [...new Set(entry.sets.filter(s => s.weight_kg).map(s => s.weight_kg!))]

    for (const s of entry.sets) {
      if (s.review_status === 'ok') continue
      const w = s.weight_kg ?? 0
      const reps = s.reps ?? 0

      if (!w && !reps) {
        if (s.duration_sec) issues.push(issue('category', entry, [s], 'Une durée est notée sur un exercice de force : catégorie à vérifier'))
        continue // otherwise a set that was never filled in
      }
      if (!reps) {
        issues.push(issue('missing', entry, [s], 'Répétitions manquantes : la série ne compte pas dans les stats'))
        continue
      }
      if (!w) {
        if (usuallyLoaded) {
          issues.push(issue('missing', entry, [s], 'Charge manquante',
            loads.length === 1 ? [toChange(s, { weight_kg: loads[0]! })] : null))
        }
        continue
      }
      // One fix at a time per set: its repetitions are checked once the load is corrected
      if (isConverted || (bodyweight && w < 0)) continue
      if (usual && usual > 25 && near(reps, usual) && Math.abs(w - usualReps) <= 4) {
        issues.push(issue('swapped', entry, [s], 'Charge et répétitions sans doute inversées',
          Number.isInteger(w) ? [toChange(s, { reps: w, weight_kg: reps })] : null))
        continue
      }
      if (reps > Math.max(30, 3 * usualReps)) {
        const fix = reps % 10 === 0 && Math.abs(reps / 10 - usualReps) <= 4 ? [toChange(s, { reps: reps / 10 })] : null
        issues.push(issue('high', entry, [s], `${reps} répétitions, contre ${usualReps} d’habitude`, fix))
        continue
      }

      // Another close session at that load: heavy and light sessions alternate
      if (usual && others.some(o => near(o.value, w))) continue
      if (usual ? w > 1.8 * usual && w - usual >= 10 : w > 400) {
        issues.push(issue('high', entry, [s],
          usual ? `${w} kg, contre ${usual} kg sur les séances proches` : `${w} kg : valeur très élevée`,
          usual && near(w / 10, usual) ? [toChange(s, { weight_kg: round(w / 10) })] : null))
      } else if (usual && usual - top >= 5 && top < 0.4 * usual) {
        issues.push(issue('low', entry, [s], `${w} kg, contre ${usual} kg sur les séances proches`,
          near(w * 10, usual) ? [toChange(s, { weight_kg: w * 10 })] : null))
      } else if (w < 0.15 * top && !(usual && top > 1.8 * usual)) {
        issues.push(issue('low', entry, [s], `${w} kg, contre ${top} kg dans la même séance`,
          near(w * 10, top) ? [toChange(s, { weight_kg: w * 10 })] : null))
      }
    }
  }
  return issues
}

function cardioIssues(entries: ReviewEntry[]): ReviewIssue[] {
  const issues: ReviewIssue[] = []
  const points = makePoints(entries, e => median(e.sets.map(s => s.duration_sec ?? 0)))
  for (const entry of entries) {
    const self = points.find(p => p.entry === entry) ?? { entry, time: Date.parse(entry.session_date), value: 0 }
    const others = neighbours(points, self)
    const usual = others.length >= 3 ? median(others.map(o => o.value)) : null
    for (const s of entry.sets) {
      if (s.review_status === 'ok') continue
      if (s.reps || s.weight_kg) {
        issues.push(issue('category', entry, [s], 'Des répétitions ou une charge sur un exercice cardio : catégorie à vérifier'))
        continue
      }
      const d = s.duration_sec
      if (!d || !usual) continue
      const guess = [d * 60, d / 60].find(v => near(v, usual))
      const fix = guess ? [toChange(s, { duration_sec: Math.round(guess) })] : null
      const message = `${formatDuration(d)}, contre ${formatDuration(usual)} sur les séances proches`
      if (d > 3 * usual) issues.push(issue('high', entry, [s], message, fix))
      else if (d < usual / 3) issues.push(issue('low', entry, [s], message, fix))
    }
  }
  return issues
}

export function formatDuration(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`
}

export function formatSet(s: Pick<SetValues, 'reps' | 'weight_kg' | 'duration_sec'>): string {
  if (s.reps == null && s.weight_kg == null) return s.duration_sec != null ? formatDuration(s.duration_sec) : '—'
  return `${s.reps ?? '?'} × ${s.weight_kg != null ? `${s.weight_kg} kg` : '?'}`
}

// ── Duplicates ────────────────────────────────────────────────────────────────

const STOP_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'a', 'au', 'aux', 'avec', 'en', 'sur', 'l', 'd'])
const ALIASES: [RegExp, string][] = [
  [/\bdc\b|\bbench press\b/g, 'developpe couche'],
  [/\bsdt\b|\bdeadlift\b/g, 'souleve terre'],
  [/\bdm\b/g, 'developpe militaire'],
  [/\bdumbbells?\b|\bdb\b/g, 'haltere'],
  [/\bbarbell\b/g, 'barre'],
  [/\bpresse a cuisses?\b|\bleg presse\b/g, 'leg press']
]
// "incliné" and "décliné" are two exercises, not a typo. Compared as beginnings of words
const VARIANTS = ['incline', 'decline', 'assi', 'debout', 'avant', 'arriere', 'adduct', 'abduct', 'intern', 'extern']
const variantOf = (token: string) => VARIANTS.find(v => token.startsWith(v))

function nameTokens(name: string): string[] {
  let n = normalizeName(name)
  for (const [pattern, value] of ALIASES) n = n.replace(pattern, value)
  return n.split(' ').filter(t => t && !STOP_WORDS.has(t)).map(t => t.length > 3 ? t.replace(/[sx]$/, '') : t)
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[b.length]!
}

function isTypo(a: string, b: string): boolean {
  if (variantOf(a) && variantOf(b) && variantOf(a) !== variantOf(b)) return false
  const length = Math.min(a.length, b.length)
  return length >= 4 && editDistance(a, b) <= (length >= 7 ? 2 : 1)
}

// Same words up to order, plurals, typos, and an implicit "barre"
export function areSimilarNames(a: string, b: string): boolean {
  const left = nameTokens(a)
  const right = nameTokens(b)
  if (left.join('') === right.join('')) return true // "pull over" and "pullover"
  for (const same of [(x: string, y: string) => x === y, isTypo]) {
    for (const token of [...left]) {
      const match = right.findIndex(t => same(token, t))
      if (match < 0) continue
      right.splice(match, 1)
      left.splice(left.indexOf(token), 1)
    }
  }
  return [...left, ...right].every(t => t === 'barre')
}

// Two exercises with other equipment are not the same, unless they have the very same name.
// "other" says little: only a bar or dumbbells rule it out
function differentLoads(a: { name: string; load_type?: string | null }, b: { name: string; load_type?: string | null }): boolean {
  const [left, right] = [effectiveLoadType(a), effectiveLoadType(b)]
  const vague = [left, right].includes('other') && ![left, right].some(t => t === 'barbell' || t === 'dumbbell')
  return !!left && !!right && left !== right && !vague && normalizeName(a.name) !== normalizeName(b.name)
}

export function findDuplicates<T extends { id: string; name: string; category: string; load_type?: string | null }>(exercises: T[]): [T, T][] {
  return exercises.flatMap((a, i) => exercises
    .slice(i + 1)
    .filter(b => a.category === b.category && areSimilarNames(a.name, b.name) && !differentLoads(a, b))
    .map((b): [T, T] => [a, b]))
}
