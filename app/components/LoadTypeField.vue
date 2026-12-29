<script setup lang="ts">
import type { LoadType } from '~~/shared/utils/exercise-review'

const props = defineProps<{ name: string }>()
const loadType = defineModel<LoadType | null>('loadType', { required: true })
const barWeight = defineModel<number>('barWeight', { required: true })

const items = computed(() => {
  const guess = { barbell: 'barre', dumbbell: 'haltères', other: 'autre' }[guessLoadType(props.name)!]
  return [
    { label: guess ? `Non précisé (supposé : ${guess})` : 'Non précisé', value: null },
    { label: 'Barre, machine à disques : total des deux côtés', value: 'barbell' },
    { label: 'Haltères : poids d’un seul', value: 'dumbbell' },
    { label: 'Autre : poids affiché, poulie, lest', value: 'other' }
  ]
})
</script>

<template>
  <UFormField label="Charge à noter" help="Rappelée pendant la séance. La changer ne modifie pas les séries déjà saisies.">
    <USelect v-model="loadType" :items="items" value-key="value" class="w-full" />
  </UFormField>
  <UFormField v-if="effectiveLoadType({ name, load_type: loadType }) === 'barbell'" label="Poids de la barre (kg)" help="0 pour une machine à disques, ou si tu ne le connais pas : note alors seulement les disques, des deux côtés.">
    <UInputNumber v-model="barWeight" :min="0" :max="100" :step="0.5" class="w-36" />
  </UFormField>
</template>
