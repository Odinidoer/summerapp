<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../zupu/i18n'
import { zupu } from '../../store/zupu'

const props = defineProps({
  excludeIds: { type: Set, required: true },
})
const emit = defineEmits(['add'])

const active = ref(false)
const query = ref('')
const showDropdown = ref(false)
const inputRef = ref(null)
const containerRef = ref(null)

watch(active, async (val) => {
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
  emit('add', targetId)
  active.value = false
  showDropdown.value = false
  query.value = ''
}

function cancel() {
  active.value = false
  query.value = ''
}

function handleClickOutside(e) {
  if (containerRef.value && !containerRef.value.contains(e.target)) {
    active.value = false
    showDropdown.value = false
    query.value = ''
  }
}

onMounted(() => document.addEventListener('mousedown', handleClickOutside))
onBeforeUnmount(() => document.removeEventListener('mousedown', handleClickOutside))
</script>

<template>
  <div v-if="!active" class="relation-add-row" @click="active = true">
    <span class="relation-add-icon">+</span>
    <span>{{ t('addRelation') }}</span>
  </div>

  <div v-else ref="containerRef" class="relation-row editing">
    <input
      ref="inputRef"
      v-model="query"
      class="relation-search-input"
      :placeholder="t('searchNamePlaceholder')"
      @input="showDropdown = true"
      @focus="showDropdown = true"
    />
    <button class="relation-row-btn cancel" @click="cancel">✕</button>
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
</template>
