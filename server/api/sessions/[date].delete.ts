import { useSupabaseClient } from '../../utils/supabase'
import { requireRouterParam } from '../../utils/params'
import { getDuoIds } from '../../utils/duo'

// Deletes the session with its exercises and sets, for both partners. The id is required
// on top of the date: each partner may have created a session on the same day.
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const date = requireRouterParam(event, 'date')
  const id = getQuery(event).id
  if (typeof id !== 'string') throw createError({ statusCode: 400, message: 'Séance non précisée' })

  const supabase = useSupabaseClient()
  const { data, error } = await supabase
    .from('sessions')
    .delete()
    .eq('id', id)
    .eq('session_date', date)
    .in('created_by', await getDuoIds(supabase, session.user.id))
    .select('id')

  if (error) throw createError({ statusCode: 500, message: error.message })
  if (!data.length) throw createError({ statusCode: 404, message: 'Séance introuvable' })
  return { success: true }
})
