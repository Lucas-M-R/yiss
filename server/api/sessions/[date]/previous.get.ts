import { useSupabaseClient } from '../../../utils/supabase'
import { requireRouterParam } from '../../../utils/params'

const WEEKS_BACK = 8

// Most recent session (mine or my partner's) on the same weekday within the last weeks,
// to offer "reprendre la séance de lundi dernier" when starting a new one
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const date = requireRouterParam(event, 'date') // YYYY-MM-DD
  const parsed = new Date(`${date}T00:00:00Z`)
  // The round trip rejects impossible dates like 2026-13-01 or 2026-02-31
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw createError({ statusCode: 400, message: 'Date invalide' })
  }

  const sameWeekdayDates = Array.from({ length: WEEKS_BACK }, (_, i) => {
    const d = new Date(parsed)
    d.setUTCDate(d.getUTCDate() - 7 * (i + 1))
    return d.toISOString().slice(0, 10)
  })

  const supabase = useSupabaseClient()
  const { data: me } = await supabase
    .from('users').select('partner_id').eq('id', session.user.id).single()
  const userIds = [session.user.id, me?.partner_id].filter((id): id is string => !!id)

  const { data, error } = await supabase
    .from('sessions')
    .select('id, session_date, exercises:session_exercises(exercise_id, sets_count, sort_order, exercise:exercise_id(name))')
    .in('session_date', sameWeekdayDates)
    .in('created_by', userIds)
    .order('session_date', { ascending: false })

  if (error) throw createError({ statusCode: 500, message: error.message })

  const previous = (data ?? []).find(s => s.exercises?.length)
  if (!previous) return null

  return {
    id: previous.id,
    session_date: previous.session_date,
    exercises: [...previous.exercises]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(e => ({ exercise_id: e.exercise_id, name: (e.exercise as unknown as { name: string } | null)?.name ?? '', sets_count: e.sets_count }))
  }
})
