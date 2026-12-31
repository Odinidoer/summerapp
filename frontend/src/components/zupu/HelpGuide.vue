<script setup>
import { t } from '../../zupu/i18n'

defineProps({
  open: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])
</script>

<template>
  <div v-if="open" class="help-overlay" @click="emit('close')">
    <div class="help-modal" @click.stop>
      <div class="help-header">
        <h2>{{ t('helpTitle') }}</h2>
        <button type="button" class="help-close-btn" @click="emit('close')">✕</button>
      </div>
      <div class="help-body">
        <div class="help-section">
          <h3>{{ t('helpTreeManagerTitle') }}</h3>
          <p>{{ t('helpTreeManagerContent') }}</p>
        </div>
        <div class="help-section">
          <h3>{{ t('helpAddPersonTitle') }}</h3>
          <p>{{ t('helpAddPersonContent') }}</p>
        </div>
        <div class="help-section">
          <h3>{{ t('helpAddRelationTitle') }}</h3>
          <p>{{ t('helpAddRelationContent') }}</p>
        </div>
        <div class="help-section">
          <h3>{{ t('helpEditInfoTitle') }}</h3>
          <p>{{ t('helpEditInfoContent') }}</p>
        </div>
        <div class="help-section">
          <h3>{{ t('helpSelectTitle') }}</h3>
          <p>{{ t('helpSelectContent') }}</p>
        </div>
        <div class="help-section">
          <h3>{{ t('helpRelationChainTitle') }}</h3>
          <p>{{ t('helpRelationChainContent') }}</p>
        </div>
        <div class="help-section">
          <h3>{{ t('helpDataSafetyTitle') }}</h3>
          <p>{{ t('helpDataSafetyContent') }}</p>
        </div>
        <div class="help-section">
          <h3>{{ t('helpImportExportTitle') }}</h3>
          <p>{{ t('helpImportExportContent') }}</p>
        </div>
      </div>
    </div>
  </div>
</template>
