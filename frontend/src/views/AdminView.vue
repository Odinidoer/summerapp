<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api/client'
import { auth, logout } from '../store/auth'
import { formatDateTime } from '../utils/format'

const router = useRouter()

const posts = ref([])
const keyword = ref('')
const page = ref(1)
const pages = ref(1)
const total = ref(0)
const loading = ref(true)
const loadingMore = ref(false)
const error = ref('')
const busyId = ref(null)

function isAuthError(e) {
  if (e.status === 401) {
    logout()
    router.replace({ name: 'login', query: { redirect: '/admin' } })
    return true
  }
  return false
}

async function fetchPosts(reset = true) {
  if (reset) {
    page.value = 1
    loading.value = true
  } else {
    loadingMore.value = true
  }
  error.value = ''
  try {
    const params = new URLSearchParams({ page: String(page.value), size: '15' })
    const q = keyword.value.trim()
    if (q) params.set('q', q)
    const data = await api.get(`/api/admin/posts?${params.toString()}`)
    posts.value = reset ? data.items : [...posts.value, ...data.items]
    pages.value = data.pages
    total.value = data.total
  } catch (e) {
    if (isAuthError(e)) return
    error.value = e.message || '加载失败'
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

async function loadMore() {
  if (loadingMore.value || page.value >= pages.value) return
  page.value += 1
  await fetchPosts(false)
}

async function togglePublish(post) {
  busyId.value = post.id
  try {
    const updated = await api.patch(`/api/admin/posts/${post.id}/publish`, {
      published: !post.published,
    })
    post.published = updated.published
    post.updated_at = updated.updated_at
  } catch (e) {
    if (isAuthError(e)) return
    window.alert(e.message || '操作失败')
  } finally {
    busyId.value = null
  }
}

async function removePost(post) {
  if (!window.confirm(`确定删除《${post.title}》吗？删除后无法恢复。`)) return
  busyId.value = post.id
  try {
    await api.del(`/api/admin/posts/${post.id}`)
    posts.value = posts.value.filter((p) => p.id !== post.id)
    total.value = Math.max(0, total.value - 1)
  } catch (e) {
    if (isAuthError(e)) return
    window.alert(e.message || '删除失败')
  } finally {
    busyId.value = null
  }
}

function onLogout() {
  if (!window.confirm('确定退出登录吗？')) return
  logout()
  router.replace({ name: 'login' })
}

let debounceTimer = null
watch(keyword, () => {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => fetchPosts(true), 350)
})

onMounted(() => fetchPosts(true))
onBeforeUnmount(() => clearTimeout(debounceTimer))
</script>

<template>
  <div class="admin">
    <header class="admin-head">
      <div class="head-row">
        <div>
          <p class="eyebrow">DASHBOARD</p>
          <h1>内容管理</h1>
          <p class="sub">{{ auth.username || 'admin' }} · 共 {{ total }} 篇</p>
        </div>
        <button class="btn btn-ghost btn-sm" @click="onLogout">退出登录</button>
      </div>
    </header>

    <div class="toolbar">
      <div class="search-field">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.2-3.2" />
        </svg>
        <input v-model="keyword" type="search" placeholder="搜索文章..." />
      </div>
      <router-link to="/admin/new" class="btn btn-primary">＋ 新建</router-link>
    </div>

    <main class="list">
      <template v-if="loading">
        <div v-for="i in 3" :key="i" class="row-card">
          <div class="skeleton" style="height: 16px; width: 65%; margin-bottom: 10px"></div>
          <div class="skeleton" style="height: 12px; width: 40%"></div>
        </div>
      </template>

      <div v-else-if="error" class="state-box">
        <p>{{ error }}</p>
        <button class="btn btn-primary" @click="fetchPosts(true)">重新加载</button>
      </div>

      <div v-else-if="!posts.length" class="state-box">
        <div class="state-emoji">📝</div>
        <p>{{ keyword ? '没有找到匹配的文章' : '还没有文章，点击右上角「新建」开始写作吧' }}</p>
      </div>

      <template v-else>
        <div v-for="post in posts" :key="post.id" class="row-card">
          <div class="title-line">
            <span class="badge" :class="post.published ? 'badge-pub' : 'badge-draft'">
              {{ post.published ? '已发布' : '草稿' }}
            </span>
            <h3>{{ post.title }}</h3>
          </div>
          <p class="row-meta">
            {{ formatDateTime(post.created_at) }}
            <template v-if="post.tags.length">
              · {{ post.tags.map((t) => `#${t}`).join(' ') }}
            </template>
          </p>
          <div class="row-actions">
            <router-link :to="`/admin/edit/${post.id}`" class="btn btn-sm btn-ghost">编辑</router-link>
            <button
              class="btn btn-sm btn-ghost"
              :disabled="busyId === post.id"
              @click="togglePublish(post)"
            >
              {{ post.published ? '转为草稿' : '立即发布' }}
            </button>
            <button
              class="btn btn-sm btn-danger"
              :disabled="busyId === post.id"
              @click="removePost(post)"
            >
              删除
            </button>
          </div>
        </div>

        <button
          v-if="page < pages"
          class="btn btn-ghost btn-block"
          :disabled="loadingMore"
          @click="loadMore"
        >
          {{ loadingMore ? '加载中…' : '加载更多' }}
        </button>
      </template>
    </main>
  </div>
</template>

<style scoped>
.admin-head {
  padding: 24px 20px 14px;
  background: linear-gradient(150deg, #fff3ec 0%, var(--bg) 90%);
}

.head-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.eyebrow {
  margin: 0 0 4px;
  font-size: 10px;
  letter-spacing: 2.5px;
  color: var(--primary);
  font-weight: 700;
}

.admin-head h1 {
  margin: 0;
  font-size: 23px;
}

.sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--muted);
}

.toolbar {
  display: flex;
  gap: 10px;
  padding: 4px 16px 6px;
}

.search-field {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 8px 14px;
}

.search-field svg {
  width: 17px;
  height: 17px;
  color: var(--muted);
  flex: none;
}

.search-field input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 14px;
}

.list {
  display: grid;
  gap: 12px;
  padding: 12px 16px 24px;
}

.row-card {
  background: var(--card);
  border-radius: var(--radius-lg);
  padding: 14px 16px;
  box-shadow: var(--shadow);
}

.title-line {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.title-line h3 {
  margin: 0;
  font-size: 15.5px;
  line-height: 1.5;
  word-break: break-word;
}

.row-meta {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

@media (min-width: 900px) {
  .admin-head {
    padding: 36px max(32px, calc((100vw - 1000px) / 2)) 16px;
    background: transparent;
  }

  .admin-head h1 {
    font-size: 26px;
  }

  .toolbar {
    padding: 6px max(32px, calc((100vw - 1000px) / 2)) 8px;
  }

  .search-field {
    max-width: 420px;
  }

  .list {
    padding: 16px max(32px, calc((100vw - 1000px) / 2)) 64px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    align-items: start;
  }

  .list > .state-box,
  .list > .btn-block {
    grid-column: 1 / -1;
  }

  .row-card:hover {
    box-shadow: 0 10px 28px rgba(35, 39, 47, 0.08);
  }
}
</style>
