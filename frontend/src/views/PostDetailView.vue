<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { marked } from 'marked'
import { api } from '../api/client'
import { isLoggedIn } from '../store/auth'
import { formatDateTime } from '../utils/format'

const route = useRoute()
const router = useRouter()

const post = ref(null)
const loading = ref(true)
const error = ref('')

const html = computed(() => (post.value ? marked.parse(post.value.content || '') : ''))
const wasUpdated = computed(() => {
  if (!post.value) return false
  const created = new Date(post.value.created_at).getTime()
  const updated = new Date(post.value.updated_at).getTime()
  return updated - created > 60000
})

function goBack() {
  if (window.history.length > 1) router.back()
  else router.push('/')
}

onMounted(async () => {
  try {
    post.value = await api.get(`/api/posts/${route.params.id}`)
  } catch (e) {
    error.value = e.message || '文章加载失败'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="detail">
    <div class="topbar">
      <button class="icon-btn" aria-label="返回" @click="goBack">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m15 18-6-6 6-6" />
        </svg>
      </button>
      <span class="topbar-title">文章详情</span>
      <router-link
        v-if="post && isLoggedIn"
        :to="`/admin/edit/${post.id}`"
        class="btn btn-ghost btn-sm"
      >
        编辑
      </router-link>
      <span v-else class="topbar-spacer"></span>
    </div>

    <div v-if="loading" class="detail-inner">
      <div class="skeleton" style="height: 26px; width: 80%; margin-bottom: 12px"></div>
      <div class="skeleton" style="height: 14px; width: 45%; margin-bottom: 24px"></div>
      <div class="skeleton" style="height: 14px; width: 100%; margin-bottom: 8px"></div>
      <div class="skeleton" style="height: 14px; width: 92%; margin-bottom: 8px"></div>
      <div class="skeleton" style="height: 14px; width: 70%"></div>
    </div>

    <div v-else-if="error" class="state-box">
      <div class="state-emoji">🍃</div>
      <p>{{ error }}</p>
      <router-link to="/" class="btn btn-primary">回到首页</router-link>
    </div>

    <article v-else class="detail-inner">
      <h1>{{ post.title }}</h1>
      <div class="meta">
        <span>{{ formatDateTime(post.created_at) }}</span>
        <span v-if="wasUpdated">· 更新于 {{ formatDateTime(post.updated_at) }}</span>
      </div>
      <div v-if="post.tags.length" class="detail-tags">
        <span v-for="t in post.tags" :key="t" class="chip static"># {{ t }}</span>
      </div>
      <img v-if="post.cover_image" class="detail-cover" :src="post.cover_image" :alt="post.title" />
      <div class="markdown-body" v-html="html"></div>
    </article>
  </div>
</template>

<style scoped>
.detail-inner {
  padding: 20px 20px 48px;
}

.detail-inner h1 {
  margin: 0 0 10px;
  font-size: 23px;
  line-height: 1.4;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12.5px;
  color: var(--muted);
}

.detail-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.detail-cover {
  width: 100%;
  border-radius: var(--radius-lg);
  margin: 18px 0 6px;
  box-shadow: var(--shadow);
}

.markdown-body {
  margin-top: 18px;
}

@media (min-width: 900px) {
  .detail-inner {
    max-width: 800px;
    margin: 0 auto;
    padding: 28px 24px 88px;
  }

  .detail-inner h1 {
    font-size: 30px;
  }

  .detail-cover {
    max-height: 420px;
    object-fit: cover;
  }
}
</style>
