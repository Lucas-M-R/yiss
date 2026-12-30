import { useSupabaseClient } from '../../utils/supabase'
import { requireRouterParam } from '../../utils/params'
import { dbError, getEditableExercises } from '../../utils/duo'
import { isLoadType } from '~~/shared/utils/exercise-review'
import type { TablesUpdate } from '~~/shared/types/database.types'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const id = requireRouterParam(event, 'id')
  const body = await readBody(event)
  const supabase = useSupabaseClient()

  const editable = await getEditableExercises(supabase, session.user.id)
  const exercise = editable.find(e => e.id === id)
  if (!exercise) throw createError({ statusCode: 404, message: 'Exercice introuvable ou non modifiable' })

  const updates: TablesUpdate<'exercises'> = {}

  if (body?.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!name) throw createError({ statusCode: 400, message: 'Nom requis' })
    // unique(name, created_by) misses names that differ by case or by owner
    if (name !== exercise.name && editable.some(e => e.id !== id && e.name.toLowerCase() === name.toLowerCase())) {
      throw createError({ statusCode: 409, message: `« ${name} » existe déjà : fusionne plutôt les deux exercices` })
    }
    updates.name = name
  }

  if (body?.load_type !== undefined) {
    if (body.load_type !== null && !isLoadType(body.load_type)) throw createError({ statusCode: 400, message: 'Matériel invalide' })
    updates.load_type = body.load_type
  }

  if (body?.bar_weight_kg !== undefined) {
    if (typeof body.bar_weight_kg !== 'number' || !(body.bar_weight_kg >= 0 && body.bar_weight_kg <= 100)) {
      throw createError({ statusCode: 400, message: 'Poids de barre invalide' })
    }
    updates.bar_weight_kg = body.bar_weight_kg
  }

  if (body?.category !== undefined && body.category !== exercise.category) {
    if (body.category !== 'strength' && body.category !== 'cardio') throw createError({ statusCode: 400, message: 'Catégorie invalide' })
    // Values of the other category would stay in the database but no longer be displayed
    const query = supabase
      .from('session_sets')
      .select('id, session_exercises!inner(exercise_id)', { count: 'exact', head: true })
      .eq('session_exercises.exercise_id', id)
    const { count, error } = await (body.category === 'cardio'
      ? query.or('reps.not.is.null,weight_kg.not.is.null')
      : query.not('duration_sec', 'is', null))
    if (error) throw dbError(error)
    if (count) throw createError({ statusCode: 409, message: `Catégorie non modifiable : ${count} séries sont déjà saisies dans l’autre format` })
    updates.category = body.category
  }

  if (!Object.keys(updates).length) throw createError({ statusCode: 400, message: 'Aucun champ à mettre à jour' })

  const { data, error } = await supabase.from('exercises').update(updates).eq('id', id).select().single()
  if (error?.code === '23505') throw createError({ statusCode: 409, message: 'Un exercice porte déjà ce nom' })
  if (error) throw dbError(error)
  return data
})
