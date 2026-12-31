<script setup>
import { computed, ref, watch } from 'vue'
import { t } from '../../zupu/i18n'
import RelationEditor from './RelationEditor.vue'
import CropModal from './CropModal.vue'
import GalleryModal from './GalleryModal.vue'
import IdCardBreakdown from './IdCardBreakdown.vue'
import { parseIdCard, normalizeIdCard, formatIdCard } from '../../zupu/utils/idCard'
import { normalizePhone, isValidPhone, formatPhone } from '../../zupu/utils/phone'
import {
  zupu,
  canEditZupu,
  updatePerson,
  removePerson,
  selectPerson,
  getImageUrl,
} from '../../store/zupu'

const person = computed(() =>
  zupu.selectedPersonId ? zupu.persons[zupu.selectedPersonId] : null,
)

const editing = ref(false)
const editName = ref('')
const editIdCard = ref('')
const editPhone = ref('')
const editBirthYear = ref('')
const editBirthMonth = ref('')
const editBirthDay = ref('')
const editGender = ref('unknown')
const editTitle = ref('')
const editBio = ref('')
const editDeathYear = ref('')
const editDeathMonth = ref('')
const editDeathDay = ref('')
const editBirthCalendarType = ref('solar')
const editDeathCalendarType = ref('solar')

const showCrop = ref(false)
const showGallery = ref(false)
const avatarFileUrl = ref(null)
const avatarFileBlob = ref(null)
const avatarFileRef = ref(null)

const avatarUrl = computed(() => getImageUrl(person.value?.avatarImageId))

const siblings = computed(() => {
  const p = person.value
  if (!p) return []
  const ids = new Set()
  for (const pid of p.parentIds || []) {
    const parent = zupu.persons[pid]
    if (!parent) continue
    for (const cid of parent.childrenIds || []) {
      if (cid !== p.id && zupu.persons[cid]) ids.add(cid)
    }
  }
  return [...ids].map((id) => zupu.persons[id])
})

function formatBirthday(p) {
  if (!p) return ''
  const parts = []
  if (p.birthYear !== undefined && p.birthYear !== null && p.birthYear !== '') {
    parts.push(`${p.birthYear}年`)
  }
  if (p.birthDate) {
    const [month, day] = String(p.birthDate).split('/')
    if (month) parts.push(`${month}月`)
    if (day) parts.push(`${day}日`)
  }
  return parts.join('')
}

function startEdit() {
  if (!person.value) return
  const p = person.value
  editName.value = p.name
  editIdCard.value = p.idCard ?? ''
  editPhone.value = p.phone ?? ''
  editBirthYear.value = p.birthYear?.toString() ?? ''
  const bdParts = (p.birthDate ?? '').split('/')
  editBirthMonth.value = bdParts[0] ?? ''
  editBirthDay.value = bdParts[1] ?? ''
  editGender.value = p.gender
  editTitle.value = p.title ?? ''
  editBio.value = p.bio ?? ''
  editDeathYear.value = p.deathYear ?? ''
  const ddParts = (p.deathDate ?? '').split('/')
  editDeathMonth.value = ddParts[0] ?? ''
  editDeathDay.value = ddParts[1] ?? ''
  editBirthCalendarType.value = p.birthCalendarType ?? 'solar'
  editDeathCalendarType.value = p.deathCalendarType ?? 'solar'
  editing.value = true
}

function onIdCardInput(value) {
  editIdCard.value = value
  const info = parseIdCard(value)
  if (info.valid) {
    editBirthYear.value = String(info.birthYear)
    editBirthMonth.value = String(info.birthMonth)
    editBirthDay.value = String(info.birthDay)
    editGender.value = info.gender
    editBirthCalendarType.value = 'solar'
  }
}

function saveEdit() {
  if (!person.value) return
  const p = person.value
  const birthDate =
    editBirthMonth.value.trim() || editBirthDay.value.trim()
      ? `${editBirthMonth.value.trim()}/${editBirthDay.value.trim()}`
      : undefined
  const deathDate =
    editDeathMonth.value.trim() || editDeathDay.value.trim()
      ? `${editDeathMonth.value.trim()}/${editDeathDay.value.trim()}`
      : undefined
  updatePerson(p.id, {
    name: editName.value.trim() || p.name,
    idCard: normalizeIdCard(editIdCard.value) || undefined,
    phone: normalizePhone(editPhone.value) || undefined,
    birthYear: editBirthYear.value ? parseInt(editBirthYear.value, 10) : undefined,
    birthDate,
    deathYear: editDeathYear.value.trim() || undefined,
    deathDate,
    birthCalendarType: editBirthCalendarType.value,
    deathCalendarType: editDeathCalendarType.value,
    gender: editGender.value,
    title: editTitle.value.trim() || undefined,
    bio: editBio.value.trim() || undefined,
  })
  editing.value = false
}

