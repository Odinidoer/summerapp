import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 容器内默认代理到 backend 服务，本地直接 npm run dev 时回退到 127.0.0.1:8000
const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000'
// 端口映射到宿主机后，HMR websocket 需要知道宿主机暴露的端口
const hmrClientPort = process.env.VITE_HMR_CLIENT_PORT
  ? Number(process.env.VITE_HMR_CLIENT_PORT)
  : undefined
const usePolling = process.env.VITE_USE_POLLING === '1'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    hmr: hmrClientPort ? { clientPort: hmrClientPort } : undefined,
    watch: {
      usePolling,
    },
    proxy: {
      // xfwd 会把访客真实地址写入 X-Forwarded-For，供后端登录确认卡片展示真实 IP
      '/api': { target: proxyTarget, xfwd: true },
      '/uploads': { target: proxyTarget, xfwd: true },
    },
  },
})
