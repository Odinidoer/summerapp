<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { t } from '../../zupu/i18n'
import { compressImage, getImageFormat } from '../../zupu/utils/imageCompression'
import GalleryViewer from './GalleryViewer.vue'
import CropModal from './CropModal.vue'
import {
  zupu,
  canEditZupu,
  uuid,
  saveImage,
  deleteImage,
  updatePerson,
  getImageUrl,
} from '../../store/zupu'

const props = defineProps({
  personId: { type: String, required: true },
})
const emit = defineEmits(['close'])

const MAX_IMAGES = 9

const editMode = ref(false)
const viewerIdx = ref(null)
const cropSource = ref(null)
const dragIdx = ref(null)
const fileInputRef = ref(null)

const person = computed(() => zupu.persons[props.personId])
const galleryIds = computed(() => person.value?.galleryImageIds ?? [])
const viewerId = computed(() =>
  viewerIdx.value !== null ? galleryIds.value[viewerIdx.value] : null,
)

function openFilePicker() {
  if (!canEditZupu.value) return
  fileInputRef.value?.click()
}

async function handleUpload(files) {
  if (!canEditZupu.value || !files || !person.value) return
  const remaining = MAX_IMAGES - galleryIds.value.length
  const toAdd = Array.from(files).slice(0, remaining)
  const newIds = []
  try {
    for (const file of toAdd) {
      const compressed = await compressImage(file)
      const format = getImageFormat(compressed)
      const imageId = uuid()
      await saveImage(
        { id: imageId, personId: props.personId, format, kind: 'gallery' },
        compressed,
      )
      newIds.push(imageId)
    }
  } catch (e) {
    alert(e.message || '图片上传失败')
  }
  if (newIds.length > 0) {
    updatePerson(props.personId, {
      galleryImageIds: [...galleryIds.value, ...newIds],
    })
  }
}

async function handleDelete(imageId) {
  await deleteImage(imageId)
  const next = galleryIds.value.filter((id) => id !== imageId)
  updatePerson(props.personId, { galleryImageIds: next })
  if (person.value?.avatarImageId === imageId) {
    updatePerson(props.personId, { avatarImageId: undefined })
  }
}

async function handleSetAsAvatar(imageId) {
  const url = getImageUrl(imageId)
  if (!url) return
  try {
    const res = await fetch(url)
    const blob = await res.blob()
    const objectUrl = URL.createObjectURL(blob)
    viewerIdx.value = null
    cropSource.value = { url: objectUrl, blob }
  } catch {
    alert('图片读取失败')
  }
}

function closeCrop() {
  if (cropSource.value) {
    URL.revokeObjectURL(cropSource.value.url)
    cropSource.value = null
  }
}

function handleReorder(fromIdx, toIdx) {
  const next = [...galleryIds.value]
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved)
  updatePerson(props.personId, { galleryImageIds: next })
}

function onViewerPrev() {
  if (viewerIdx.value === null) return
  viewerIdx.value =
    (viewerIdx.value - 1 + galleryIds.value.length) % galleryIds.value.length
}

function onViewerNext() {
  if (viewerIdx.value === null) return
  viewerIdx.value = (viewerIdx.value + 1) % galleryIds.value.length
}

function onFileChange(e) {
  if (e.target.files) handleUpload(e.target.files)
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function openViewer(idx) {
  if (editMode.value) return
  viewerIdx.value = idx
}

function onDragStart(idx) {
  dragIdx.value = idx
}

function onDrop(idx) {
  if (dragIdx.value !== null && dragIdx.value !== idx) {
    handleReorder(dragIdx.value, idx)
  }
  dragIdx.value = null
}

onBeforeUnmount(closeCrop)
</script>

<template>
  <template v-if="person">
    <div class="dialog-overlay" @click="emit('close')">
      <div class="gallery-modal" @click.stop>
        <div class="gallery-header">
          <h3>{{ t('gallery') }}</h3>
          <div class="gallery-header-actions">
            <button
              v-if="canEditZupu && galleryIds.length > 0"
              class="gallery-edit-btn"
              @click="editMode = !editMode"
            >
              {{ editMode ? t('doneEditing') : t('editGallery') }}
            </button>
            <button class="close-btn" @click="emit('close')">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>

        <div class="gallery-grid">
          <div
            v-if="galleryIds.length === 0"
            class="gallery-upload-tile gallery-upload-tile--empty"
            @click="openFilePicker"
          >
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <polyline points="21 15 16 10 5 21" />
            </svg>
            <span>{{ t('noGalleryImages') }}</span>
          </div>

          <div
            v-for="(imageId, idx) in galleryIds"
            :key="imageId"
            class="gallery-thumb"
            :class="{ editable: editMode }"
            :draggable="editMode"
            @click="openViewer(idx)"
            @dragstart="onDragStart(idx)"
            @dragover.prevent
            @drop="onDrop(idx)"
          >
            <div class="gallery-thumb-image">
              <img v-if="getImageUrl(imageId)" :src="getImageUrl(imageId)" alt="" loading="lazy" />
            </div>
            <button
              v-if="editMode && canEditZupu"
              class="thumb-delete"
              aria-label="Delete"
              @click.stop="handleDelete(imageId)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          <button
            v-if="canEditZupu && !editMode && galleryIds.length > 0 && galleryIds.length < MAX_IMAGES"
            class="gallery-upload-tile"
            @click="openFilePicker"
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
        </div>

        <div v-if="editMode && canEditZupu" class="gallery-edit-bar">
          <span class="gallery-count">{{ galleryIds.length }}/{{ MAX_IMAGES }}</span>
          <button
            class="gallery-upload-btn"
            :disabled="galleryIds.length >= MAX_IMAGES"
            @click="openFilePicker"
          >
            {{ galleryIds.length >= MAX_IMAGES ? t('galleryFull') : t('uploadImage') }}
          </button>
        </div>

        <input
          ref="fileInputRef"
          type="file"
          accept="image/*"
          multiple
          style="display: none"
          @change="onFileChange"
        />
      </div>
    </div>

    <GalleryViewer
      v-if="viewerId && viewerIdx !== null"
      :image-id="viewerId"
      @prev="onViewerPrev"
      @next="onViewerNext"
      @set-avatar="handleSetAsAvatar(viewerId)"
      @close="viewerIdx = null"
    />

    <CropModal
      v-if="cropSource"
      :person-id="personId"
      :source-url="cropSource.url"
      :source-blob="cropSource.blob"
      @close="closeCrop"
    />
  </template>
</template>
