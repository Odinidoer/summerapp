<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../../zupu/i18n'
import { getImageUrl, canEditZupu } from '../../store/zupu'

const props = defineProps({
  imageId: { type: String, required: true },
})
const emit = defineEmits(['prev', 'next', 'set-avatar', 'close'])

const overlayRef = ref(null)
const visible = ref(false)
let closeTimer = null

const url = computed(() => getImageUrl(props.imageId))

function handleClose() {
  visible.value = false
  closeTimer = setTimeout(() => emit('close'), 300)
}

function handleKey(e) {
  if (e.key === 'Escape') handleClose()
  if (e.key === 'ArrowLeft') emit('prev')
  if (e.key === 'ArrowRight') emit('next')
}

function onOverlayClick(e) {
  if (e.target === e.currentTarget) handleClose()
}

onMounted(() => {
  document.body.style.overflow = 'hidden'
  requestAnimationFrame(() => {
    visible.value = true
  })
  document.addEventListener('keydown', handleKey)
})

onBeforeUnmount(() => {
  document.body.style.overflow = ''
  document.removeEventListener('keydown', handleKey)
  if (closeTimer) clearTimeout(closeTimer)
})
</script>

<template>
  <div
    ref="overlayRef"
    class="gallery-overlay"
    :class="{ visible }"
    @click="onOverlayClick"
  >
    <button class="gallery-viewer-close" aria-label="Close" @click="handleClose">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
      </svg>
    </button>

    <button class="gallery-viewer-nav prev" aria-label="Previous" @click="emit('prev')">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="15 18 9 12 15 6" />
      </svg>
    </button>
    <button class="gallery-viewer-nav next" aria-label="Next" @click="emit('next')">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="9 6 15 12 9 18" />
      </svg>
    </button>

    <div class="gallery-viewer-content">
      <img v-if="url" :src="url" alt="" class="gallery-viewer-img" />
      <button v-if="canEditZupu" class="gallery-viewer-avatar-btn" @click="emit('set-avatar')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
        {{ t('setAsAvatar') }}
      </button>
    </div>
  </div>
</template>