function handleDelete() {
  if (!person.value) return
  if (window.confirm(t('confirmDelete', { name: person.value.name }))) {
    removePerson(person.value.id)
    selectPerson(null)
  }
}

function onAvatarClick() {
  if (!canEditZupu.value) return
  avatarFileRef.value?.click()
}

function handleAvatarFile(e) {
  const file = e.target.files?.[0]
  if (!file) return
  const url = URL.createObjectURL(file)
  avatarFileUrl.value = url
  avatarFileBlob.value = file
  showCrop.value = true
  if (avatarFileRef.value) avatarFileRef.value.value = ''
}

function closeCrop() {
  showCrop.value = false
  if (avatarFileUrl.value) URL.revokeObjectURL(avatarFileUrl.value)
  avatarFileUrl.value = null
  avatarFileBlob.value = null
}

watch(
  () => zupu.selectedPersonId,
  () => {
    editing.value = false
    showGallery.value = false
    closeCrop()
  },
)
</script>

<template>
  <template v-if="person && zupu.sidebarOpen">
    <div class="sidebar-backdrop" @click="selectPerson(null)" />
    <div class="sidebar">
      <div class="sidebar-header">
        <h3>{{ person.name }}</h3>
        <button class="close-btn" @click="selectPerson(null)">✕</button>
      </div>

      <div v-if="editing" class="sidebar-edit">
        <div class="form-group">
          <label>{{ t('name') }}</label>
          <input v-model="editName" />
        </div>
        <div class="form-group">
          <label>{{ t('gender') }}</label>
          <select v-model="editGender">
            <option value="male">{{ t('male') }}</option>
            <option value="female">{{ t('female') }}</option>
            <option value="unknown">{{ t('unknown') }}</option>
          </select>
        </div>
        <div class="form-group">
          <label>{{ t('title') }}</label>
          <input v-model="editTitle" :placeholder="t('titlePlaceholder')" />
        </div>
        <div class="form-group">
          <label>{{ t('idCard') }}</label>
          <input
            :value="editIdCard"
            type="text"
            inputmode="numeric"
            maxlength="18"
            :placeholder="t('idCardPlaceholder')"
            @input="onIdCardInput($event.target.value)"
          />
          <IdCardBreakdown :value="editIdCard" always-show />
        </div>
        <div class="form-group">
          <label>{{ t('phone') }}</label>
          <input
            v-model="editPhone"
            type="tel"
            inputmode="tel"
            maxlength="11"
            :placeholder="t('phonePlaceholder')"
          />
          <div
            v-if="editPhone.trim() && !isValidPhone(editPhone)"
            class="phone-hint error"
          >
            {{ t('phoneInvalid') }}
          </div>
        </div>
        <div class="form-group">
          <div class="form-group-header">
            <label>{{ t('birthDate') }}</label>
            <div class="calendar-toggle">
              <button
                type="button"
                :class="{ active: editBirthCalendarType === 'solar' }"
                @click="editBirthCalendarType = 'solar'"
              >
                {{ t('solar') }}
              </button>
              <button
                type="button"
                :class="{ active: editBirthCalendarType === 'lunar' }"
                @click="editBirthCalendarType = 'lunar'"
              >
                {{ t('lunar') }}
              </button>
            </div>
          </div>
          <div class="field-row">
            <input
              v-model="editBirthYear"
              type="number"
              :placeholder="t('birthYearPlaceholder')"
            />
            <input
              v-model="editBirthMonth"
              type="text"
              :placeholder="t('monthPlaceholder')"
            />
            <input
              v-model="editBirthDay"
              type="text"
              :placeholder="t('dayPlaceholder')"
            />
          </div>
        </div>
        <div class="form-group">
          <div class="form-group-header">
            <label>{{ t('deathYear') }}</label>
            <div class="calendar-toggle">
              <button
                type="button"
                :class="{ active: editDeathCalendarType === 'solar' }"
                @click="editDeathCalendarType = 'solar'"
              >
                {{ t('solar') }}
              </button>
              <button
                type="button"
                :class="{ active: editDeathCalendarType === 'lunar' }"
                @click="editDeathCalendarType = 'lunar'"
              >
                {{ t('lunar') }}
              </button>
            </div>
          </div>
          <div class="field-row">
            <input
              v-model="editDeathYear"
              type="text"
              :placeholder="t('deathYearPlaceholder')"
            />
            <input
              v-model="editDeathMonth"
              type="text"
              :placeholder="t('monthPlaceholder')"
            />
            <input
              v-model="editDeathDay"
              type="text"
              :placeholder="t('dayPlaceholder')"
            />
          </div>
        </div>
        <div class="form-group">
          <label>{{ t('bio') }}</label>
          <textarea
            v-model="editBio"
            class="bio-textarea"
            :placeholder="t('bioPlaceholder')"
            rows="5"
          ></textarea>
        </div>
        <div class="sidebar-actions">
          <button class="btn-confirm" @click="saveEdit">{{ t('save') }}</button>
          <button class="btn-cancel" @click="editing = false">{{ t('cancel') }}</button>
        </div>
      </div>

      <template v-else>
        <div class="sidebar-avatar-section">
          <div
            class="sidebar-avatar"
            :class="{ readonly: !canEditZupu }"
            :title="canEditZupu ? t('setAvatar') : ''"
            @click="onAvatarClick"
          >
            <img v-if="avatarUrl" :src="avatarUrl" :alt="person.name" />
            <div v-else class="sidebar-avatar-placeholder">
              {{ person.name.charAt(0) }}
            </div>
          </div>
          <input
            ref="avatarFileRef"
            type="file"
            accept="image/*"
            style="display: none"
            @change="handleAvatarFile"
          />
        </div>

        <div class="sidebar-info">
          <div class="info-row">
            <span class="info-label">{{ t('gender') }}</span>
            <span>
              {{
                person.gender === 'male'
                  ? t('maleSymbol')
                  : person.gender === 'female'
                    ? t('femaleSymbol')
                    : t('unknown')
              }}
            </span>
          </div>
          <div v-if="person.title" class="info-row">
            <span class="info-label">{{ t('title') }}</span>
            <span>{{ person.title }}</span>
          </div>
          <div v-if="person.idCard" class="info-row">
            <span class="info-label">{{ t('idCard') }}</span>
            <span class="id-card-value">{{ formatIdCard(person.idCard) }}</span>
          </div>
          <IdCardBreakdown v-if="person.idCard" :value="person.idCard" />
          <div v-if="person.phone" class="info-row">
            <span class="info-label">{{ t('phone') }}</span>
            <span class="phone-value">{{ formatPhone(person.phone) }}</span>
          </div>
          <div v-if="person.birthYear || person.birthDate" class="info-row">
            <span class="info-label">{{ t('birthDate') }}</span>
            <span>
              {{ formatBirthday(person) }}{{
                person.birthCalendarType === 'lunar' ? ` ${t('lunar')}` : ''
              }}
            </span>
          </div>
          <div class="info-row">
            <span class="info-label">{{ t('generation') }}</span>
            <span>{{ t('generationValue', { gen: person.generation }) }}</span>
          </div>
          <div v-if="person.deathYear" class="info-row">
            <span class="info-label">{{ t('deathYear') }}</span>
            <span>
              {{ person.deathYear }}{{ person.deathDate ? ` (${person.deathDate})` : '' }}{{
                person.deathCalendarType === 'lunar' ? ` ${t('lunar')}` : ''
              }}
            </span>
          </div>
        </div>

        <div v-if="person.bio" class="bio-section">
          <div class="bio-label">{{ t('bio') }}</div>
          <div class="bio-content">{{ person.bio }}</div>
        </div>

        <div class="sidebar-relations">
          <RelationEditor
            :person-id="person.id"
            relation-type="parent"
            :label="t('parents')"
            :current-ids="person.parentIds"
          />
          <RelationEditor
            :person-id="person.id"
            relation-type="spouse"
            :label="t('spouse')"
            :current-ids="person.spouseIds"
          />
          <RelationEditor
            :person-id="person.id"
            relation-type="child"
            :label="t('children')"
            :current-ids="person.childrenIds"
          />
          <div v-if="siblings.length" class="relation-editor-group">
            <h4>{{ t('siblings') }}</h4>
            <div v-for="s in siblings" :key="s.id" class="relation-row">
              <span class="relation-row-name navigable" @click="selectPerson(s.id)">
                {{ s.name }}
              </span>
            </div>
          </div>
        </div>

        <div class="sidebar-actions">
          <button class="btn-gallery" @click="showGallery = true">{{ t('gallery') }}</button>
          <button v-if="canEditZupu" class="btn-edit" @click="startEdit">{{ t('edit') }}</button>
          <button v-if="canEditZupu" class="btn-delete" @click="handleDelete">
            {{ t('delete') }}
          </button>
        </div>

        <CropModal
          v-if="showCrop && avatarFileUrl && avatarFileBlob"
          :person-id="person.id"
          :source-url="avatarFileUrl"
          :source-blob="avatarFileBlob"
          @close="closeCrop"
        />
        <GalleryModal
          v-if="showGallery"
          :person-id="person.id"
          @close="showGallery = false"
        />
      </template>
    </div>
  </template>
</template>
