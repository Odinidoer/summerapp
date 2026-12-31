const TOKEN_KEY = 'summer_token'
const USER_KEY = 'summer_user'
const COOKIE_NAME = 'summer_token'
const SESSION_MAX_AGE = 60 * 60 * 24 * 7

// 同步登录态到 Cookie，供 <img src="/uploads/..."> 等无法带 Authorization 头的资源请求使用
function syncCookie(token) {
  if (typeof document === 'undefined') return
  if (token) {
    document.cookie = `${COOKIE_NAME}=${token}; path=/; max-age=${SESSION_MAX_AGE}; SameSite=Lax`
  } else {
    document.cookie = `${COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`
  }
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || ''
}

export function getUsername() {
  return localStorage.getItem(USER_KEY) || ''
}

export function setSession(token, username) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem(USER_KEY, username || '')
  } else {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  }
  syncCookie(token || '')
}

function readCookie(name) {
  if (typeof document === 'undefined') return ''
  const prefix = `${name}=`
  for (const part of document.cookie.split(';')) {
    const item = part.trim()
    if (item.startsWith(prefix)) return item.slice(prefix.length)
  }
  return ''
}

// 解析 JWT 载荷（不校验签名，仅用于前端读取用户名/过期时间）
function decodeTokenPayload(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const json = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    )
    return JSON.parse(json)
  } catch {
    return null
  }
}

function isTokenUsable(token) {
  if (!token) return false
  const payload = decodeTokenPayload(token)
  if (!payload) return false
  if (payload.exp && payload.exp * 1000 <= Date.now()) return false
  return true
}

// 启动时恢复登录态：localStorage 优先，丢失时回退到 Cookie（保留 1 周免登录）
function restoreSession() {
  const stored = getToken()
  if (isTokenUsable(stored)) {
    syncCookie(stored)
    return
  }
  const fromCookie = readCookie(COOKIE_NAME)
  if (isTokenUsable(fromCookie)) {
    const payload = decodeTokenPayload(fromCookie) || {}
    setSession(fromCookie, payload.sub || '')
  } else if (stored || fromCookie) {
    setSession(null)
  }
}

restoreSession()

async function request(url, options = {}) {
  const headers = new Headers(options.headers || {})
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let body = options.body
  if (body !== undefined && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(body)
  }

  let res
  try {
    res = await fetch(url, { ...options, headers, body })
  } catch {
    const err = new Error('网络异常，请检查连接后重试')
    err.status = 0
    throw err
  }

  let data = null
  const text = await res.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (!res.ok) {
    let message = `请求失败（${res.status}）`
    if (data && typeof data === 'object' && data.detail) {
      message = Array.isArray(data.detail) ? data.detail[0]?.msg || message : data.detail
    } else if (typeof data === 'string' && data) {
      message = data
    }
    const err = new Error(message)
    err.status = res.status
    if (res.status === 401) {
      setSession(null)
      // 登录态失效时统一跳转登录页（登录页本身的 401 不跳转）
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        const redirect = encodeURIComponent(
          window.location.pathname + window.location.search,
        )
        window.location.href = `/login?redirect=${redirect}`
      }
    }
    throw err
  }
  return data
}

export const api = {
  get: (url) => request(url),
  post: (url, body) => request(url, { method: 'POST', body }),
  put: (url, body) => request(url, { method: 'PUT', body }),
  patch: (url, body) => request(url, { method: 'PATCH', body }),
  del: (url) => request(url, { method: 'DELETE' }),
  postForm: (url, form) => request(url, { method: 'POST', body: form }),
  upload: (file) => {
    const form = new FormData()
    form.append('file', file)
    return request('/api/admin/upload', { method: 'POST', body: form })
  },
}
