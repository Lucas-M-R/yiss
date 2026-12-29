import { useSupabaseClient } from '../../utils/supabase'
import { fetchAll } from '../../utils/duo'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const supabase = useSupabaseClient()
  const { data: me } = await supabase
    .from('users').select('partner_id').eq('id', session.user.id).single()

  const allowedUserIds = [session.user.id, me?.partner_id].filter((id): id is string => !!id)

  const data = await fetchAll((from, to) => supabase
    .from('exercise_stats')
    .select('exercise_id, exercise_name')
    .in('user_id', allowedUserIds)
    .order('exercise_name').order('exercise_id').order('user_id').order('session_date')
    .range(from, to))

  // Deduplicate by exercise_id
  const seen = new Set()
  const unique = data.filter(row => {
    if (seen.has(row.exercise_id)) return false
    seen.add(row.exercise_id)
    return true
  })
  return unique
})
