<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api/client'
import { isLoggedIn } from '../store/auth'
import { excerpt, formatDate } from '../utils/format'

const router = useRouter()

const posts = ref([])
const tags = ref([])
const activeTag = ref('')
const keyword = ref('')
const page = ref(1)
const pages = ref(1)
const total = ref(0)
const loading = ref(true)
const loadingMore = ref(false)
const error = ref('')

async function fetchPosts(reset = true) {
  if (reset) {
    page.value = 1
    loading.value = true
  } else {
    loadingMore.value = true
  }
  error.value = ''
  try {
    const params = new URLSearchParams({ page: String(page.value), size: '8' })
    if (activeTag.value) params.set('tag', activeTag.value)
    const q = keyword.value.trim()
    if (q) params.set('q', q)
    const data = await api.get(`/api/posts?${params.toString()}`)
    posts.value = reset ? data.items : [...posts.value, ...data.items]
    pages.value = data.pages
    total.value = data.total
  } catch (e) {
    error.value = e.message || '加载失败，请稍后重试'
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

async function fetchTags() {
  try {
    tags.value = await api.get('/api/tags')
  } catch {
    tags.value = []
  }
}

async function loadMore() {
  if (loadingMore.value || page.value >= pages.value) return
  page.value += 1
  await fetchPosts(false)
}

function selectTag(name) {
  if (activeTag.value === name) return
  activeTag.value = name
}

function clearFilters() {
  keyword.value = ''
  activeTag.value = ''
}

let debounceTimer = null
watch(keyword, () => {
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => fetchPosts(true), 350)
})
watch(activeTag, () => fetchPosts(true))

onMounted(() => {
  fetchPosts(true)
  fetchTags()
})
onBeforeUnmount(() => clearTimeout(debounceTimer))
</script>

<template>
  <div class="home">
    <header class="hero">
      <div class="hero-top">
        <div>
          <p class="eyebrow">SUMMER NOTES</p>
          <h1>夏日小站</h1>
          <p class="subtitle">记录生活 · 分享美好</p>
        </div>
        <router-link v-if="isLoggedIn" to="/admin" class="hero-action" aria-label="管理后台">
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
        </router-link>
      </div>

      <div class="hero-search">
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
        <input
          v-model="keyword"
          type="search"
          placeholder="搜索文章标题或内容"
          enterkeyhint="search"
        />
      </div>
    </header>

    <div v-if="tags.length" class="tag-bar">
      <button class="chip" :class="{ active: !activeTag }" @click="selectTag('')">全部</button>
      <button
        v-for="t in tags"
        :key="t.name"
        class="chip"
        :class="{ active: activeTag === t.name }"
        @click="selectTag(t.name)"
      >
        # {{ t.name }}
      </button>
    </div>

    <main class="feed">
      <template v-if="loading">
        <div v-for="i in 3" :key="i" class="post-card">
          <div class="skeleton" style="height: 150px; border-radius: 0"></div>
          <div class="card-body">
            <div class="skeleton" style="height: 18px; width: 70%; margin-bottom: 10px"></div>
            <div class="skeleton" style="height: 12px; width: 100%; margin-bottom: 6px"></div>
            <div class="skeleton" style="height: 12px; width: 55%"></div>
          </div>
        </div>
      </template>

      <div v-else-if="error" class="state-box">
        <div class="state-emoji">🌦️</div>
        <p>{{ error }}</p>
        <button class="btn btn-primary" @click="fetchPosts(true)">重新加载</button>
      </div>

      <div v-else-if="!posts.length" class="state-box">
        <div class="state-emoji">🌤️</div>
        <p>{{ keyword || activeTag ? '没有找到相关的文章' : '还没有发布任何动态' }}</p>
        <button v-if="keyword || activeTag" class="btn btn-ghost" @click="clearFilters">
          清除筛选
        </button>
      </div>

      <template v-else>
        <article
          v-for="post in posts"
          :key="post.id"
          class="post-card"
          @click="router.push(`/posts/${post.id}`)"
        >
          <div v-if="post.cover_image" class="cover">
            <img :src="post.cover_image" :alt="post.title" loading="lazy" />
          </div>
          <div class="card-body">
            <h2>{{ post.title }}</h2>
            <p class="excerpt">{{ excerpt(post.content) || '暂无正文' }}</p>
            <div class="card-foot">
              <span>{{ formatDate(post.created_at) }}</span>
              <span class="mini-tags">
                <span v-for="t in post.tags.slice(0, 2)" :key="t" class="mini-tag">#{{ t }}</span>
              </span>
            </div>
          </div>
        </article>

        <div class="load-more">
          <button
            v-if="page < pages"
            class="btn btn-ghost btn-block"
            :disabled="loadingMore"
            @click="loadMore"
          >
            {{ loadingMore ? '加载中…' : `加载更多（共 ${total} 篇）` }}
          </button>
          <p v-else class="end-text">— 已经到底啦 —</p>
        </div>
      </template>
    </main>
  </div>
</template>

<style scoped>
.hero {
  padding: 26px 20px 20px;
  background: linear-gradient(150deg, #ff9a6c 0%, #ff6b4a 45%, #f2543d 100%);
  color: #fff;
  border-radius: 0 0 26px 26px;
}

.hero-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.eyebrow {
  margin: 0 0 4px;
  font-size: 10px;
  letter-spacing: 2.5px;
  opacity: 0.8;
}

.hero h1 {
  margin: 0;
  font-size: 25px;
  letter-spacing: 0.5px;
}

.subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  opacity: 0.9;
}

.hero-action {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.22);
  display: grid;
  place-items: center;
  color: #fff;
  flex: none;
}

