<script setup lang="ts">
import type { ReviewEntry, ReviewSet, ReviewStatus, SetChange } from '~~/shared/utils/exercise-review'

// Corrects one set: its values, or whether it counts in the statistics
const props = defineProps<{ target: { entry: ReviewEntry; set: ReviewSet } | null; cardio: boolean; userName: string; busy: boolean }>()
const emit = defineEmits<{ close: []; save: [change: SetChange] }>()

const reps = ref<number | null>(null)
const weight = ref<number | null>(null)
const minutes = ref<number | null>(null)
const seconds = ref<number | null>(null)

watch(() => props.target, (t) => {
  if (!t) return
  reps.value = t.set.reps
  weight.value = t.set.weight_kg
  const d = t.set.duration_sec
  minutes.value = d == null ? null : Math.floor(d / 60)
  seconds.value = d == null ? null : d % 60
}, { immediate: true })

// A set saved in the other format keeps its fields visible, to be able to clear them
const showDuration = computed(() => props.cardio || props.target?.set.duration_sec != null)
const showLoad = computed(() => !props.cardio || props.target?.set.reps != null || props.target?.set.weight_kg != null)

function save(status: ReviewStatus) {
  if (!props.target) return
  const noDuration = minutes.value == null && seconds.value == null
  emit('save', {
    id: props.target.set.id,
    reps: reps.value ?? null,
    weight_kg: weight.value ?? null,
    duration_sec: noDuration ? null : (minutes.value ?? 0) * 60 + (seconds.value ?? 0),
    review_status: status
  })
}
</script>

<template>
  <UModal :open="target !== null" title="Corriger la série" @update:open="open => { if (!open) emit('close') }">
    <template #body>
      <div v-if="target" class="space-y-4">
        <p class="text-sm text-zinc-400">
          {{ userName }} · {{ formatShortDate(target.entry.session_date) }} · série {{ target.set.set_number }}
        </p>
        <div v-if="showLoad" class="flex gap-3">
          <UFormField label="Répétitions" class="flex-1">
            <UInputNumber v-model="reps" :min="0" :max="1000" class="w-full" />
          </UFormField>
          <UFormField label="Charge (kg)" class="flex-1">
            <UInputNumber v-model="weight" :min="-200" :max="1000" :step="0.5" :step-snapping="false" class="w-full" />
          </UFormField>
        </div>
        <div v-if="showDuration" class="flex gap-3">
          <UFormField label="Minutes" class="flex-1">
            <UInputNumber v-model="minutes" :min="0" :max="1400" class="w-full" />
          </UFormField>
          <UFormField label="Secondes" class="flex-1">
            <UInputNumber v-model="seconds" :min="0" :max="59" class="w-full" />
          </UFormField>
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex justify-between gap-2 w-full">
        <UButton
          v-if="target?.set.review_status === 'excluded'"
          color="neutral" variant="soft" icon="i-lucide-undo-2" :disabled="busy" @click="save(null)"
        >
          Réintégrer aux stats
        </UButton>
        <UButton v-else color="warning" variant="soft" icon="i-lucide-eye-off" :disabled="busy" @click="save('excluded')">
          Exclure des stats
        </UButton>
        <UButton color="primary" :loading="busy" @click="save('ok')">Enregistrer</UButton>
      </div>
    </template>
  </UModal>
</template>
