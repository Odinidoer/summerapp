<script setup>
import { computed } from 'vue'
import { t } from '../../zupu/i18n'
import { parseIdCard } from '../../zupu/utils/idCard'

const props = defineProps({
  value: { type: String, default: '' },
  alwaysShow: { type: Boolean, default: false },
})

const info = computed(() => parseIdCard(props.value))

const birthText = computed(() => {
  if (!info.value.birthYear) return '—'
  const mm = String(info.value.birthMonth).padStart(2, '0')
  const dd = String(info.value.birthDay).padStart(2, '0')
  return `${info.value.birthYear}-${mm}-${dd}`
})

const sequenceText = computed(() => {
  if (!info.value.sequenceCode) return '—'
  const genderText =
    info.value.gender === 'male'
      ? t('idCardGenderMale')
      : info.value.gender === 'female'
        ? t('idCardGenderFemale')
        : ''
  return `${info.value.sequenceCode}${genderText ? ` · ${genderText}` : ''}`
})

const checkText = computed(() => {
  if (info.value.format === '15') return '旧版无校验码'
  if (!info.value.checkCode) return '—'
  const mark = info.value.checkValid ? '✓' : '✗'
  return `${info.value.checkCode} ${mark}`
})

const showError = computed(
  () =>
    Boolean(info.value.error) &&
    (props.alwaysShow ? info.value.raw.length >= 15 : info.value.raw.length > 0),
)
</script>

<template>
  <div v-if="alwaysShow || value" class="id-card-breakdown">
    <div class="id-card-part">
      <div class="id-card-part-label">{{ t('idCardAddress') }}</div>
      <div class="id-card-part-value">{{ info.addressCode || '—' }}</div>
    </div>
    <div class="id-card-part">
      <div class="id-card-part-label">{{ t('idCardBirth') }}</div>
      <div class="id-card-part-value">{{ birthText }}</div>
    </div>
    <div class="id-card-part">
      <div class="id-card-part-label">{{ t('idCardSequence') }}</div>
      <div class="id-card-part-value">{{ sequenceText }}</div>
    </div>
    <div class="id-card-part">
      <div class="id-card-part-label">{{ t('idCardCheck') }}</div>
      <div class="id-card-part-value">{{ checkText }}</div>
    </div>
    <div v-if="showError" class="id-card-error">{{ info.error }}</div>
  </div>
</template>
