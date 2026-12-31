<script setup>
import { computed, ref } from 'vue'
import { t } from '../../zupu/i18n'
import { parseIdCard, normalizeIdCard } from '../../zupu/utils/idCard'
import { normalizePhone, isValidPhone } from '../../zupu/utils/phone'
import IdCardBreakdown from './IdCardBreakdown.vue'
import { zupu, addRelation, addRelationToExisting, setFamilyIntroPersonId } from '../../store/zupu'

const props = defineProps({
  targetPersonId: { type: String, required: true },
})
const emit = defineEmits(['close'])

const RELATION_OPTIONS = [
  { value: 'father', labelKey: 'father', defaultGender: 'male' },
  { value: 'mother', labelKey: 'mother', defaultGender: 'female' },
  { value: 'son', labelKey: 'son', defaultGender: 'male' },
  { value: 'daughter', labelKey: 'daughter', defaultGender: 'female' },
  { value: 'brother', labelKey: 'brother', defaultGender: 'male' },
  { value: 'sister', labelKey: 'sister', defaultGender: 'female' },
  { value: 'husband', labelKey: 'husband', defaultGender: 'male' },
  { value: 'wife', labelKey: 'wife', defaultGender: 'female' },
]

const relationType = ref('son')
const mode = ref('new')
const name = ref('')
const idCard = ref('')
const phone = ref('')
const birthYear = ref('')
const birthMonth = ref('')
const birthDay = ref('')
const personQuery = ref('')
const selectedExistingId = ref('')

const targetPerson = computed(() => zupu.persons[props.targetPersonId])
const selectedOption = computed(
  () => RELATION_OPTIONS.find((o) => o.value === relationType.value) || RELATION_OPTIONS[2],
)

const existingCandidates = computed(() => {
  const q = personQuery.value.trim()
  return Object.values(zupu.persons)
    .filter((p) => p.id !== props.targetPersonId)
    .filter((p) => q === '' || p.name.includes(q))
})

const canSubmit = computed(() =>
  mode.value === 'new' ? Boolean(name.value.trim()) : Boolean(selectedExistingId.value),
)

function selectExisting(id) {
  selectedExistingId.value = id
}

function onIdCardInput(value) {
  idCard.value = value
  const info = parseIdCard(value)
  if (info.valid) {
    birthYear.value = String(info.birthYear)
    birthMonth.value = String(info.birthMonth)
    birthDay.value = String(info.birthDay)
  }
}

function handleSubmit() {
  if (!targetPerson.value || !canSubmit.value) return
  if (mode.value === 'existing') {
    addRelationToExisting(props.targetPersonId, relationType.value, selectedExistingId.value)
    emit('close')
    return
  }
  const info = parseIdCard(idCard.value)
  const by = birthYear.value
    ? parseInt(birthYear.value, 10)
    : info.valid
      ? info.birthYear
      : undefined
  let birthDate =
    birthMonth.value.trim() || birthDay.value.trim()
      ? `${birthMonth.value.trim()}/${birthDay.value.trim()}`
      : undefined
  if (!birthDate && info.valid) {
    birthDate = `${info.birthMonth}/${info.birthDay}`
  }
  const finalGender = info.valid ? info.gender : selectedOption.value.defaultGender
  const finalIdCard = normalizeIdCard(idCard.value) || undefined
  const finalPhone = normalizePhone(phone.value) || undefined
  addRelation(
    props.targetPersonId,
    relationType.value,
    name.value.trim(),
    finalGender,
    by,
    birthDate,
    finalIdCard,
    finalPhone,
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
          <div class="form-group-header">
            <label>{{ mode === 'new' ? t('name') : t('selectExistingPerson') }}</label>
            <div class="calendar-toggle add-mode-toggle">
              <button
                type="button"
                :class="{ active: mode === 'new' }"
                @click="mode = 'new'"
              >
                {{ t('createNewPerson') }}
              </button>
              <button
                type="button"
                :class="{ active: mode === 'existing' }"
                @click="mode = 'existing'"
              >
                {{ t('selectExistingPerson') }}
              </button>
            </div>
          </div>

          <template v-if="mode === 'new'">
            <input
              v-model="name"
              type="text"
              :placeholder="t('enterName')"
              autofocus
            />
          </template>
          <template v-else>
            <input
              v-model="personQuery"
              type="text"
              :placeholder="t('searchExistingPlaceholder')"
            />
            <div class="existing-person-list">
              <button
                v-for="p in existingCandidates"
                :key="p.id"
                type="button"
                class="existing-person-item"
                :class="{ selected: selectedExistingId === p.id }"
                @click="selectExisting(p.id)"
              >
                <span class="existing-person-name">{{ p.name }}</span>
                <span class="existing-person-meta">
                  {{ p.gender === 'male' ? '♂' : p.gender === 'female' ? '♀' : '' }}
                  {{ p.birthYear != null ? ` ${p.birthYear}` : '' }}
                </span>
              </button>
              <div v-if="existingCandidates.length === 0" class="existing-person-empty">
                {{ t('noMatchingPerson') }}
              </div>
            </div>
          </template>
        </div>

        <div v-if="mode === 'new'" class="form-group">
          <label>{{ t('idCard') }}</label>
          <input
            :value="idCard"
            type="text"
            inputmode="numeric"
            maxlength="18"
            :placeholder="t('idCardPlaceholder')"
            @input="onIdCardInput($event.target.value)"
          />
          <IdCardBreakdown :value="idCard" always-show />
        </div>

        <div v-if="mode === 'new'" class="form-group">
          <label>{{ t('phone') }}</label>
          <input
            v-model="phone"
            type="tel"
            inputmode="tel"
            maxlength="11"
            :placeholder="t('phonePlaceholder')"
          />
          <div v-if="phone.trim() && !isValidPhone(phone)" class="phone-hint error">
            {{ t('phoneInvalid') }}
          </div>
        </div>

        <div v-if="mode === 'new'" class="form-group">
          <label>{{ t('birthYearOptional') }}</label>
          <div class="field-row">
            <input
              v-model="birthYear"
              type="number"
              :placeholder="t('birthYearPlaceholder')"
            />
            <input
              v-model="birthMonth"
              type="text"
              :placeholder="t('monthPlaceholder')"
            />
            <input
              v-model="birthDay"
              type="text"
              :placeholder="t('dayPlaceholder')"
            />
          </div>
          <button type="button" class="add-family-intro-btn" @click="openFamilyIntro">
            {{ t('addFamilyIntro') }}
          </button>
        </div>

        <div class="dialog-actions">
          <button type="button" class="btn-cancel" @click="emit('close')">
            {{ t('cancel') }}
          </button>
          <button type="submit" class="btn-confirm" :disabled="!canSubmit">
            {{ t('confirmAdd') }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
