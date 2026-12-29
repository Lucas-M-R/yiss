import { useSupabaseClient } from '../../../utils/supabase'
import { requireRouterParam } from '../../../utils/params'
import { getDuoIds } from '../../../utils/duo'

// Adds the exercises of an earlier session to one already started, after its own.
// Exercises already there are left alone, so nothing entered is lost or duplicated.
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const date = requireRouterParam(event, 'date')
  const body = await readBody(event)
  const { session_id: targetId, from_session_id: sourceId } = body ?? {}
  if (typeof targetId !== 'string' || typeof sourceId !== 'string' || targetId === sourceId) {
    throw createError({ statusCode: 400, message: 'Séance à reprendre non précisée' })
  }

  const supabase = useSupabaseClient()
  const { data: sessions, error } = await supabase
    .from('sessions')
    .select('id, session_date, program_day_id, session_exercises(exercise_id, sets_count, sort_order, is_superset)')
    .in('id', [targetId, sourceId])
    .in('created_by', await getDuoIds(supabase, session.user.id))
  if (error) throw createError({ statusCode: 500, message: error.message })

  const target = sessions.find(s => s.id === targetId && s.session_date === date)
  const source = sessions.find(s => s.id === sourceId)
  if (!target || !source) throw createError({ statusCode: 404, message: 'Séance introuvable' })

  const present = new Set(target.session_exercises.map(e => e.exercise_id))
  const lastOrder = Math.max(-1, ...target.session_exercises.map(e => e.sort_order))
  const missing = source.session_exercises
    .filter(e => !present.has(e.exercise_id))
    .sort((a, b) => a.sort_order - b.sort_order)

  if (missing.length) {
    const { error: insertError } = await supabase.from('session_exercises').insert(missing.map((e, i) => ({
      session_id: target.id,
      exercise_id: e.exercise_id,
      sets_count: e.sets_count,
      sort_order: lastOrder + 1 + i,
      is_superset: e.is_superset
    })))
    if (insertError) throw createError({ statusCode: 500, message: insertError.message })
  }
  // Keeps the link with the program, as when the session is copied at the start
  if (!target.program_day_id && source.program_day_id) {
    await supabase.from('sessions').update({ program_day_id: source.program_day_id }).eq('id', target.id)
  }
  return { added: missing.length }
})
