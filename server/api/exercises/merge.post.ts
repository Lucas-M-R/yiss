import { useSupabaseClient } from '../../utils/supabase'
import { dbError, getEditableExercises } from '../../utils/duo'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const body = await readBody(event)
  const targetId = body?.target_id
  const sourceIds: unknown = body?.source_ids
  if (typeof targetId !== 'string' || !Array.isArray(sourceIds) || !sourceIds.length || sourceIds.includes(targetId)) {
    throw createError({ statusCode: 400, message: 'Fusion invalide' })
  }

  const supabase = useSupabaseClient()
  const editable = new Map((await getEditableExercises(supabase, session.user.id)).map(e => [e.id, e]))
  const target = editable.get(targetId)
  const sources = sourceIds.map(id => editable.get(id))
  if (!target || sources.some(s => !s)) throw createError({ statusCode: 404, message: 'Exercice introuvable ou non modifiable' })
  // Cardio sets have a duration, strength ones reps and a load: they would no longer be displayed
  if (sources.some(s => s!.category !== target.category)) {
    throw createError({ statusCode: 409, message: 'Impossible de fusionner un exercice de force et un exercice cardio' })
  }

  const { error } = await supabase.rpc('merge_exercises', { target_id: targetId, source_ids: sourceIds })
  if (error) throw dbError(error)
  return { success: true }
})
