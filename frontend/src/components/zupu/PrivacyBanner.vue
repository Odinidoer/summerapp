<script setup>
import { ref } from 'vue'
import { t } from '../../zupu/i18n'

const STORAGE_KEY = 'zupu_privacy_dismissed'
const visible = ref(localStorage.getItem(STORAGE_KEY) !== 'true')

function handleDismiss() {
  localStorage.setItem(STORAGE_KEY, 'true')
  visible.value = false
}
</script>

<template>
  <div v-if="visible" class="privacy-banner">
    <span>{{ t('privacyMessage') }}</span>
    <button type="button" class="privacy-dismiss-btn" @click="handleDismiss">
      {{ t('gotIt') }}
    </button>
  </div>
</template>
