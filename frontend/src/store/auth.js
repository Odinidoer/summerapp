import { computed, reactive } from 'vue'
import { api, getToken, getUsername, setSession } from '../api/client'

export const auth = reactive({
  token: getToken(),
  username: getUsername(),
})

export const isLoggedIn = computed(() => Boolean(auth.token))

export async function login(username, password) {
  const data = await api.post('/api/auth/login', { username, password })
  setSession(data.access_token, data.username)
  auth.token = data.access_token
  auth.username = data.username
  return data
}

export function loginWithToken(token, username) {
  setSession(token, username || '')
  auth.token = token
  auth.username = username || ''
}

export function logout() {
  setSession(null)
  auth.token = ''
  auth.username = ''
}
