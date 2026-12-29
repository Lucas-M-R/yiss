import { useSupabaseClient } from '../../utils/supabase'
import { getVisibleExercises } from '../../utils/duo'
import { normalizeName } from '~~/shared/utils/exercise-review'

export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  if (!session?.user) throw createError({ statusCode: 401 })

  const body = await readBody(event)
  if (!body.name?.trim()) throw createError({ statusCode: 400, message: 'Nom requis' })

  const supabase = useSupabaseClient()
  // unique(name, created_by) misses global exercises, the partner's, case and accents
  const normalized = normalizeName(body.name)
  const existing = (await getVisibleExercises(supabase, session.user.id)).find(e => normalizeName(e.name) === normalized)
  if (existing) throw createError({ statusCode: 409, message: `« ${existing.name} » existe déjà` })

  const bar = body.bar_weight_kg
  if (bar !== undefined && (typeof bar !== 'number' || !(bar >= 0 && bar <= 100))) {
    throw createError({ statusCode: 400, message: 'Poids de barre invalide' })
  }
  // 20 is the default of the column: not sent, so that creating works before migration 004
  const barWeight = bar !== undefined && bar !== 20 ? { bar_weight_kg: bar } : {}
  const loadType = ['barbell', 'dumbbell', 'other'].includes(body.load_type) ? { load_type: body.load_type } : {}
  const { data, error } = await supabase
    .from('exercises')
    .insert({ name: body.name.trim(), category: body.category ?? 'strength', created_by: session.user.id, ...loadType, ...barWeight })
    .select().single()

  if (error) throw createError({ statusCode: 500, message: error.message })
  return data
})
