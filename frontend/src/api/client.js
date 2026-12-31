const TOKEN_KEY = 'summer_token'
const USER_KEY = 'summer_user'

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
}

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
    if (res.status === 401) setSession(null)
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
  upload: (file) => {
    const form = new FormData()
    form.append('file', file)
    return request('/api/admin/upload', { method: 'POST', body: form })
  },
}
