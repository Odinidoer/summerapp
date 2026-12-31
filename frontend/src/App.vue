<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { isLoggedIn } from './store/auth'
import { useMediaQuery } from './composables/useMediaQuery'

const route = useRoute()
// 与 style.css 中的桌面端断点保持一致
const isDesktop = useMediaQuery('(min-width: 900px)')

const showTabbar = computed(() => Boolean(route.meta.showTab) && !isDesktop.value)
const showTopnav = computed(() => !['detail', 'create', 'edit'].includes(route.name))
</script>

<template>
  <div class="shell" :class="{ 'with-tabbar': showTabbar, 'is-desktop': isDesktop, 'shell-wide': route.meta.wide }">
    <header v-if="isDesktop && showTopnav" class="topnav">
      <router-link to="/" class="brand">
        <span class="brand-dot"></span>
        夏日小站
      </router-link>
      <nav v-if="isLoggedIn" class="topnav-links">
        <router-link to="/" class="nav-link" :class="{ active: route.name === 'home' }">
          首页
        </router-link>
        <router-link to="/zupu" class="nav-link" :class="{ active: route.name === 'zupu' }">
          族谱
        </router-link>
        <router-link to="/admin" class="nav-link" :class="{ active: route.name === 'admin' }">
          管理后台
        </router-link>
        <router-link to="/admin/new" class="btn btn-primary btn-sm">＋ 写文章</router-link>
      </nav>
    </header>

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
        to="/zupu"
        class="tab"
        :class="{ active: route.name === 'zupu' }"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="5" r="2.2" />
          <circle cx="6" cy="18" r="2.2" />
          <circle cx="18" cy="18" r="2.2" />
          <path d="M12 7.2V12" />
          <path d="M12 12H6V15.8" />
          <path d="M12 12H18V15.8" />
        </svg>
        <span>族谱</span>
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
