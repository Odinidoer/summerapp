<script setup>
import { onBeforeUnmount, reactive, ref } from 'vue'
import { t } from '../../zupu/i18n'
import { getImageFormat } from '../../zupu/utils/imageCompression'
import {
  zupu,
  uuid,
  saveImage,
  deleteImage,
  updatePerson,
} from '../../store/zupu'

const props = defineProps({
  personId: { type: String, required: true },
  sourceUrl: { type: String, required: true },
  sourceBlob: { type: Blob, required: true },
})
const emit = defineEmits(['close'])

const imgRef = ref(null)
const display = reactive({ w: 0, h: 0 })
const crop = reactive({ x: 0, y: 0, size: 0 })
const busy = ref(false)

let drag = null

function onImageLoad(e) {
  const img = e.currentTarget
  display.w = img.clientWidth
  display.h = img.clientHeight
  const size = Math.min(display.w, display.h) * 0.8
  crop.size = size
  crop.x = (display.w - size) / 2
  crop.y = (display.h - size) / 2
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val))
}

function onPointerMove(e) {
  if (!drag) return
  const dx = e.clientX - drag.startX
  const dy = e.clientY - drag.startY
  if (drag.mode === 'move') {
    crop.x = clamp(drag.cropX + dx, 0, Math.max(0, display.w - crop.size))
    crop.y = clamp(drag.cropY + dy, 0, Math.max(0, display.h - crop.size))
  } else if (drag.mode === 'resize') {
    const maxSize = Math.min(display.w - drag.cropX, display.h - drag.cropY)
    const delta = Math.max(dx, dy)
    crop.size = clamp(drag.size + delta, 20, Math.max(20, maxSize))
  }
}

function stopDrag() {
  drag = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', stopDrag)
}

function startMove(e) {
  if (e.button !== undefined && e.button !== 0) return
  drag = {
    mode: 'move',
    startX: e.clientX,
    startY: e.clientY,
    cropX: crop.x,
    cropY: crop.y,
    size: crop.size,
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopDrag)
}

function startResize(e) {
  if (e.button !== undefined && e.button !== 0) return
  drag = {
    mode: 'resize',
    startX: e.clientX,
    startY: e.clientY,
    cropX: crop.x,
    cropY: crop.y,
    size: crop.size,
  }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', stopDrag)
}

async function produceCroppedBlob() {
  const img = imgRef.value
  if (!img || crop.size <= 0 || display.w <= 0) return props.sourceBlob
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  const scaleX = img.naturalWidth / display.w
  const scaleY = img.naturalHeight / display.h
  ctx.drawImage(
    img,
    crop.x * scaleX,
    crop.y * scaleY,
    crop.size * scaleX,
    crop.size * scaleY,
    0,
    0,
    256,
    256,
  )
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || props.sourceBlob), 'image/jpeg', 0.9)
  })
}

async function handleConfirm() {
  if (busy.value) return
  busy.value = true
  try {
    const blob = await produceCroppedBlob()
    const imageId = uuid()
    const format = getImageFormat(blob)
    const oldAvatarId = zupu.persons[props.personId]?.avatarImageId
    await saveImage({ id: imageId, personId: props.personId, format, kind: 'avatar' }, blob)
    updatePerson(props.personId, { avatarImageId: imageId })
    if (oldAvatarId && oldAvatarId !== imageId) {
      deleteImage(oldAvatarId)
    }
    emit('close')
  } catch (e) {
    alert(e.message || '头像保存失败')
  } finally {
    busy.value = false
  }
}

onBeforeUnmount(stopDrag)
</script>

<template>
  <div class="dialog-overlay" @click="emit('close')">
    <div class="crop-modal" @click.stop>
      <h3>{{ t('cropAvatar') }}</h3>
      <div class="crop-container">
        <div class="crop-stage">
          <img
            ref="imgRef"
            :src="sourceUrl"
            alt="Crop preview"
            @load="onImageLoad"
          />
          <div
            v-if="display.w > 0 && crop.size > 0"
            class="crop-box"
            :style="{
              left: `${crop.x}px`,
              top: `${crop.y}px`,
              width: `${crop.size}px`,
              height: `${crop.size}px`,
            }"
            @pointerdown="startMove"
          >
            <div class="crop-handle" @pointerdown.prevent.stop="startResize"></div>
          </div>
        </div>
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn-cancel" @click="emit('close')">
          {{ t('cancel') }}
        </button>
        <button type="button" class="btn-confirm" :disabled="busy" @click="handleConfirm">
          {{ t('confirmCrop') }}
        </button>
      </div>
    </div>
  </div>
</template>
