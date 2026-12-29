<script setup lang="ts">
import type { LoadType, ReviewEntry, ReviewExercise, ReviewIssue, ReviewSet, SetChange } from '~~/shared/utils/exercise-review'
import type { AiReply } from '~~/shared/utils/exercise-ai'

definePageMeta({ layout: 'default', middleware: 'auth' })

const toast = useToast()
const review = await useExerciseReview()
const { data, error, busy, applyChanges, updateExercise, mergeExercises, userName } = review

const tab = ref('issues')

const entriesByExercise = computed(() => {
  const map = new Map<string, ReviewEntry[]>()
  for (const e of data.value?.entries ?? []) map.set(e.exercise_id, [...(map.get(e.exercise_id) ?? []), e])
  return map
})
const sessionCount = (id: string) => new Set(entriesByExercise.value.get(id)?.map(e => e.session_exercise_id)).size

// ── Issues ────────────────────────────────────────────────────────────────────
const groups = computed(() => (data.value?.exercises ?? [])
  .map((exercise) => {
    const issues = detectIssues(exercise, entriesByExercise.value.get(exercise.id) ?? [])
    return { exercise, issues, fixes: issues.flatMap(i => i.unsure ? [] : i.fix ?? []) }
  })
  .filter(g => g.issues.length))
const issueCount = computed(() => groups.value.reduce((n, g) => n + g.issues.length, 0))

// Without the load type, sessions noted on one side only can't be told from real changes
const untyped = computed(() => (data.value?.exercises ?? [])
  .filter(e => e.category !== 'cardio' && !effectiveLoadType(e) && entriesByExercise.value.has(e.id)))

const LOAD_TYPES: { label: string; value: LoadType }[] = [
  { label: 'Barre', value: 'barbell' },
  { label: 'Haltères', value: 'dumbbell' },
  { label: 'Autre', value: 'other' }
]

function markAs(issue: ReviewIssue, status: 'ok' | 'excluded') {
  applyChanges(issue.sets.map(({ set_number: _, ...s }) => ({ ...s, review_status: status })))
}

const editing = ref<{ entry: ReviewEntry; set: ReviewSet } | null>(null)
const editingCardio = computed(() =>
  data.value?.exercises.find(e => e.id === editing.value?.entry.exercise_id)?.category === 'cardio')
async function saveSet(change: SetChange) {
  if (await applyChanges([change])) editing.value = null
}

// ── Duplicates ────────────────────────────────────────────────────────────────
const duplicates = computed(() => findDuplicates(data.value?.exercises ?? []))
// The latest values of each person, to tell whether two names are the same exercise.
// Entries come most recent first
const lastEntries = (id: string) => (data.value?.users ?? []).flatMap(u =>
  entriesByExercise.value.get(id)?.find(e => e.user_id === u.id && e.sets.some(hasValues)) ?? [])
const hasValues = (s: ReviewSet) => s.reps != null || s.weight_kg != null || s.duration_sec != null
const pendingMerge = ref<{ target: ReviewExercise; source: ReviewExercise } | null>(null)
async function confirmMerge() {
  const m = pendingMerge.value
  if (m && await mergeExercises(m.target.id, [m.source.id])) pendingMerge.value = null
}

// ── AI, by copy and paste ─────────────────────────────────────────────────────
const userIds = computed(() => data.value?.users.map(u => u.id) ?? [])
const replyText = ref('')
const reply = ref<AiReply | null>(null)
const accepted = ref(new Set<string>())

async function copyPrompt() {
  const prompt = buildAiPrompt(data.value?.exercises ?? [], data.value?.entries ?? [], userIds.value)
  try {
    await navigator.clipboard.writeText(prompt)
    toast.add({ title: 'Texte copié', description: 'Colle-le dans ton chat IA.', color: 'success' })
  } catch {
    toast.add({ title: 'Copie refusée par le navigateur', color: 'error' })
  }
}

