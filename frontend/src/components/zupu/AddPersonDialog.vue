<script setup>
import { computed, ref } from 'vue'
import { t } from '../../zupu/i18n'
import { zupu, addRelation, setFamilyIntroPersonId } from '../../store/zupu'

const props = defineProps({
  targetPersonId: { type: String, required: true },
})
const emit = defineEmits(['close'])

const RELATION_OPTIONS = [
  { value: 'father', labelKey: 'father', defaultGender: 'male' },
  { value: 'mother', labelKey: 'mother', defaultGender: 'female' },
  { value: 'son', labelKey: 'son', defaultGender: 'male' },
  { value: 'daughter', labelKey: 'daughter', defaultGender: 'female' },
  { value: 'husband', labelKey: 'husband', defaultGender: 'male' },
  { value: 'wife', labelKey: 'wife', defaultGender: 'female' },
]

const relationType = ref('son')
const name = ref('')
const birthYear = ref('')

const targetPerson = computed(() => zupu.persons[props.targetPersonId])
const selectedOption = computed(
  () => RELATION_OPTIONS.find((o) => o.value === relationType.value) || RELATION_OPTIONS[2],
)

function handleSubmit() {
  if (!name.value.trim() || !targetPerson.value) return
  const by = birthYear.value ? parseInt(birthYear.value, 10) : undefined
  addRelation(
    props.targetPersonId,
    relationType.value,
    name.value.trim(),
    selectedOption.value.defaultGender,
    by,
  )
  emit('close')
}

function openFamilyIntro() {
  setFamilyIntroPersonId(props.targetPersonId, true)
  emit('close')
}
</script>

<template>
  <div v-if="targetPerson" class="dialog-overlay" @click="emit('close')">
    <div class="dialog" @click.stop>
      <h3>{{ t('addRelativeTitle', { name: targetPerson.name }) }}</h3>
      <form @submit.prevent="handleSubmit">
        <div class="form-group">
          <label>{{ t('relationType') }}</label>
          <div class="relation-buttons">
            <button
              v-for="opt in RELATION_OPTIONS"
              :key="opt.value"
              type="button"
              class="relation-btn"
              :class="{ active: relationType === opt.value }"
              @click="relationType = opt.value"
            >
              {{ t(opt.labelKey) }}
            </button>
          </div>
        </div>

        <div class="form-group">
          <label>{{ t('name') }}</label>
          <input
            v-model="name"
            type="text"
            :placeholder="t('enterName')"
            autofocus
          />
        </div>

        <div class="form-group">
          <label>{{ t('birthYearOptional') }}</label>
          <input
            v-model="birthYear"
            type="number"
            :placeholder="t('birthYearPlaceholder')"
          />
          <button type="button" class="add-family-intro-btn" @click="openFamilyIntro">
            {{ t('addFamilyIntro') }}
          </button>
        </div>

        <div class="dialog-actions">
          <button type="button" class="btn-cancel" @click="emit('close')">
            {{ t('cancel') }}
          </button>
          <button type="submit" class="btn-confirm" :disabled="!name.trim()">
            {{ t('confirmAdd') }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
