<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../zupu/i18n'
import { zupu, canEditZupu } from '../../store/zupu'

const props = defineProps({
  person: { type: Object, required: true },
  excludeIds: { type: Set, required: true },
})
const emit = defineEmits(['remove', 'replace', 'navigate'])

const editing = ref(false)
const query = ref('')
const showDropdown = ref(false)
const inputRef = ref(null)
const dropdownRef = ref(null)

watch(editing, async (val) => {
  if (val) {
    await nextTick()
    inputRef.value?.focus()
  }
})

const candidates = computed(() => {
  const q = query.value.trim()
  return Object.values(zupu.persons)
    .filter((p) => !props.excludeIds.has(p.id))
    .filter((p) => q === '' || p.name.includes(q))
})

function handleSelect(targetId) {
  emit('replace', targetId)
  editing.value = false
  showDropdown.value = false
  query.value = ''
}

function startEdit() {
  editing.value = true
  query.value = props.person.name
}

function cancelEdit() {
  editing.value = false
  query.value = ''
}

function handleClickOutside(e) {
  if (dropdownRef.value && !dropdownRef.value.contains(e.target)) {
    editing.value = false
    showDropdown.value = false
  }
}

onMounted(() => document.addEventListener('mousedown', handleClickOutside))
onBeforeUnmount(() => document.removeEventListener('mousedown', handleClickOutside))
</script>

<template>
  <div v-if="editing" ref="dropdownRef" class="relation-row editing">
    <input
      ref="inputRef"
      v-model="query"
      class="relation-search-input"
      :placeholder="t('searchNamePlaceholder')"
      @input="showDropdown = true"
      @focus="showDropdown = true"
    />
    <button class="relation-row-btn cancel" @click="cancelEdit">✕</button>
    <div v-if="showDropdown && candidates.length > 0" class="search-dropdown">
      <div
        v-for="c in candidates.slice(0, 8)"
        :key="c.id"
        class="search-dropdown-item"
        @mousedown.prevent="handleSelect(c.id)"
      >
        <span class="dropdown-name">{{ c.name }}</span>
        <span class="dropdown-info">
          {{ c.gender === 'male' ? '♂' : c.gender === 'female' ? '♀' : '' }}
          {{ c.birthYear ? ` ${c.birthYear}` : '' }}
        </span>
      </div>
    </div>
  </div>

  <div v-else class="relation-row">
    <span class="relation-row-name navigable" @click="emit('navigate', person.id)">
      {{ person.name }}
    </span>
    <div v-if="canEditZupu" class="relation-row-actions">
      <button class="relation-row-btn edit" :title="t('replace')" @click="startEdit">✎</button>
      <button
        class="relation-row-btn remove"
        :title="t('removeRelation')"
        @click="emit('remove')"
      >
        ✕
      </button>
    </div>
  </div>
</template>