function readReply() {
  try {
    const parsed = parseAiReply(replyText.value, data.value?.exercises ?? [], data.value?.entries ?? [], userIds.value)
    reply.value = parsed
    accepted.value = new Set([
      ...parsed.exercises.map((_, i) => `e${i}`),
      ...parsed.sets.map((_, i) => `s${i}`)
      // Merges can't be undone: each one has to be ticked
    ])
  } catch (e: any) {
    reply.value = null
    toast.add({ title: 'Réponse illisible', description: e.message, color: 'error' })
  }
}

function toggle(key: string) {
  const next = new Set(accepted.value)
  if (!next.delete(key)) next.add(key)
  accepted.value = next
}

async function applyReply() {
  const r = reply.value
  if (!r || busy.value) return
  const changes = r.sets.filter((_, i) => accepted.value.has(`s${i}`)).flatMap(s => s.changes)
  const merges = r.merges.filter((_, i) => accepted.value.has(`m${i}`))
  const gone = new Set(merges.flatMap(m => m.sources.map(s => s.id)))
  const failures: string[] = []
  const attempt = async (label: string, action: () => Promise<unknown>) => {
    try { await action() } catch (e: any) { failures.push(`${label} : ${e?.data?.message ?? e?.message}`) }
  }

  await review.run(async () => {
    if (changes.length) await attempt('Séries', () => review.sendChanges(changes))
    // Merge first: a rename may reuse the name of an exercise that disappears
    for (const m of merges) {
      await attempt(m.target.name, () => review.sendMerge(m.target.id, m.sources.map(s => s.id)))
    }
    for (const [i, e] of r.exercises.entries()) {
      if (!accepted.value.has(`e${i}`) || gone.has(e.exercise.id)) continue
      const { name, category, load_type } = e
      await attempt(e.exercise.name, () => review.sendUpdate(e.exercise.id, { name, category, load_type }))
    }
    await review.refresh()
  })

  reply.value = null
  replyText.value = ''
  if (failures.length) toast.add({ title: 'Appliqué en partie', description: failures.join(' — '), color: 'warning', duration: 20000 })
  else toast.add({ title: 'Propositions appliquées', color: 'success' })
}

const LOAD_LABEL = { barbell: 'barre', dumbbell: 'haltères', other: 'autre' }

function describeChange(c: SetChange, entry: ReviewEntry) {
  const before = formatSet(entry.sets.find(s => s.id === c.id)!)
  return c.review_status === 'excluded' ? `${before} → exclue` : `${before} → ${formatSet(c)}`
}
</script>

