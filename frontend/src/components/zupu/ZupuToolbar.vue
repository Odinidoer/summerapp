<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '../../zupu/i18n'
import {
  zupu,
  canEditZupu,
  addPerson,
  reset,
  autoArrange,
  toggleRelationMode,
  toggleSelectMode,
  loadTree,
  setShowTreeManager,
} from '../../store/zupu'
import { exportZupuData, importZupuFile } from '../../store/zupuDataIO'

const emit = defineEmits(['open-help'])

const showNewPerson = ref(false)
const newName = ref('')
const newGender = ref('male')
const moreOpen = ref(false)
const importInputRef = ref(null)

const personCount = computed(() => Object.keys(zupu.persons).length)

const relationHint = computed(() => {
  if (!zupu.relationMode) return ''
  if (zupu.relationPickedIds.length === 0) return t('relationHint1')
  if (zupu.relationPickedIds.length === 1) {
    const name = zupu.persons[zupu.relationPickedIds[0]]?.name ?? ''
    return t('relationHint2', { name })
  }
  if (zupu.relationPickedIds.length === 2) {
    const nameA = zupu.persons[zupu.relationPickedIds[0]]?.name ?? ''
    const nameB = zupu.persons[zupu.relationPickedIds[1]]?.name ?? ''
    if (zupu.relationPath === null) return t('relationNoPath', { nameA, nameB })
    return t('relationPathFound', {
      nameA,
      nameB,
      count: zupu.relationPath.length,
    })
  }
  return ''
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

async function handleExport() {
  try {
    await exportZupuData()
  } catch (e) {
    alert(e.message || '导出失败')
  }
}

function handleImport() {
  if (!canEditZupu.value) return
  if (!window.confirm('导入将覆盖当前所有数据，确定继续吗？')) return
  importInputRef.value?.click()
}

async function handleFileChange(e) {
  const file = e.target.files?.[0]
  if (!file) return
  try {
    const data = await importZupuFile(file)
    alert(`导入成功，共 ${Object.keys(data.persons).length} 人`)
  } catch (err) {
    alert(err?.message ? `导入失败：${err.message}` : '导入失败：文件格式不正确')
  } finally {
    if (importInputRef.value) importInputRef.value.value = ''
  }
}

function openTreeManager() {
  setShowTreeManager(true)
  moreOpen.value = false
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
        <span v-if="zupu.currentTree" class="current-tree-label">
          {{ zupu.currentTree }}
          <button type="button" class="show-all-btn" @click="loadTree(null)">
            {{ t('showAll') }}
          </button>
        </span>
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
        <template v-else-if="zupu.selectMode">
          <span class="select-mode-hint">
            {{
              zupu.selectedIds.length > 0
                ? t('selectModeHintCount', { count: zupu.selectedIds.length })
                : t('selectModeHintZero')
            }}
          </span>
          <button class="toolbar-btn active" @click="toggleSelectMode">
            {{ t('exitSelectMode') }}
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
          <button
            v-if="canEditZupu"
            class="toolbar-btn"
            @click="toggleSelectMode"
          >
            {{ t('selectRange') }}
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
        <button type="button" class="toolbar-btn" @click="openTreeManager">
          {{ t('treeManager') }}
        </button>
        <div class="data-manager">
          <button type="button" class="data-mgr-btn" @click="handleExport">
            {{ t('exportData') }}
          </button>
          <button
            v-if="canEditZupu"
            type="button"
            class="data-mgr-btn"
            @click="handleImport"
          >
            {{ t('importData') }}
          </button>
        </div>
        <button
          type="button"
          class="toolbar-btn help-btn"
          @click="emit('open-help')"
        >
          {{ t('help') }}
        </button>
      </div>
    </div>

    <input
      ref="importInputRef"
      type="file"
      accept=".json,.zip"
      style="display: none"
      @change="handleFileChange"
    />

    <Teleport v-if="moreOpen" to=".zupu-app">
      <div class="more-menu-backdrop" @click="moreOpen = false" />
      <div class="more-menu open mobile-floating">
        <button type="button" class="more-menu-item" @click="openTreeManager">
          <span class="more-menu-icon">📋</span> {{ t('treeManager') }}
        </button>
        <button
          type="button"
          class="more-menu-item"
          @click="handleExport(); moreOpen = false"
        >
          <span class="more-menu-icon">📤</span> {{ t('exportData') }}
        </button>
        <button
          v-if="canEditZupu"
          type="button"
          class="more-menu-item"
          @click="handleImport(); moreOpen = false"
        >
          <span class="more-menu-icon">📥</span> {{ t('importData') }}
        </button>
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
