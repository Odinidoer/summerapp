<script setup>
import { computed, ref } from 'vue'
import { t } from '../../zupu/i18n'
import {
  zupu,
  canEditZupu,
  setShowTreeManager,
  addPerson,
  setTreeName,
  loadTree,
  deleteTree,
} from '../../store/zupu'

const newTreeName = ref('')
const newPersonName = ref('')
const newPersonGender = ref('male')
const searchText = ref('')

const availableTrees = computed(() => zupu.availableTrees)
const currentTree = computed(() => zupu.currentTree)
const hasPersons = computed(() => Object.keys(zupu.persons).length > 0)
const searchResults = computed(() => {
  const q = searchText.value.trim().toLowerCase()
  if (!q) return []
  return Object.values(zupu.persons)
    .filter((p) => p.name.toLowerCase().includes(q))
    .slice(0, 20)
    .map((p) => ({ id: p.id, name: p.name }))
})

function handleSearchSelect(nameOrId) {
  loadTree(nameOrId)
  searchText.value = ''
  setShowTreeManager(false)
}

function handleSearchKeyDown(e) {
  if (e.key === 'Enter' && searchText.value.trim()) {
    handleSearchSelect(searchText.value.trim())
  }
}

function handleDeleteTree(tree) {
  if (!canEditZupu.value) return
  if (!window.confirm(t('confirmDeleteTree', { name: tree.name }))) return
  deleteTree(tree.id)
}

function handleCreateTree() {
  if (!canEditZupu.value) return
  const personName = newPersonName.value.trim()
  if (!personName) return
  addPerson(personName, newPersonGender.value)
  const treeName = newTreeName.value.trim()
  if (treeName) {
    setTreeName(personName, treeName)
  }
  newTreeName.value = ''
  newPersonName.value = ''
  setShowTreeManager(false)
}

function handleSelectTree(treeId) {
  loadTree(treeId)
  setShowTreeManager(false)
}

function handleClose() {
  setShowTreeManager(false)
}

function onCreatePersonKeydown(e) {
  if (e.key === 'Enter') handleCreateTree()
}

function onTreeKeydown(e, treeId) {
  if (e.key === 'Enter' || e.key === ' ') handleSelectTree(treeId)
}
</script>

<template>
  <div
    v-if="zupu.showTreeManager"
    class="tree-mgr-overlay"
    role="dialog"
    aria-modal="true"
    :aria-label="t('treeManagerTitle')"
  >
    <button
      type="button"
      class="tree-mgr-backdrop"
      :aria-label="t('close')"
      @click="handleClose"
    ></button>
    <div class="tree-mgr-modal">
      <div class="tree-mgr-header">
        <h2>{{ t('treeManagerTitle') }}</h2>
        <button type="button" class="tree-mgr-close" @click="handleClose">✕</button>
      </div>

      <div v-if="hasPersons" class="tree-mgr-search-bar">
        <input
          id="tree-mgr-search-input"
          v-model="searchText"
          type="text"
          class="tree-mgr-search-input"
          :placeholder="t('searchPlaceholder')"
          @keydown="handleSearchKeyDown"
        />
        <div v-if="searchResults.length > 0" class="tree-mgr-search-results">
          <button
            v-for="r in searchResults"
            :key="r.id"
            type="button"
            class="tree-mgr-search-option"
            @click="handleSearchSelect(r.name)"
          >
            {{ r.name }}
          </button>
        </div>
        <button
          v-if="currentTree"
          type="button"
          class="tree-mgr-show-all-btn"
          @click="handleSearchSelect(null)"
        >
          {{ t('showAllTrees', { name: currentTree }) }}
        </button>
      </div>

      <div class="tree-mgr-body">
        <div v-if="availableTrees.length > 0" class="tree-mgr-section">
          <h3>{{ t('existingTrees') }}</h3>
          <div class="existing-trees">
            <div
              v-for="tree in availableTrees"
              :key="tree.id"
              class="existing-tree-item"
              role="button"
              tabindex="0"
              @click="handleSelectTree(tree.id)"
              @keydown="onTreeKeydown($event, tree.id)"
            >
              <div class="existing-tree-info">
                <span class="existing-tree-name">{{ tree.name }}</span>
              </div>
              <div class="existing-tree-actions">
                <span class="existing-tree-count">
                  {{ t('personCount', { count: tree.count }) }}
                </span>
                <button
                  v-if="canEditZupu"
                  type="button"
                  class="tree-delete-btn"
                  :title="t('deleteTreeTitle')"
                  @click.stop="handleDeleteTree(tree)"
                >
                  ✕
                </button>
              </div>
            </div>
          </div>
        </div>

        <div v-if="canEditZupu" class="tree-mgr-section">
          <h3>{{ t('createTree') }}</h3>
          <p class="tree-mgr-hint">{{ t('newTreeHint') }}</p>
          <div class="new-tree-form">
            <div class="form-row">
              <label for="tree-name-input">{{ t('treeName') }}</label>
              <input
                id="tree-name-input"
                v-model="newTreeName"
                type="text"
                :placeholder="t('treeNamePlaceholder')"
              />
            </div>
            <div class="form-row">
              <label for="person-name-input">{{ t('corePerson') }}</label>
              <div class="form-row-inline">
                <input
                  id="person-name-input"
                  v-model="newPersonName"
                  type="text"
                  :placeholder="t('namePlaceholder')"
                  @keydown="onCreatePersonKeydown"
                />
                <select v-model="newPersonGender">
                  <option value="male">{{ t('male') }}</option>
                  <option value="female">{{ t('female') }}</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              class="new-tree-btn"
              :disabled="!newPersonName.trim()"
              @click="handleCreateTree"
            >
              {{ t('createTreeBtn') }}
            </button>
          </div>
        </div>

        <div v-if="!canEditZupu && !hasPersons" class="tree-mgr-section">
          <p class="tree-mgr-hint">暂无族谱数据，请登录管理员账号后创建族谱。</p>
        </div>
      </div>
    </div>
  </div>
</template>
