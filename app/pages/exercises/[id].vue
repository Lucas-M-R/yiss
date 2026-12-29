<script setup lang="ts">
import type { ReviewEntry, ReviewSet, SetChange } from '~~/shared/utils/exercise-review'

definePageMeta({ layout: 'default', middleware: 'auth' })

const id = useRoute().params.id as string
const { data, error, busy, applyChanges, mergeExercises, userName } = await useExerciseReview(id)

const exercise = computed(() => data.value?.exercises.find(e => e.id === id) ?? null)

// Import and unfinished sessions leave sets without any value: nothing to check there
const entries = computed(() => (data.value?.entries ?? [])
  .filter(e => e.exercise_id === id && e.sets.some(s => s.reps != null || s.weight_kg != null || s.duration_sec != null)))

const suspicious = computed(() => new Set(
  exercise.value ? detectIssues(exercise.value, entries.value).flatMap(i => i.sets.map(s => s.id)) : []
))

const editing = ref<{ entry: ReviewEntry; set: ReviewSet } | null>(null)
async function saveSet(change: SetChange) {
  if (await applyChanges([change])) editing.value = null
}

const mergeOpen = ref(false)
const mergeTarget = ref<string>()
const mergeOptions = computed(() => (data.value?.exercises ?? [])
  .filter(e => e.id !== id && e.category === exercise.value?.category)
  .map(e => ({ label: e.name, value: e.id })))

async function merge() {
  if (mergeTarget.value && await mergeExercises(mergeTarget.value, [id])) {
    await navigateTo(`/exercises/${mergeTarget.value}`, { replace: true })
  }
}
</script>

<template>
  <div class="px-4 pt-6 pb-20 space-y-5 max-w-lg mx-auto">
    <UAlert v-if="error" color="error" variant="soft" :description="error.data?.message ?? error.message" />
    <p v-else-if="!exercise" class="text-zinc-500 text-sm">Exercice introuvable.</p>

    <template v-else>
      <div class="flex items-start gap-2">
        <UButton to="/exercises" icon="i-lucide-arrow-left" variant="ghost" color="neutral" size="sm" aria-label="Retour" />
        <div class="flex-1 min-w-0">
          <h2 class="text-xl font-bold text-white">{{ exercise.name }}</h2>
          <p class="text-sm text-zinc-500">{{ loadHint(exercise) ?? (exercise.category === 'cardio' ? 'Cardio' : 'Force') }}</p>
        </div>
        <UButton icon="i-lucide-merge" size="sm" color="neutral" variant="soft" @click="mergeOpen = true">Fusionner</UButton>
      </div>

      <p v-if="entries.length" class="text-xs text-zinc-500">Touche une série pour la corriger. En orange : valeur suspecte. Barrée : exclue des stats.</p>
      <p v-else class="text-sm text-zinc-500 py-8 text-center">Aucune série enregistrée.</p>

      <div class="space-y-2">
        <div
          v-for="entry in entries"
          :key="`${entry.session_exercise_id}:${entry.user_id}`"
          class="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800"
        >
          <p class="text-xs text-zinc-500 mb-1.5">{{ formatShortDate(entry.session_date) }} · {{ userName(entry.user_id) }}
            <UBadge v-if="entry.is_superset" size="sm" variant="soft" class="ml-1">Superset</UBadge>
          </p>
          <div class="flex flex-wrap gap-1.5">
            <UButton
              v-for="set in entry.sets"
              :key="set.id"
              size="xs"
              variant="soft"
              :color="suspicious.has(set.id) ? 'warning' : 'neutral'"
              :class="{ 'line-through opacity-50': set.review_status === 'excluded' }"
              @click="editing = { entry, set }"
            >
              {{ formatSet(set) }}
            </UButton>
          </div>
        </div>
      </div>

      <SetEditor
        :target="editing"
        :cardio="exercise.category === 'cardio'"
        :user-name="editing ? userName(editing.entry.user_id) : ''"
        :busy="busy"
        @close="editing = null"
        @save="saveSet"
      />

      <UModal v-model:open="mergeOpen" title="Fusionner avec un autre exercice">
        <template #body>
          <div class="space-y-3">
            <USelectMenu v-model="mergeTarget" :items="mergeOptions" value-key="value" placeholder="Exercice à garder" class="w-full" />
            <p class="text-sm text-zinc-400">
              L’historique et les programmes de « {{ exercise.name }} » passent sur l’exercice choisi, puis « {{ exercise.name }} » est supprimé.
            </p>
            <p class="text-sm text-amber-400">Une fusion ne peut pas être annulée.</p>
          </div>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton variant="ghost" color="neutral" @click="mergeOpen = false">Annuler</UButton>
            <UButton :disabled="!mergeTarget" :loading="busy" @click="merge">Fusionner</UButton>
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>
