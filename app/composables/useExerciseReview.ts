import type { ReviewEntry, ReviewExercise, SetChange } from '~~/shared/utils/exercise-review'

export interface ReviewData {
  exercises: ReviewExercise[]
  entries: ReviewEntry[]
  users: { id: string; display_name: string }[]
}

// History of the exercises (of one, when an id is given) and the actions to clean it
export async function useExerciseReview(exerciseId?: string) {
  const toast = useToast()
  const request = useFetch<ReviewData>('/api/exercises/review', {
    query: exerciseId ? { exercise_id: exerciseId } : {}
  })
  // Before the await: hooks registered after it would not be bound to the page
  const { register } = usePageRefresh()
  onMounted(() => register(request.refresh))
  const { data, error, refresh } = await request

  const busy = ref(false)

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    if (busy.value) return false
    busy.value = true
    try {
      await action()
      return true
    } catch (e: any) {
      toast.add({ title: 'Erreur', description: e?.data?.message ?? e?.message, color: 'error' })
      return false
    } finally {
      busy.value = false
    }
  }

  const sendChanges = (changes: SetChange[]) =>
    $fetch('/api/sets/corrections', { method: 'POST', body: { changes } })

  const sendUpdate = (id: string, body: Partial<Pick<ReviewExercise, 'name' | 'category' | 'load_type'>>) =>
    $fetch(`/api/exercises/${id}`, { method: 'PATCH', body })
  const sendMerge = (targetId: string, sourceIds: string[]) =>
    $fetch('/api/exercises/merge', { method: 'POST', body: { target_id: targetId, source_ids: sourceIds } })

  async function applyChanges(changes: SetChange[]) {
    const ids = new Set(changes.map(c => c.id))
    const previous = (data.value?.entries ?? []).flatMap(e => e.sets)
      .filter(s => ids.has(s.id))
      .map(({ set_number: _, ...s }) => s)
    const ok = await run(async () => {
      await sendChanges(changes)
      await refresh()
    })
    if (ok) {
      toast.add({
        title: `${changes.length} série${changes.length > 1 ? 's mises' : ' mise'} à jour`,
        color: 'success',
        duration: 10000,
        actions: [{
          label: 'Annuler',
          onClick: () => { run(async () => { await sendChanges(previous); await refresh() }) }
        }]
      })
    }
    return ok
  }

  const updateExercise = (...args: Parameters<typeof sendUpdate>) => run(async () => {
    await sendUpdate(...args)
    await refresh()
  })

  const mergeExercises = (targetId: string, sourceIds: string[]) => run(async () => {
    await sendMerge(targetId, sourceIds)
    toast.add({ title: 'Exercices fusionnés', color: 'success' })
    // After a merge from its own page, the exercise is gone: the caller navigates away
    if (!exerciseId) await refresh()
  })

  const userName = (id: string) => data.value?.users.find(u => u.id === id)?.display_name ?? '?'

  return { data, error, refresh, busy, run, applyChanges, sendChanges, sendUpdate, sendMerge, updateExercise, mergeExercises, userName }
}

export function formatShortDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: '2-digit' })
}
