<script setup lang="ts">
import type { LoadType } from '~~/shared/utils/exercise-review'

const props = defineProps<{ name: string }>()
const loadType = defineModel<LoadType | null>('loadType', { required: true })
const barWeight = defineModel<number>('barWeight', { required: true })

const items = computed(() => {
  const guess = guessLoadType(props.name)
  return [
    { label: guess ? `Non précisé (supposé : ${loadTypeLabel(guess).toLowerCase()})` : 'Non précisé', value: null },
    ...LOAD_TYPES.map(t => ({ label: `${t.label} : ${t.note}`, value: t.value }))
  ]
})
</script>

<template>
  <UFormField label="Matériel" help="Indique comment noter la charge. Le changer ne modifie pas les séries déjà saisies.">
    <USelect v-model="loadType" :items="items" value-key="value" class="w-full" />
  </UFormField>
  <UFormField v-if="effectiveLoadType({ name, load_type: loadType }) === 'barbell'" label="Poids de la barre (kg)" help="0 si tu ne le connais pas : note alors seulement les disques, des deux côtés.">
    <UInputNumber v-model="barWeight" :min="0" :max="100" :step="0.5" class="w-36" />
  </UFormField>
</template>
