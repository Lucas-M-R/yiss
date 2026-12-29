import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/shared/types/database.types'
import { DEMO_IDS } from './demo'

type Db = SupabaseClient<Database>

// The user and their partner, user first
export async function getDuoIds(supabase: Db, userId: string): Promise<string[]> {
  const { data: me } = await supabase.from('users').select('partner_id').eq('id', userId).single()
  return [userId, me?.partner_id].filter((id): id is string => !!id)
}

// Exercises of the duo, and the global ones (created_by null)
export async function getVisibleExercises(supabase: Db, userId: string) {
  const duo = (await getDuoIds(supabase, userId)).map(id => `"${id}"`).join(',')
  const { data, error } = await supabase
    .from('exercises').select('*').or(`created_by.is.null,created_by.in.(${duo})`)
  if (error) throw dbError(error)
  return data
}

// All of them, except for the demo duo: it shares the database of the real one on
// Vercel previews, so it must not rename, merge or delete global exercises.
export async function getEditableExercises(supabase: Db, userId: string) {
  const exercises = await getVisibleExercises(supabase, userId)
  return DEMO_IDS.includes(userId) ? exercises.filter(e => e.created_by) : exercises
}

// PostgREST silently caps every response (1000 rows on Supabase): read page after page.
// The query must have a total order, otherwise rows can be skipped or repeated.
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>
): Promise<T[]> {
  const rows: T[] = []
  while (true) {
    const { data, error } = await page(rows.length, rows.length + 999)
    if (error) throw dbError(error)
    // Not "less than 1000": the cap of the project may be lower than the page size
    if (!data?.length) return rows
    rows.push(...data)
  }
}

// Unknown column / function: the code is deployed but the SQL migration was not run yet
export function dbError(error: { message: string; code?: string }) {
  if (['42703', '42883', 'PGRST202', 'PGRST204'].includes(error.code ?? '')) {
    return createError({ statusCode: 503, message: 'Base non à jour : exécute supabase/migrations/004_exercise_review.sql dans Supabase.' })
  }
  return createError({ statusCode: 500, message: error.message })
}
