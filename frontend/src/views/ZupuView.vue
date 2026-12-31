<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import '../assets/zupu.css'
import '../assets/zupu-extra.css'
import PrivacyBanner from '../components/zupu/PrivacyBanner.vue'
import ZupuToolbar from '../components/zupu/ZupuToolbar.vue'
import FamilyTreeCanvas from '../components/zupu/FamilyTreeCanvas.vue'
import PersonSidebar from '../components/zupu/PersonSidebar.vue'
import HelpGuide from '../components/zupu/HelpGuide.vue'
import TreeManager from '../components/zupu/TreeManager.vue'
import { zupu, loadGenealogy, flushPendingSave } from '../store/zupu'

const helpOpen = ref(false)
let previousTitle = ''

onMounted(() => {
  previousTitle = document.title
  document.title = '族谱 · 夏日小站'
  loadGenealogy()
})

onBeforeUnmount(() => {
  document.title = previousTitle || '夏日小站'
  document.body.style.overflow = ''
  flushPendingSave()
})
</script>

<template>
  <div class="zupu-app">
    <div class="app">
      <PrivacyBanner />
      <ZupuToolbar @open-help="helpOpen = true" />
      <div class="app-body">
        <FamilyTreeCanvas />
        <PersonSidebar />
      </div>
      <HelpGuide :open="helpOpen" @close="helpOpen = false" />
      <TreeManager />
    </div>

    <div v-if="zupu.loading && !zupu.hydrated" class="zupu-loading">
      <span>族谱加载中…</span>
    </div>
    <div v-else-if="zupu.loadError && !zupu.hydrated" class="zupu-loading">
      <span>{{ zupu.loadError }}</span>
      <button class="zupu-retry-btn" @click="loadGenealogy">重新加载</button>
    </div>
  </div>
</template>
