<script setup>
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { login } from '../store/auth'

const route = useRoute()
const router = useRouter()

const username = ref('')
const password = ref('')
const submitting = ref(false)
const error = ref('')

async function onSubmit() {
  if (!username.value.trim() || !password.value) {
    error.value = '请输入用户名和密码'
    return
  }
  submitting.value = true
  error.value = ''
  try {
    await login(username.value.trim(), password.value)
    const redirect =
      typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
        ? route.query.redirect
        : '/admin'
    router.replace(redirect)
  } catch (e) {
    error.value = e.message || '登录失败，请稍后重试'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="login">
    <div class="login-card">
      <div class="lock">✍️</div>
      <h1>管理员登录</h1>
      <p class="tip">登录后可发布、编辑和管理你的动态</p>

      <form @submit.prevent="onSubmit">
        <div class="field">
          <label for="username">用户名</label>
          <input
            id="username"
            v-model="username"
            class="input"
            type="text"
            autocomplete="username"
            placeholder="请输入用户名"
          />
        </div>
        <div class="field">
          <label for="password">密码</label>
          <input
            id="password"
            v-model="password"
            class="input"
            type="password"
            autocomplete="current-password"
            placeholder="请输入密码"
          />
        </div>

        <p v-if="error" class="error">{{ error }}</p>

        <button class="btn btn-primary btn-block login-btn" type="submit" :disabled="submitting">
          {{ submitting ? '登录中…' : '登录' }}
        </button>
      </form>

      <router-link to="/" class="back-link">← 返回首页看看</router-link>
    </div>
  </div>
</template>

<style scoped>
.login {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: calc(100vh - 80px);
  padding: 24px 20px;
}

.login-card {
  width: 100%;
  background: var(--card);
  border-radius: 22px;
  padding: 32px 24px 26px;
  box-shadow: var(--shadow);
  text-align: center;
}

.lock {
  width: 58px;
  height: 58px;
  margin: 0 auto 14px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 26px;
  background: var(--primary-soft);
}

.login-card h1 {
  margin: 0;
  font-size: 21px;
}

.tip {
  margin: 6px 0 24px;
  font-size: 13px;
  color: var(--muted);
}

form {
  text-align: left;
}

.error {
  margin: -4px 0 14px;
  font-size: 13px;
  color: var(--danger);
}

.login-btn {
  margin-top: 4px;
  padding: 12px 18px;
  font-size: 15px;
}

.back-link {
  display: inline-block;
  margin-top: 20px;
  font-size: 13px;
  color: var(--muted);
}
</style>
