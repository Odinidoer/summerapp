<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api/client'
import { loginWithToken } from '../store/auth'

const route = useRoute()
const router = useRouter()

const redirectPath = computed(() => {
  const target = route.query.redirect
  return typeof target === 'string' && target.startsWith('/') ? target : '/'
})

const username = ref('')
const submitting = ref(false)
const formError = ref('')

// step: form / pending / approved / denied / expired / error
const step = ref('form')
const resultMessage = ref('')

const requestId = ref('')
const confirmCode = ref('')
const remaining = ref(0)
const pendingAccount = ref('')
let pollTimer = null
let tickTimer = null

function stopTimers() {
  clearInterval(pollTimer)
  clearInterval(tickTimer)
  pollTimer = null
  tickTimer = null
}

async function pollStatus() {
  if (!requestId.value) return
  try {
    const data = await api.get(`/api/auth/feishu/status/${requestId.value}`)
    if (data.status === 'approved' && data.access_token) {
      stopTimers()
      step.value = 'approved'
      loginWithToken(data.access_token, data.username)
      setTimeout(() => router.replace(redirectPath.value), 500)
    } else if (data.status === 'denied') {
      stopTimers()
      resultMessage.value = '管理员拒绝了本次登录请求'
      step.value = 'denied'
    } else if (data.status === 'expired') {
      stopTimers()
      resultMessage.value = '确认请求已过期，请重新发送'
      step.value = 'expired'
    }
  } catch (e) {
    if (e.status === 404) {
      stopTimers()
      resultMessage.value = '登录请求已失效，请重新验证'
      step.value = 'error'
    }
    // 其他临时错误（如网络抖动）继续轮询
  }
}

async function submit() {
  if (submitting.value) return
  if (!username.value.trim()) {
    formError.value = '请输入用户名'
    step.value = 'form'
    return
  }
  stopTimers()
  submitting.value = true
  formError.value = ''
  resultMessage.value = ''
  try {
    const data = await api.post('/api/auth/login', {
      username: username.value.trim(),
    })
    if (data.access_token) {
      // 未启用飞书确认：直接登录
      loginWithToken(data.access_token, data.username)
      router.replace(redirectPath.value)
      return
    }
    if (data.require_confirm) {
      requestId.value = data.request_id
      confirmCode.value = data.confirm_code || ''
      pendingAccount.value = data.username || username.value.trim()
      remaining.value = data.expires_in || 300
      step.value = 'pending'
      pollTimer = setInterval(pollStatus, 2000)
      tickTimer = setInterval(() => {
        remaining.value -= 1
        if (remaining.value <= 0) {
          stopTimers()
          resultMessage.value = '确认请求已过期，请重新发送'
          step.value = 'expired'
        }
      }, 1000)
    } else {
      throw new Error('登录接口返回异常')
    }
  } catch (e) {
    formError.value = e.message || '登录失败，请稍后重试'
    step.value = 'form'
  } finally {
    submitting.value = false
  }
}

function backToForm() {
  stopTimers()
  resultMessage.value = ''
  formError.value = ''
  step.value = 'form'
}

const countdownText = computed(() => {
  const s = Math.max(0, remaining.value)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
})

onBeforeUnmount(stopTimers)
</script>

<template>
  <div class="login">
    <div class="login-card">
      <div class="lock">🔐</div>

      <!-- 用户名表单 -->
      <form v-if="step === 'form'" @submit.prevent="submit">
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

        <p v-if="formError" class="result-msg error">{{ formError }}</p>

        <button class="btn btn-primary btn-block login-btn" type="submit" :disabled="submitting">
          {{ submitting ? '正在获取确认码…' : '登录' }}
        </button>
      </form>

      <!-- 等待飞书确认 -->
      <div v-else-if="step === 'pending'" class="state-panel">
        <div class="code-box">
          <span class="code-label">确认码</span>
          <span class="code-value">{{ confirmCode }}</span>
        </div>
        <p class="state-title">请管理员在飞书中核对后同意</p>
        <p class="state-desc">
          已为账号 <strong>{{ pendingAccount }}</strong> 发送确认请求，<br />
          核对确认码与登录 IP 一致后点击「同意登录」
        </p>
        <p class="countdown">剩余有效期 {{ countdownText }}</p>
        <div class="pending-actions">
          <button class="btn btn-ghost btn-sm" :disabled="submitting" @click="submit">
            重新发送
          </button>
          <button class="link-btn inline" @click="backToForm">取消</button>
        </div>
      </div>

      <!-- 已同意 -->
      <div v-else-if="step === 'approved'" class="state-panel">
        <div class="state-emoji">✅</div>
        <p class="state-title">已确认，正在进入…</p>
      </div>

      <!-- 拒绝 / 过期 / 异常 -->
      <div v-else class="state-panel">
        <div class="state-emoji">{{ step === 'denied' ? '⛔' : step === 'expired' ? '⏰' : '⚠️' }}</div>
        <p class="result-msg error">{{ resultMessage }}</p>
        <div class="pending-actions">
          <button class="btn btn-primary btn-sm" :disabled="submitting" @click="submit">
            重新发送确认
          </button>
          <button class="btn btn-ghost btn-sm" @click="backToForm">返回修改</button>
        </div>
      </div>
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
  margin: 0 auto 22px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 26px;
  background: var(--primary-soft);
}

form {
  text-align: left;
}

.result-msg {
  margin: 12px 0 14px;
  font-size: 13px;
}

.result-msg.error {
  color: var(--danger);
}

.login-btn {
  margin-top: 4px;
  padding: 12px 18px;
  font-size: 15px;
}

.state-panel {
  padding: 4px 0 2px;
}

.code-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  margin: 0 auto 16px;
  padding: 14px 12px;
  width: 100%;
  max-width: 280px;
  border-radius: 16px;
  background: linear-gradient(150deg, #fff3ec, #ffe8dd);
  border: 1.5px dashed #ffb89f;
}

.code-label {
  font-size: 12px;
  color: #b0725c;
  letter-spacing: 2px;
}

.code-value {
  font-size: 19px;
  font-weight: 800;
  letter-spacing: 2px;
  color: var(--primary-dark);
  font-family: 'SFMono-Regular', Consolas, 'Courier New', monospace;
  line-height: 1.5;
  word-break: break-all;
  text-align: center;
}

.state-emoji {
  font-size: 34px;
  margin-bottom: 4px;
}

.state-title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 600;
}

.state-desc {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--muted);
  line-height: 1.7;
}

.countdown {
  margin: 12px 0;
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.pending-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin-top: 6px;
}

.link-btn {
  border: none;
  background: none;
  color: var(--muted);
  font-size: 13px;
  cursor: pointer;
  padding: 6px 8px;
  text-decoration: underline;
}

.link-btn.inline {
  margin: 0;
}

@media (min-width: 900px) {
  .login {
    min-height: calc(100vh - 64px);
  }

  .login-card {
    max-width: 420px;
    padding: 40px 32px 30px;
  }
}
</style>
