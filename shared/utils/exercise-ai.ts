import type { LoadType, ReviewEntry, ReviewExercise, SetChange } from './exercise-review'
import { detectIssues, effectiveLoadType, isLoadType, sideToTotal } from './exercise-review'

// Round trip with a chat AI by copy and paste. References are derived from the ids, so
// a reply still resolves after a page reload, and nothing personal leaves the app.

const RECENT_LINES = 15

const exerciseRef = (e: { id: string }) => `E${e.id.slice(0, 8)}`

function lineRefs(entries: ReviewEntry[], userIds: string[]) {
  return entries.map(e => ({ entry: e, ref: `L${e.session_exercise_id.slice(0, 8)}${userIds.indexOf(e.user_id) === 0 ? 'A' : 'B'}` }))
}

const weights = (e: ReviewEntry) => e.sets.map(s => s.weight_kg)

export function buildAiPrompt(exercises: ReviewExercise[], entries: ReviewEntry[], userIds: string[]): string {
  const lines = exercises.map((ex) => {
    const own = entries
      .filter(e => e.exercise_id === ex.id && e.sets.some(s => s.reps != null || s.weight_kg != null || s.duration_sec != null))
      .sort((a, b) => b.session_date.localeCompare(a.session_date))
    const flagged = new Set(detectIssues(ex, own).map(i => `${i.entry.session_exercise_id}:${i.entry.user_id}`))
    // The recent history of each person gives the context, the suspicious lines are always there
    const shown = own.filter(e => flagged.has(`${e.session_exercise_id}:${e.user_id}`)
      || own.filter(o => o.user_id === e.user_id).indexOf(e) < RECENT_LINES)
    const type = ex.load_type ?? 'inconnu'
    const header = `## ${exerciseRef(ex)} | ${ex.name} | ${ex.category} | charge: ${type}${effectiveLoadType(ex) === 'barbell' ? ` (barre ${ex.bar_weight_kg} kg)` : ''} | ${own.length} lignes, ${shown.length} affichées`
    return [header, ...lineRefs(shown, userIds).map(({ entry, ref }) =>
      `${ref} ${entry.session_date}${entry.is_superset ? ' (superset)' : ''} : ${entry.sets.map((s) => {
        const value = s.reps == null && s.weight_kg == null && s.duration_sec != null
          ? `${s.duration_sec}s`
          : `${s.reps ?? '?'}x${s.weight_kg ?? '?'}`
        return value + (s.review_status === 'excluded' ? '(exclue)' : s.review_status === 'ok' ? '(vérifiée)' : '')
      }).join(' ')}${flagged.has(`${entry.session_exercise_id}:${entry.user_id}`) ? ' ⚠' : ''}`)].join('\n')
  })

  return `Tu nettoies l'historique de musculation de deux personnes (A et B, dernière lettre de la référence de ligne).

Conventions voulues :
- barbell (barre) : poids TOTAL, barre incluse. Erreur fréquente : un seul côté noté. Ex. 50 noté au lieu de 2×50+20 = 120. Autre erreur : les disques des deux côtés sans la barre (100 au lieu de 120). Si la barre est à 0 kg, son poids est inconnu : le total voulu est celui des disques seuls, des deux côtés.
- dumbbell (haltères) : poids d'UN haltère. Erreur fréquente : les deux additionnés.
- cable (poulie) et machine : poids affiché, ou disques des deux côtés sur une machine à disques.
- bodyweight (poids du corps) : lest seulement. 0 ou "?" = sans lest, charge négative = aide d'un élastique. Ce ne sont pas des erreurs.
- other : poids affiché (kettlebell…).

Chaque ligne = une séance, séries au format répétitions x kg, dans l'ordre. "?" = valeur manquante, ⚠ = ligne jugée suspecte par l'app (elle peut se tromper), (superset) = fait en superset : une charge plus légère y est normale.

Propose :
1. des intitulés clairs et homogènes en français (matériel précisé s'il est connu), la catégorie et le matériel ("charge") ;
2. les fusions d'exercices réellement identiques. Ne fusionne jamais barre et haltères, ni incliné et couché ;
3. les lignes à corriger, en comparant chaque personne à elle-même et aux dates proches. Une progression, une décharge ou un échauffement ne sont pas des erreurs. Dans le doute, ne propose rien.

Réponds UNIQUEMENT avec ce JSON, sans les éléments qui ne changent pas :
{
  "exercices": [{ "ref": "E…", "nom": "…", "categorie": "strength|cardio", "charge": "barbell|dumbbell|cable|machine|bodyweight|other", "raison": "…" }],
  "fusions": [{ "garder": "E…", "supprimer": ["E…"], "raison": "…" }],
  "series": [{ "ref": "L…", "avant": [50, 50, 50], "action": "…", "serie": 1, "reps": 10, "kg": 120, "raison": "…" }]
}
- "avant" est obligatoire : recopie les kg de toutes les séries de la ligne, null pour "?" ou une durée.
- "action" : "un_cote_vers_total" (2×kg + barre), "ajouter_barre" (kg + barre), "diviser_par_2", "exclure" (fausse mais irrécupérable), ou "valeurs" (avec reps et/ou kg).
- "serie" : numéro de la série dans la ligne en partant de 1 ; à omettre pour viser toute la ligne, obligatoire avec "valeurs".
- "nom", "categorie" et "charge" sont optionnels : ne mets que ce qui change.

Données :

${lines.join('\n\n')}
`
}

