import { useSupabaseClient } from '../../utils/supabase'
import { dbError, getDuoIds } from '../../utils/duo'

const MAX_CHANGES = 5000

const isNumber = (v: unknown, max: number, integer = false, min = 0) =>
  v === null || (typeof v === 'number' && v >= min && v <= max && (!integer || Number.isInteger(v)))

// Corrects existing sets (mine or my partner's), all or nothing.
// Each change holds the complete new values of the set.
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const body = await readBody(event)
  const changes: unknown = body?.changes
  if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) {
    throw createError({ statusCode: 400, message: 'Aucune correction, ou trop à la fois' })
  }
  const valid = changes.every(c => c && typeof c.id === 'string'
    && isNumber(c.reps, 1000, true)
    && isNumber(c.weight_kg, 1000, false, -200) // negative: help of a band
    && isNumber(c.duration_sec, 86400, true)
    && [null, 'ok', 'excluded'].includes(c.review_status))
  if (!valid) throw createError({ statusCode: 400, message: 'Valeur invalide' })

  const supabase = useSupabaseClient()
  const { data, error } = await supabase.rpc('apply_set_corrections', {
    changes,
    allowed_user_ids: await getDuoIds(supabase, session.user.id)
  })
  if (error) throw dbError(error)
  return { updated: data }
})
