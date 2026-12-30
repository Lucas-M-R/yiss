<script setup lang="ts">
import type { LoadType } from '~~/shared/utils/exercise-review'

definePageMeta({
  layout: 'default',
  middleware: 'auth'
})

const toast = useToast()

// ── Data ──────────────────────────────────────────────────────────────────────
const { data: exercises, refresh } = await useFetch('/api/exercises')

const search = ref('')
const equipment = ref<LoadType | 'all' | 'unconfirmed'>('all')

function hasEquipment(e: any, value: typeof equipment.value) {
  if (value === 'all') return true
  if (e.category === 'cardio') return false
  return value === 'unconfirmed' ? !e.load_type : effectiveLoadType(e) === value
}
const equipmentOptions = computed(() => [
  { label: 'Tout le matériel', value: 'all' as const },
  ...[...LOAD_TYPES, { label: 'À confirmer', value: 'unconfirmed' as const }]
    .map(t => ({ label: `${t.label} (${(exercises.value ?? []).filter(e => hasEquipment(e, t.value)).length})`, value: t.value }))
])

const filtered = computed(() => {
  if (!exercises.value) return []
  return exercises.value.filter((e: any) => matchesSearch(e.name, search.value) && hasEquipment(e, equipment.value))
})

const byCategory = computed(() => {
  const groups: Record<string, any[]> = { strength: [], cardio: [] }
  for (const ex of filtered.value) {
    const key = ex.category === 'cardio' ? 'cardio' : 'strength'
    groups[key]!.push(ex)
  }
  return groups
})

function equipmentLabel(ex: any) {
  if (ex.category === 'cardio') return null
  const type = effectiveLoadType(ex)
  if (!type) return 'Matériel à préciser'
  const bar = type === 'barbell' ? (ex.bar_weight_kg === 0 ? ', sans compter la barre' : ` de ${ex.bar_weight_kg ?? 20} kg`) : ''
  return `${loadTypeLabel(type)}${bar}${ex.load_type ? '' : ' (supposé)'}`
}

const categoryLabel: Record<string, string> = {
  strength: 'Force',
  cardio: 'Cardio',
}

// ── Create / edit modal ───────────────────────────────────────────────────────
const modalOpen = ref(false)
const emptyForm = () => ({ name: '', category: 'strength', load_type: null, bar_weight_kg: 20 })
const editingId = ref<string | null>(null)
const form = ref<{ name: string; category: string; load_type: LoadType | null; bar_weight_kg: number }>(emptyForm())
const saving = ref(false)

const categoryOptions = [
  { label: 'Force', value: 'strength' },
  { label: 'Cardio', value: 'cardio' },
]

function openModal() {
  if (saving.value) return
  editingId.value = null
  form.value = emptyForm()
  modalOpen.value = true
}

function openEditModal(ex: any) {
  if (saving.value) return
  editingId.value = ex.id
  form.value = {
    name: ex.name,
    category: ex.category === 'cardio' ? 'cardio' : 'strength',
    load_type: ex.load_type ?? null,
    bar_weight_kg: ex.bar_weight_kg ?? 20
  }
  modalOpen.value = true
}

// Only what changed: a plain rename keeps working before the 004 migration is applied
function changedFields(id: string) {
  const current = exercises.value?.find(e => e.id === id) as Record<string, unknown> | undefined
  const { name, ...rest } = form.value
  const changed = Object.entries(rest).filter(([k, v]) => v !== (current?.[k] ?? emptyForm()[k as keyof typeof rest]))
  return { name, ...Object.fromEntries(changed) }
}

async function submitExercise() {
  if (saving.value || !form.value.name.trim()) return
  // Captured up front: the modal state may change while the request is in flight
  const id = editingId.value
  saving.value = true
  try {
    if (id) {
      await $fetch(`/api/exercises/${id}`, {
        method: 'PATCH',
        body: changedFields(id),
      })
    } else {
      await $fetch('/api/exercises', {
        method: 'POST',
        body: form.value,
      })
    }
    modalOpen.value = false
    await refresh()
    toast.add({ title: id ? 'Exercice modifié' : 'Exercice créé', color: 'success' })
  } catch (e: any) {
    toast.add({ title: 'Erreur', description: e?.data?.message ?? e.message, color: 'error' })
  } finally {
    saving.value = false
  }
}

