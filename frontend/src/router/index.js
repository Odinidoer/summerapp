import { createRouter, createWebHistory } from 'vue-router'
import { getToken } from '../api/client'
import HomeView from '../views/HomeView.vue'
import PostDetailView from '../views/PostDetailView.vue'
import LoginView from '../views/LoginView.vue'
import AdminView from '../views/AdminView.vue'
import PostEditView from '../views/PostEditView.vue'
import ZupuView from '../views/ZupuView.vue'

const routes = [
  { path: '/', name: 'home', component: HomeView, meta: { requiresAuth: true, showTab: true } },
  {
    path: '/posts/:id(\\d+)',
    name: 'detail',
    component: PostDetailView,
    meta: { requiresAuth: true },
  },
  { path: '/login', name: 'login', component: LoginView, meta: {} },
  {
    path: '/zupu',
    name: 'zupu',
    component: ZupuView,
    meta: { requiresAuth: true, wide: true },
  },
  {
    path: '/admin',
    name: 'admin',
    component: AdminView,
    meta: { requiresAuth: true, showTab: true },
  },
  {
    path: '/admin/new',
    name: 'create',
    component: PostEditView,
    meta: { requiresAuth: true },
  },
  {
    path: '/admin/edit/:id(\\d+)',
    name: 'edit',
    component: PostEditView,
    meta: { requiresAuth: true },
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    return savedPosition || { top: 0 }
  },
})

router.beforeEach((to) => {
  const loggedIn = Boolean(getToken())
  if (to.meta.requiresAuth && !loggedIn) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.name === 'login' && loggedIn) {
    const redirect =
      typeof to.query.redirect === 'string' && to.query.redirect.startsWith('/')
        ? to.query.redirect
        : '/'
    return { path: redirect }
  }
  return true
})

export default router