export interface AiExerciseChange { exercise: ReviewExercise; name?: string; category?: string; load_type?: LoadType; reason: string }
export interface AiMerge { target: ReviewExercise; sources: ReviewExercise[]; reason: string }
export interface AiSetChange { entry: ReviewEntry; exercise: ReviewExercise; changes: SetChange[]; reason: string }
export interface AiReply { exercises: AiExerciseChange[]; merges: AiMerge[]; sets: AiSetChange[]; rejected: string[] }

const asArray = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []
const asText = (v: unknown) => typeof v === 'string' ? v.trim() : ''

// Never trusts the reply: whatever doesn't match the current data lands in `rejected`
export function parseAiReply(text: string, exercises: ReviewExercise[], entries: ReviewEntry[], userIds: string[]): AiReply {
  let json: unknown
  try {
    json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  } catch {
    throw new Error('JSON introuvable ou incomplet dans la réponse. Recolle-la en entier.')
  }
  const root = json as Record<string, unknown>
  const reply: AiReply = { exercises: [], merges: [], sets: [], rejected: [] }
  const reject = (ref: unknown, why: string) => { reply.rejected.push(`${asText(ref) || '?'} : ${why}`) }

  const findExercise = (ref: unknown) => {
    const found = exercises.filter(e => exerciseRef(e) === ref)
    return found.length === 1 ? found[0]! : null
  }

  for (const item of asArray(root.exercices)) {
    const exercise = findExercise(item.ref)
    if (!exercise) { reject(item.ref, 'exercice inconnu'); continue }
    const change: AiExerciseChange = { exercise, reason: asText(item.raison) }
    const name = asText(item.nom)
    if (name && name !== exercise.name) change.name = name
    if ((item.categorie === 'strength' || item.categorie === 'cardio') && item.categorie !== exercise.category) change.category = item.categorie
    if (isLoadType(item.charge) && item.charge !== exercise.load_type) change.load_type = item.charge
    if (change.name || change.category || change.load_type) reply.exercises.push(change)
  }

  const merged = new Set<string>()
  const targets = new Set<string>()
  for (const item of asArray(root.fusions)) {
    const target = findExercise(item.garder)
    const sources = Array.isArray(item.supprimer) ? item.supprimer.map(findExercise) : []
    if (!target || !sources.length || sources.some(s => !s)) { reject(item.garder, 'fusion avec un exercice inconnu'); continue }
    const valid = [...new Set(sources as ReviewExercise[])]
    if (merged.has(target.id) || valid.some(s => s.id === target.id || merged.has(s.id) || targets.has(s.id))) {
      reject(item.garder, 'fusions contradictoires')
      continue
    }
    if (valid.some(s => s.category !== target.category)) { reject(item.garder, 'fusion entre force et cardio'); continue }
    targets.add(target.id)
    valid.forEach(s => merged.add(s.id))
    reply.merges.push({ target, sources: valid, reason: asText(item.raison) })
  }

  const refs = lineRefs(entries, userIds)
  const touched = new Set<string>()
  for (const item of asArray(root.series)) {
    const found = refs.filter(r => r.ref === item.ref)
    const entry = found.length === 1 ? found[0]!.entry : null
    const exercise = entry && exercises.find(e => e.id === entry.exercise_id)
    if (!entry || !exercise) { reject(item.ref, 'ligne inconnue'); continue }
    // Protects from invented lines, and from converting twice when a reply is pasted again
    if (JSON.stringify(item.avant) !== JSON.stringify(weights(entry))) { reject(item.ref, 'les valeurs ont changé ou ont été mal recopiées'); continue }

    let sets = entry.sets
    if (item.serie != null) {
      const set = entry.sets[Number(item.serie) - 1]
      if (!set) { reject(item.ref, 'série inexistante'); continue }
      sets = [set]
    }
    if (sets.some(s => touched.has(s.id))) { reject(item.ref, 'série déjà corrigée par une autre proposition'); continue }

    const convert = (fn: (w: number) => number): SetChange[] => sets
      // A set excluded on purpose stays so, unless it is the one targeted
      .filter(s => s.weight_kg && (item.serie != null || s.review_status !== 'excluded'))
      .map(({ set_number: _, ...s }) => ({ ...s, weight_kg: fn(s.weight_kg!), review_status: null }))
    let changes: SetChange[] = []
    if (item.action === 'un_cote_vers_total') changes = convert(w => sideToTotal(w, exercise.bar_weight_kg))
    else if (item.action === 'ajouter_barre' && exercise.bar_weight_kg > 0) changes = convert(w => Math.round((w + exercise.bar_weight_kg) * 100) / 100)
    else if (item.action === 'diviser_par_2') changes = convert(w => Math.round(w * 50) / 100)
    else if (item.action === 'exclure') changes = sets.map(({ set_number: _, ...s }) => ({ ...s, review_status: 'excluded' }))
    else if (item.action === 'valeurs' && item.serie != null) {
      const { set_number: _, ...set } = sets[0]!
      const reps = item.reps ?? set.reps
      const kg = item.kg ?? set.weight_kg
      const valid = (v: unknown, max: number, min = 0) => v === null || (typeof v === 'number' && v >= min && v <= max)
      if (valid(reps, 1000) && (reps === null || Number.isInteger(reps)) && valid(kg, 1000, -200)) {
        changes = [{ ...set, reps: reps as number | null, weight_kg: kg as number | null, review_status: null }]
      }
    }
    if (!changes.length) { reject(item.ref, 'action inapplicable'); continue }
    changes.forEach(c => touched.add(c.id))
    reply.sets.push({ entry, exercise, changes, reason: asText(item.raison) })
  }
  return reply
}
