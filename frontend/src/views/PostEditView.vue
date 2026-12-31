<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import { logout } from '../store/auth'

const route = useRoute()
const router = useRouter()

const postId = computed(() => (route.params.id ? Number(route.params.id) : null))
const isEdit = computed(() => postId.value !== null)

const form = reactive({
  title: '',
  tagsText: '',
  cover_image: '',
  content: '',
  published: true,
})

const loading = ref(false)
const saving = ref(false)
const uploading = ref(false)
const error = ref('')
const coverInput = ref(null)
const contentImageInput = ref(null)

function isAuthError(e) {
  if (e.status === 401) {
    logout()
    router.replace({ name: 'login', query: { redirect: route.fullPath } })
    return true
  }
  return false
}

function goBack() {
  if (window.history.length > 1) router.back()
  else router.replace('/admin')
}

onMounted(async () => {
  if (!isEdit.value) return
  loading.value = true
  try {
    const post = await api.get(`/api/admin/posts/${postId.value}`)
    form.title = post.title
    form.tagsText = post.tags.join('，')
    form.cover_image = post.cover_image || ''
    form.content = post.content
    form.published = post.published
  } catch (e) {
    if (isAuthError(e)) return
    error.value = e.message || '加载失败'
  } finally {
    loading.value = false
  }
})

async function onCoverPicked(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  uploading.value = true
  error.value = ''
  try {
    const { url } = await api.upload(file)
    form.cover_image = url
  } catch (e) {
    if (isAuthError(e)) return
    error.value = e.message || '图片上传失败'
  } finally {
    uploading.value = false
  }
}

async function onContentImagePicked(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  uploading.value = true
  error.value = ''
  try {
    const { url } = await api.upload(file)
    form.content = `${form.content.trimEnd()}\n\n![图片](${url})\n`
  } catch (e) {
    if (isAuthError(e)) return
    error.value = e.message || '图片上传失败'
  } finally {
    uploading.value = false
  }
}

async function save() {
  if (!form.title.trim()) {
    error.value = '请填写标题'
    return
  }
  saving.value = true
  error.value = ''
  const payload = {
    title: form.title.trim(),
    content: form.content,
    cover_image: form.cover_image || null,
    tags: form.tagsText
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean),
    published: form.published,
  }
  try {
    if (isEdit.value) {
      await api.put(`/api/admin/posts/${postId.value}`, payload)
    } else {
      await api.post('/api/admin/posts', payload)
    }
    router.replace('/admin')
  } catch (e) {
    if (isAuthError(e)) return
    error.value = e.message || '保存失败'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="editor">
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
      <span class="topbar-title">{{ isEdit ? '编辑动态' : '新建动态' }}</span>
      <button class="btn btn-primary btn-sm" :disabled="saving || loading" @click="save">
        {{ saving ? '保存中…' : '保存' }}
      </button>
    </div>

    <div v-if="loading" class="form-body">
      <div class="skeleton" style="height: 44px; margin-bottom: 16px"></div>
      <div class="skeleton" style="height: 44px; margin-bottom: 16px"></div>
      <div class="skeleton" style="height: 120px; margin-bottom: 16px"></div>
      <div class="skeleton" style="height: 220px"></div>
    </div>

    <form v-else class="form-body" @submit.prevent="save">
      <div class="field">
        <label for="title">标题</label>
        <input
          id="title"
          v-model="form.title"
          class="input"
          type="text"
          maxlength="200"
          placeholder="给这篇动态起个标题"
        />
      </div>

      <div class="field">
        <label for="tags">标签</label>
        <input
          id="tags"
          v-model="form.tagsText"
          class="input"
          type="text"
          placeholder="用逗号分隔，如：生活，随笔"
        />
      </div>

      <div class="field">
        <label>封面图（可选）</label>
        <div v-if="form.cover_image" class="cover-preview">
          <img :src="form.cover_image" alt="封面预览" />
          <button type="button" class="remove-cover" @click="form.cover_image = ''">
            移除封面
          </button>
        </div>
        <button
          v-else
          type="button"
          class="upload-box"
          :disabled="uploading"
          @click="coverInput?.click()"
        >
          {{ uploading ? '上传中…' : '＋ 上传封面图' }}
        </button>
        <input
          ref="coverInput"
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp"
          hidden
          @change="onCoverPicked"
        />
      </div>

      <div class="field">
        <div class="label-row">
          <label for="content">正文（支持 Markdown）</label>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="uploading"
            @click="contentImageInput?.click()"
          >
            {{ uploading ? '上传中…' : '插入图片' }}
          </button>
        </div>
        <textarea
          id="content"
          v-model="form.content"
          class="textarea"
          rows="13"
          placeholder="写点什么吧…&#10;&#10;支持 Markdown：## 标题、**加粗**、- 列表、> 引用"
        ></textarea>
        <input
          ref="contentImageInput"
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp"
          hidden
          @change="onContentImagePicked"
        />
      </div>

      <label class="switch-row">
        <div>
          <strong>立即发布</strong>
          <p>关闭后保存为草稿，仅自己可见</p>
        </div>
        <input v-model="form.published" type="checkbox" class="switch" />
      </label>

      <p v-if="error" class="error">{{ error }}</p>
    </form>
  </div>
</template>

<style scoped>
.form-body {
  padding: 18px 18px 40px;
}

.label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.label-row > label {
  font-size: 13px;
  font-weight: 600;
  color: #4b5058;
}

.upload-box {
  width: 100%;
  padding: 26px 0;
  border: 1.5px dashed #d9d2c8;
  border-radius: var(--radius-md);
  background: #fbf9f6;
  color: var(--muted);
  font-size: 14px;
  cursor: pointer;
}

.upload-box:active {
  background: #f5f1ec;
}

.cover-preview {
  position: relative;
  border-radius: var(--radius-md);
  overflow: hidden;
  background: #efeae3;
}

.cover-preview img {
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}

.remove-cover {
  position: absolute;
  right: 10px;
  bottom: 10px;
  border: none;
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  background: rgba(20, 20, 20, 0.65);
  color: #fff;
  cursor: pointer;
}

.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 12px 14px;
  cursor: pointer;
}

.switch-row strong {
  font-size: 14px;
}

.switch-row p {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--muted);
}

.switch {
  appearance: none;
  -webkit-appearance: none;
  width: 46px;
  height: 27px;
  border-radius: 999px;
  background: #dcd6cd;
  position: relative;
  flex: none;
  cursor: pointer;
  transition: background 0.2s;
  margin: 0;
}

.switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 21px;
  height: 21px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
  transition: transform 0.2s;
}

.switch:checked {
  background: var(--primary);
}

.switch:checked::after {
  transform: translateX(19px);
}

.error {
  margin: 14px 0 0;
  font-size: 13px;
  color: var(--danger);
  text-align: center;
}

@media (min-width: 900px) {
  .form-body {
    max-width: 860px;
    margin: 0 auto;
    padding: 20px 20px 72px;
  }

  .textarea {
    min-height: 320px;
  }

  .upload-box {
    padding: 40px 0;
  }

  .cover-preview img {
    aspect-ratio: 16 / 6;
  }
}
</style>
