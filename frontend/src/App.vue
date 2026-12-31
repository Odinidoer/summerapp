<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { isLoggedIn } from './store/auth'

const route = useRoute()
const showTabbar = computed(() => Boolean(route.meta.showTab))
</script>

<template>
  <div class="shell" :class="{ 'with-tabbar': showTabbar }">
    <router-view v-slot="{ Component }">
      <transition name="page" mode="out-in">
        <component :is="Component" />
      </transition>
    </router-view>

    <nav v-if="showTabbar" class="tabbar">
      <router-link to="/" class="tab" :class="{ active: route.name === 'home' }">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M3 10.5 12 4l9 6.5" />
          <path d="M5 9.5V20h14V9.5" />
          <path d="M10 20v-5h4v5" />
        </svg>
        <span>首页</span>
      </router-link>
      <router-link
        :to="isLoggedIn ? '/admin' : '/login'"
        class="tab"
        :class="{ active: ['admin', 'login'].includes(route.name) }"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
        <span>{{ isLoggedIn ? '管理' : '登录' }}</span>
      </router-link>
    </nav>
  </div>
</template>
