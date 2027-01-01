<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../../zupu/i18n'
import {
  zupu,
  canEditZupu,
  addPerson,
  reset,
  autoArrange,
  setLayoutMode,
  toggleRelationMode,
} from '../../store/zupu'

const emit = defineEmits(['open-help'])

const showNewPerson = ref(false)
const newName = ref('')
const newGender = ref('male')
const moreOpen = ref(false)

const personCount = computed(() => Object.keys(zupu.persons).length)

const relationHint = computed(() => {
  if (!zupu.relationMode) return ''
  if (zupu.relationPickedIds.length === 0) return t('relationHint1')
  const name = zupu.persons[zupu.relationPickedIds[0]]?.name ?? ''
  return t('relationHint2', { name })
})

function handleAddRoot() {
  if (!newName.value.trim() || !canEditZupu.value) return
  addPerson(newName.value.trim(), newGender.value)
  newName.value = ''
  showNewPerson.value = false
}

async function handleReset() {
  if (!canEditZupu.value) return
  if (personCount.value > 0 && !window.confirm(t('confirmClear'))) return
  await reset()
}

function handleAutoArrange() {
  if (!canEditZupu.value) return
  autoArrange()
}

function onResize() {
  if (window.innerWidth > 640) moreOpen.value = false
}

onMounted(() => window.addEventListener('resize', onResize))
onBeforeUnmount(() => window.removeEventListener('resize', onResize))
</script>

<template>
  <div class="toolbar-row">
    <div class="toolbar">
      <div class="toolbar-left">
        <router-link to="/" class="zupu-back-btn" aria-label="返回首页" title="返回首页">
          ←
        </router-link>
        <h1 class="app-title">{{ t('appTitle') }}</h1>
        <span class="person-count">{{ t('personCount', { count: personCount }) }}</span>
        <button
          v-if="canEditZupu"
          type="button"
          class="zupu-arrange-btn"
          @click="handleAutoArrange"
        >
          {{ t('autoArrange') }}
        </button>
        <div class="layout-switch" role="group" :aria-label="t('switchLayout')">
          <button
            type="button"
            class="layout-switch-btn"
            :class="{ active: zupu.layoutMode === 'dag' }"
            @click="setLayoutMode('dag')"
          >
            {{ t('layoutDag') }}
          </button>
          <button
            type="button"
            class="layout-switch-btn"
            :class="{ active: zupu.layoutMode === 'tree' }"
            @click="setLayoutMode('tree')"
          >
            {{ t('layoutTree') }}
          </button>
          <button
            type="button"
            class="layout-switch-btn"
            :class="{ active: zupu.layoutMode === 'cyto' }"
            @click="setLayoutMode('cyto')"
          >
            {{ t('layoutCyto') }}
          </button>
        </div>
        <span v-if="zupu.relationMode" class="relation-hint">{{ relationHint }}</span>
        <span v-if="canEditZupu && zupu.saving" class="save-status">保存中…</span>
        <span
          v-if="canEditZupu && zupu.saveError"
          class="save-status error"
          :title="zupu.saveError"
        >保存失败</span>
        <span v-if="!canEditZupu" class="readonly-hint">访客只读</span>
      </div>

      <div class="toolbar-right">
        <template v-if="zupu.relationMode">
          <button class="toolbar-btn active" @click="toggleRelationMode">
            {{ t('exitRelationView') }}
          </button>
        </template>
        <template v-else-if="showNewPerson">
          <div class="inline-form">
            <input
              v-model="newName"
              :placeholder="t('namePlaceholder')"
              autofocus
              @keydown.enter="handleAddRoot"
            />
            <select v-model="newGender">
              <option value="male">{{ t('male') }}</option>
              <option value="female">{{ t('female') }}</option>
            </select>
            <button class="toolbar-btn primary" @click="handleAddRoot">
              {{ t('add') }}
            </button>
            <button class="toolbar-btn" @click="showNewPerson = false">
              {{ t('cancel') }}
            </button>
          </div>
        </template>
        <template v-else>
          <button
            v-if="canEditZupu"
            class="toolbar-btn primary"
            @click="showNewPerson = true"
          >
            {{ t('addPerson') }}
          </button>
          <button class="toolbar-btn" @click="toggleRelationMode">
            {{ t('showRelation') }}
          </button>
          <button
            v-if="canEditZupu"
            class="toolbar-btn danger"
            @click="handleReset"
          >
            {{ t('clear') }}
          </button>
        </template>

        <div class="mobile-extra">
          <button
            type="button"
            class="mobile-more-btn"
            :aria-label="t('moreActions')"
            @click="moreOpen = !moreOpen"
          >⋯</button>
        </div>
      </div>
    </div>

    <div class="toolbar-extras-wrapper">
      <div class="toolbar-extras">
        <button
          type="button"
          class="toolbar-btn help-btn"
          @click="emit('open-help')"
        >
          {{ t('help') }}
        </button>
      </div>
    </div>

    <Teleport v-if="moreOpen" to=".zupu-app">
      <div class="more-menu-backdrop" @click="moreOpen = false" />
      <div class="more-menu open mobile-floating">
        <button
          type="button"
          class="more-menu-item"
          @click="emit('open-help'); moreOpen = false"
        >
          <span class="more-menu-icon">❓</span> {{ t('help') }}
        </button>
      </div>
    </Teleport>
  </div>
</template>