<template>
  <div class="px-4 pt-6 pb-20 space-y-5 max-w-lg mx-auto">
    <div class="flex items-start gap-2">
      <UButton to="/exercises" icon="i-lucide-arrow-left" variant="ghost" color="neutral" size="sm" aria-label="Retour" />
      <div>
        <h2 class="text-xl font-bold text-white">Vérifier les données</h2>
        <p class="text-sm text-zinc-500">Rien n’est modifié sans ton accord.</p>
      </div>
    </div>

    <UAlert v-if="error" color="error" variant="soft" :description="error.data?.message ?? error.message" />

    <template v-else>
      <UTabs
        v-model="tab"
        :content="false"
        :items="[
          { label: `Anomalies (${issueCount})`, value: 'issues' },
          { label: `Doublons (${duplicates.length})`, value: 'duplicates' },
          { label: 'IA', value: 'ai' }
        ]"
      />

      <!-- Issues -->
      <div v-if="tab === 'issues'" class="space-y-5">
        <div v-if="untyped.length" class="p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2">
          <p class="text-sm text-zinc-300">Précise le type de charge pour repérer les charges notées d’un seul côté :</p>
          <div v-for="ex in untyped" :key="ex.id" class="flex items-center justify-between gap-2">
            <span class="text-sm text-white truncate">{{ ex.name }}</span>
            <div class="flex gap-1 flex-shrink-0">
              <UButton
                v-for="t in LOAD_TYPES" :key="t.value"
                size="xs" color="neutral" variant="soft" :disabled="busy"
                @click="updateExercise(ex.id, { load_type: t.value })"
              >
                {{ t.label }}
              </UButton>
            </div>
          </div>
        </div>

        <p v-if="!groups.length" class="text-center text-sm text-zinc-500 py-8">Aucune valeur suspecte.</p>

        <section v-for="g in groups" :key="g.exercise.id" class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <NuxtLink :to="`/exercises/${g.exercise.id}`" class="min-w-0">
              <span class="block font-medium text-white truncate">{{ g.exercise.name }}</span>
              <span v-if="loadHint(g.exercise)" class="block text-xs text-zinc-500">
                {{ loadHint(g.exercise) }}
              </span>
            </NuxtLink>
            <UButton v-if="g.fixes.length > 1" size="xs" class="flex-shrink-0" :loading="busy" @click="applyChanges(g.fixes)">
              Tout corriger ({{ g.fixes.length }})
            </UButton>
          </div>

          <div v-for="issue in g.issues" :key="issue.key" class="p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2">
            <p class="text-xs text-zinc-500">{{ formatShortDate(issue.entry.session_date) }} · {{ userName(issue.entry.user_id) }}{{ issue.entry.is_superset ? ' · superset' : '' }}</p>
            <p class="text-sm text-amber-400">{{ issue.message }}</p>
            <div class="flex flex-wrap gap-1.5">
              <UButton
                v-for="set in issue.sets" :key="set.id"
                size="xs" color="neutral" variant="soft" trailing-icon="i-lucide-pencil"
                @click="editing = { entry: issue.entry, set }"
              >
                {{ issue.fix ? describeChange(issue.fix.find(f => f.id === set.id)!, issue.entry) : formatSet(set) }}
              </UButton>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <UButton v-if="issue.fix" size="xs" color="primary" :disabled="busy" @click="applyChanges(issue.fix)">Corriger</UButton>
              <UButton size="xs" color="neutral" variant="outline" :disabled="busy" @click="markAs(issue, 'ok')">C’est juste</UButton>
              <UButton size="xs" color="warning" variant="outline" :disabled="busy" @click="markAs(issue, 'excluded')">Exclure des stats</UButton>
            </div>
          </div>
        </section>
      </div>

      <!-- Duplicates -->
      <div v-else-if="tab === 'duplicates'" class="space-y-3">
        <p v-if="!duplicates.length" class="text-center text-sm text-zinc-500 py-8">Aucun intitulé en double.</p>
        <div v-for="pair in duplicates" :key="pair.map(e => e.id).join()" class="p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2">
          <p class="text-xs text-zinc-500">Lequel garder ? Compare les dernières séries : des charges très différentes peuvent indiquer un autre matériel.</p>
          <UButton
            v-for="(ex, i) in pair" :key="ex.id"
            block color="neutral" variant="soft" :disabled="busy"
            @click="pendingMerge = { target: ex, source: pair[1 - i]! }"
          >
            <span class="flex-1 min-w-0 text-left space-y-1">
              <span class="flex items-baseline gap-2">
                <span class="flex-1 min-w-0 break-words">{{ ex.name }}</span>
                <span class="text-xs text-zinc-500 flex-shrink-0">{{ sessionCount(ex.id) }} séance(s)</span>
              </span>
              <span v-if="loadHint(ex)" class="block text-xs font-normal text-zinc-500">{{ loadHint(ex) }}</span>
              <span v-for="entry in lastEntries(ex.id)" :key="entry.user_id" class="block text-xs font-normal text-zinc-400">
                {{ userName(entry.user_id) }}, {{ formatShortDate(entry.session_date) }}{{ entry.is_superset ? ' (superset)' : '' }} : <span class="text-zinc-200">{{ entry.sets.filter(hasValues).map(formatSet).join(' · ') }}</span>
              </span>
              <span v-if="!lastEntries(ex.id).length" class="block text-xs font-normal text-zinc-500">Aucune série saisie</span>
            </span>
          </UButton>
        </div>
        <p class="text-xs text-zinc-500">Pour deux exercices aux noms très différents, ouvre la fiche de l’un puis « Fusionner ».</p>
      </div>

      <!-- AI -->
      <div v-else class="space-y-4">
        <div class="p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2">
          <p class="text-sm text-zinc-300">1. Copie le texte et colle-le dans ton chat IA (Claude, ChatGPT…).</p>
          <p class="text-xs text-zinc-500">Il contient les exercices, dates et séries, sans vos noms : les 15 dernières séances de chacun par exercice, plus toutes les suspectes.</p>
          <UButton block icon="i-lucide-copy" @click="copyPrompt">Copier le texte pour l’IA</UButton>
        </div>
        <div class="p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2">
          <p class="text-sm text-zinc-300">2. Colle ici sa réponse complète.</p>
          <UTextarea v-model="replyText" :rows="5" class="w-full" :ui="{ base: 'font-mono text-xs' }" placeholder="{ &quot;exercices&quot;: … }" />
          <UButton block variant="soft" :disabled="!replyText.trim()" @click="readReply">Lire les propositions</UButton>
        </div>

        <div v-if="reply" class="space-y-3">
          <p class="text-sm text-zinc-300">3. Décoche ce que tu refuses. Les fusions sont à cocher une par une, car elles sont définitives.</p>
          <p v-if="!reply.exercises.length && !reply.merges.length && !reply.sets.length" class="text-sm text-zinc-500">Aucune proposition exploitable.</p>

          <UCheckbox
            v-for="(m, i) in reply.merges" :key="`m${i}`"
            :model-value="accepted.has(`m${i}`)"
            :label="`Fusionner ${m.sources.map(s => `« ${s.name} »`).join(', ')} dans « ${m.target.name} »`"
            :description="m.reason"
            @update:model-value="toggle(`m${i}`)"
          />
          <UCheckbox
            v-for="(e, i) in reply.exercises" :key="`e${i}`"
            :model-value="accepted.has(`e${i}`)"
            :label="`${e.exercise.name} → ${[e.name, e.category && (e.category === 'cardio' ? 'cardio' : 'force'), e.load_type && `charge : ${LOAD_LABEL[e.load_type]}`].filter(Boolean).join(', ')}`"
            :description="e.reason"
            @update:model-value="toggle(`e${i}`)"
          />
          <UCheckbox
            v-for="(s, i) in reply.sets" :key="`s${i}`"
            :model-value="accepted.has(`s${i}`)"
            :label="`${s.exercise.name}, ${formatShortDate(s.entry.session_date)}, ${userName(s.entry.user_id)} : ${s.changes.map(c => describeChange(c, s.entry)).join(' · ')}`"
            :description="s.reason"
            @update:model-value="toggle(`s${i}`)"
          />

          <UAlert
            v-if="reply.rejected.length" color="warning" variant="soft"
            :title="`${reply.rejected.length} proposition(s) ignorée(s)`" :description="reply.rejected.join(' — ')"
          />
          <UButton block :disabled="!accepted.size" :loading="busy" @click="applyReply">Appliquer {{ accepted.size }} proposition(s)</UButton>
        </div>
      </div>

      <SetEditor
        :target="editing"
        :cardio="editingCardio"
        :user-name="editing ? userName(editing.entry.user_id) : ''"
        :busy="busy"
        @close="editing = null"
        @save="saveSet"
      />

      <UModal :open="pendingMerge !== null" title="Fusionner ces exercices ?" @update:open="open => { if (!open) pendingMerge = null }">
        <template #body>
          <p v-if="pendingMerge" class="text-sm text-zinc-300">
            L’historique et les programmes de « {{ pendingMerge.source.name }} » passent sur « {{ pendingMerge.target.name }} », puis « {{ pendingMerge.source.name }} » est supprimé.
          </p>
          <p class="mt-2 text-sm text-amber-400">Une fusion ne peut pas être annulée.</p>
        </template>
        <template #footer>
          <div class="flex justify-end gap-2 w-full">
            <UButton variant="ghost" color="neutral" @click="pendingMerge = null">Annuler</UButton>
            <UButton :loading="busy" @click="confirmMerge">Fusionner</UButton>
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>