// ── Delete ────────────────────────────────────────────────────────────────────
async function deleteExercise(id: string) {
  try {
    await $fetch(`/api/exercises/${id}`, { method: 'DELETE' })
    await refresh()
    toast.add({ title: 'Exercice supprimé', color: 'success' })
  } catch (e: any) {
    toast.add({ title: 'Erreur', description: e?.data?.message ?? e.message, color: 'error' })
  }
}
</script>

<template>
  <div class="px-4 pt-6 pb-20 space-y-6 max-w-lg mx-auto">
    <!-- Header -->
    <div class="flex items-center justify-between">
      <div>
        <h2 class="text-2xl font-bold text-white">Exercices</h2>
        <p class="text-zinc-400 text-sm mt-1">Bibliothèque d'exercices.</p>
      </div>
      <UButton size="sm" color="primary" variant="solid" icon="i-lucide-plus" @click="openModal">
        Nouvel exercice
      </UButton>
    </div>

    <UButton to="/exercises/review" block color="primary" variant="soft" icon="i-lucide-list-checks">
      Vérifier et corriger les données
    </UButton>

    <!-- Search -->
    <UInput
      v-model="search"
      placeholder="Rechercher un exercice..."
      icon="i-lucide-search"
      class="w-full"
    />
    <USelect v-model="equipment" :items="equipmentOptions" value-key="value" aria-label="Matériel" class="w-full" />

    <!-- List grouped by category -->
    <div v-if="exercises" class="space-y-6">
      <template v-for="(cat, key) in byCategory" :key="key">
        <div v-if="cat.length > 0" class="space-y-2">
          <h3 class="text-xs font-semibold uppercase tracking-widest text-zinc-500">
            {{ categoryLabel[key] }}
          </h3>
          <div class="space-y-2">
            <div
              v-for="ex in cat"
              :key="ex.id"
              class="flex items-center justify-between px-4 py-3 rounded-xl bg-zinc-900 border border-zinc-800"
            >
              <NuxtLink :to="`/exercises/${ex.id}`" class="flex-1 min-w-0">
                <span class="block font-medium text-white truncate">{{ ex.name }}</span>
                <span v-if="equipmentLabel(ex)" class="block text-xs text-zinc-500 truncate">{{ equipmentLabel(ex) }}</span>
              </NuxtLink>
              <div class="flex items-center gap-1 flex-shrink-0">
                <UButton
                  icon="i-lucide-pencil"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  aria-label="Modifier"
                  @click="openEditModal(ex)"
                />
                <UButton
                  icon="i-lucide-trash-2"
                  size="xs"
                  color="error"
                  variant="ghost"
                  aria-label="Supprimer"
                  @click="deleteExercise(ex.id)"
                />
              </div>
            </div>
          </div>
        </div>
      </template>

      <p
        v-if="filtered.length === 0"
        class="text-center text-zinc-500 text-sm py-8"
      >
        Aucun exercice trouvé.
      </p>
    </div>

    <!-- Loading skeletons -->
    <div v-else class="space-y-2">
      <USkeleton v-for="i in 6" :key="i" class="h-14 w-full rounded-xl bg-zinc-800" />
    </div>

    <!-- Create / edit modal -->
    <UModal v-model:open="modalOpen" :title="editingId ? 'Modifier l’exercice' : 'Nouvel exercice'">
      <template #body>
        <div class="space-y-4 p-1">
          <UFormField label="Nom" required>
            <UInput
              v-model="form.name"
              placeholder="Ex : Squat barre"
              class="w-full"
              autofocus
              :disabled="saving"
              @keyup.enter="submitExercise"
            />
          </UFormField>
          <UFormField
            label="Catégorie"
            :help="editingId ? 'Modifiable tant qu’aucune série n’est saisie dans l’autre format.' : undefined"
          >
            <USelect
              v-model="form.category"
              :items="categoryOptions"
              value-key="value"
              class="w-full"
            />
          </UFormField>
          <LoadTypeField
            v-if="form.category === 'strength'"
            v-model:load-type="form.load_type"
            v-model:bar-weight="form.bar_weight_kg"
            :name="form.name"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" :disabled="saving" @click="modalOpen = false">Annuler</UButton>
          <UButton color="primary" :loading="saving" :disabled="!form.name.trim()" @click="submitExercise">
            {{ editingId ? 'Enregistrer' : 'Créer' }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