.hero-action svg {
  width: 20px;
  height: 20px;
}

.hero-search {
  margin-top: 16px;
  display: flex;
  align-items: center;
  gap: 8px;
  background: rgba(255, 255, 255, 0.22);
  border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 999px;
  padding: 9px 14px;
  backdrop-filter: blur(6px);
}

.hero-search svg {
  width: 18px;
  height: 18px;
  flex: none;
  opacity: 0.9;
}

.hero-search input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: #fff;
  font-size: 14.5px;
}

.hero-search input::placeholder {
  color: rgba(255, 255, 255, 0.78);
}

.tag-bar {
  display: flex;
  gap: 8px;
  padding: 14px 16px 2px;
  overflow-x: auto;
  scrollbar-width: none;
}

.tag-bar::-webkit-scrollbar {
  display: none;
}

.feed {
  display: grid;
  gap: 16px;
  padding: 14px 16px 24px;
}

.post-card {
  background: var(--card);
  border-radius: var(--radius-lg);
  overflow: hidden;
  box-shadow: var(--shadow);
  cursor: pointer;
  transition: transform 0.15s;
}

.post-card:active {
  transform: scale(0.985);
}

.cover {
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: #efeae3;
}

.cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.card-body {
  padding: 14px 16px;
}

.card-body h2 {
  margin: 0 0 6px;
  font-size: 17px;
  line-height: 1.4;
}

.excerpt {
  margin: 0;
  font-size: 13.5px;
  color: var(--muted);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  font-size: 12px;
  color: var(--muted);
}

.mini-tags {
  display: inline-flex;
  gap: 8px;
}

.mini-tag {
  color: var(--primary);
}

.load-more {
  padding-top: 4px;
}

.end-text {
  margin: 0;
  text-align: center;
  font-size: 12px;
  color: var(--muted);
}

@media (min-width: 900px) {
  .hero {
    padding: 44px max(32px, calc((100vw - 1120px) / 2)) 30px;
    border-radius: 0 0 32px 32px;
  }

  .hero h1 {
    font-size: 34px;
  }

  .eyebrow {
    font-size: 11px;
    letter-spacing: 3px;
  }

  .subtitle {
    font-size: 15px;
  }

  .hero-action {
    width: 44px;
    height: 44px;
  }

  .hero-search {
    max-width: 540px;
    margin-top: 22px;
    padding: 11px 18px;
  }

  .hero-search input {
    font-size: 15px;
  }

  .tag-bar {
    padding: 20px max(32px, calc((100vw - 1120px) / 2)) 0;
    flex-wrap: wrap;
    overflow: visible;
  }

  .feed {
    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
    gap: 24px;
    padding: 20px max(32px, calc((100vw - 1120px) / 2)) 64px;
    align-items: start;
  }

  .post-card:hover {
    transform: translateY(-3px);
    box-shadow: 0 12px 32px rgba(35, 39, 47, 0.1);
  }

  .card-body {
    padding: 16px 18px;
  }

  .card-body h2 {
    font-size: 18px;
  }

  .excerpt {
    font-size: 14px;
  }

  .load-more {
    grid-column: 1 / -1;
    width: 100%;
    max-width: 340px;
    margin: 4px auto 0;
  }

  .state-box {
    grid-column: 1 / -1;
  }
}
</style>
