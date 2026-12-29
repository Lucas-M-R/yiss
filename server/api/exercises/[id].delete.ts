import { useSupabaseClient } from '../../utils/supabase'
import { requireRouterParam } from '../../utils/params'
import { dbError, getEditableExercises } from '../../utils/duo'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const id = requireRouterParam(event, 'id')
  const supabase = useSupabaseClient()
  if (!(await getEditableExercises(supabase, session.user.id)).some(e => e.id === id)) {
    throw createError({ statusCode: 404, message: 'Exercice introuvable ou non modifiable' })
  }

  // Deleting cascades to the sessions and programs using it, and wipes their sets
  const [inSessions, inPrograms] = await Promise.all([
    supabase.from('session_exercises').select('id', { count: 'exact', head: true }).eq('exercise_id', id),
    supabase.from('program_day_exercises').select('id', { count: 'exact', head: true }).eq('exercise_id', id)
  ])
  const readError = inSessions.error ?? inPrograms.error
  if (readError) throw dbError(readError)
  if (inSessions.count || inPrograms.count) {
    throw createError({
      statusCode: 409,
      message: `Utilisé dans ${inSessions.count} séance(s) et ${inPrograms.count} jour(s) de programme : fusionne-le avec un autre exercice pour garder l’historique`
    })
  }

  const { error } = await supabase.from('exercises').delete().eq('id', id)
  if (error) throw dbError(error)
  return { success: true }
})
