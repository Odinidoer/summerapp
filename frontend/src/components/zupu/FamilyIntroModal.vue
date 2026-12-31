<script setup>
import { computed, ref, watch } from 'vue'
import { t } from '../../zupu/i18n'
import {
  zupu,
  updatePerson,
  setFamilyIntroPersonId,
  canEditZupu,
} from '../../store/zupu'

const editText = ref('')

const person = computed(() =>
  zupu.familyIntroPersonId ? zupu.persons[zupu.familyIntroPersonId] : null,
)

watch(
  () => [zupu.familyIntroPersonId, zupu.familyIntroEditMode],
  () => {
    editText.value = person.value?.familyIntro ?? ''
  },
  { immediate: true },
)

function startEdit() {
  editText.value = person.value?.familyIntro ?? ''
  setFamilyIntroPersonId(zupu.familyIntroPersonId, true)
}

function saveEdit() {
  if (!person.value) return
  updatePerson(person.value.id, { familyIntro: editText.value.trim() || undefined })
  setFamilyIntroPersonId(null)
}

function close() {
  setFamilyIntroPersonId(null)
}
</script>

<template>
  <div v-if="person" class="family-intro-overlay" @click="close">
    <div class="family-intro-modal" @click.stop>
      <div class="family-intro-header">
        <h3>{{ t('familyIntroTitle') }}</h3>
        <button class="family-intro-close" @click="close">✕</button>
      </div>
      <div class="family-intro-person-name">{{ person.name }}</div>

      <template v-if="zupu.familyIntroEditMode">
        <textarea
          v-model="editText"
          class="family-intro-textarea"
          :placeholder="t('familyIntroPlaceholder')"
          autofocus
        ></textarea>
        <div class="family-intro-actions">
          <button class="btn-cancel" @click="close">{{ t('cancel') }}</button>
          <button class="btn-save" @click="saveEdit">{{ t('save') }}</button>
        </div>
      </template>
      <template v-else>
        <div class="family-intro-content">{{ person.familyIntro }}</div>
        <div class="family-intro-actions">
          <button class="btn-cancel" @click="close">{{ t('close') }}</button>
          <button v-if="canEditZupu" class="btn-edit" @click="startEdit">
            {{ t('editFamilyIntro') }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>
