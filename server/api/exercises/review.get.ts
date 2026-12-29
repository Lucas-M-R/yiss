import { useSupabaseClient } from '../../utils/supabase'
import { dbError, fetchAll, getDuoIds, getVisibleExercises } from '../../utils/duo'
import type { ReviewEntry, ReviewExercise, ReviewStatus } from '~~/shared/utils/exercise-review'

// Every exercise of the duo with its whole history, to check and correct it.
// ?exercise_id= limits the history (not the list of exercises) to one exercise.
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const exerciseId = getQuery(event).exercise_id as string | undefined
  const supabase = useSupabaseClient()
  const duo = await getDuoIds(supabase, session.user.id)

  const [exercises, { data: users, error }, sets] = await Promise.all([
    getVisibleExercises(supabase, session.user.id),
    supabase.from('users').select('id, display_name').in('id', duo),
    fetchAll((from, to) => {
      const query = supabase
        .from('session_sets')
        .select('id, session_exercise_id, user_id, set_number, reps, weight_kg, duration_sec, review_status, session_exercises!inner(exercise_id, is_superset, sessions!inner(session_date))')
        .in('user_id', duo)
        .order('id')
        .range(from, to)
      return exerciseId ? query.eq('session_exercises.exercise_id', exerciseId) : query
    })
  ])
  if (error) throw dbError(error)

  const entries = new Map<string, ReviewEntry>()
  for (const { session_exercise_id, user_id, session_exercises, ...set } of sets) {
    const key = `${session_exercise_id}:${user_id}`
    const entry = entries.get(key) ?? {
      session_exercise_id,
      user_id,
      exercise_id: session_exercises.exercise_id,
      session_date: session_exercises.sessions.session_date,
      is_superset: session_exercises.is_superset,
      sets: []
    }
    entry.sets.push({ ...set, review_status: set.review_status as ReviewStatus })
    entries.set(key, entry)
  }
  for (const entry of entries.values()) entry.sets.sort((a, b) => a.set_number - b.set_number)

  return {
    exercises: (exercises as ReviewExercise[]).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    entries: [...entries.values()].sort((a, b) => b.session_date.localeCompare(a.session_date)),
    // Same order as the duo: me first
    users: duo.map(id => users!.find(u => u.id === id)!).filter(Boolean)
  }
})
