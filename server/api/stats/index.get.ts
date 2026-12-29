import { useSupabaseClient } from '../../utils/supabase'
import { fetchAll } from '../../utils/duo'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const query = getQuery(event)
  const supabase = useSupabaseClient()

  const { data: me } = await supabase
    .from('users')
    .select('partner_id')
    .eq('id', session.user.id)
    .single()

  const allowedUserIds = [session.user.id, me?.partner_id].filter((id): id is string => !!id)

  // Period filter
  const periodMap: Record<string, string> = {
    '7d': new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10),
    '30d': new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
    '3m': new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10),
    '1y': new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10),
  }
  const fromDate = query.period && periodMap[query.period as string] ? periodMap[query.period as string] : null

  let q = supabase
    .from('exercise_stats')
    .select('*')
    .in('user_id', allowedUserIds)
    .order('session_date', { ascending: true })
    // Unique together, as reading by pages requires
    .order('user_id').order('exercise_id')

  if (query.exercise_id) q = q.eq('exercise_id', query.exercise_id as string)
  if (query.user_id) q = q.eq('user_id', query.user_id as string)
  if (fromDate) q = q.gte('session_date', fromDate)

  // If filtering by program: only the dates of our sessions made from one of its days
  if (query.program_id) {
    const { data: programSessions } = await supabase
      .from('sessions')
      .select('session_date, program_days!inner(program_id)')
      .eq('program_days.program_id', String(query.program_id))
      .in('created_by', allowedUserIds)
    // An empty list filters everything out, as it should when the program was never done
    q = q.in('session_date', programSessions?.map(s => s.session_date) ?? [])
  }

  return await fetchAll((from, to) => q.range(from, to))
})
