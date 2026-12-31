import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 容器内默认代理到 backend 服务，本地直接 npm run dev 时回退到 127.0.0.1:8000
const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000'
// 端口映射到宿主机后，HMR websocket 需要知道宿主机暴露的端口
const hmrClientPort = process.env.VITE_HMR_CLIENT_PORT
  ? Number(process.env.VITE_HMR_CLIENT_PORT)
  : undefined
const usePolling = process.env.VITE_USE_POLLING === '1'

// 访问日志：请求打到容器 stdout，用 docker compose logs -f frontend 查看
// 过滤 vite 内部模块请求（/@xxx、/src/... 等），避免一次页面加载刷出几十行
const IGNORED_PATH = /^\/(@|src\/|node_modules\/|\.vite\/)/
// 按 IP 稳定分配颜色（青色/黄色/紫红/绿色/蓝色/红色），同一访客永远同色
const IP_COLORS = [36, 33, 35, 32, 34, 31]
const ipColor = (ip) => {
  let sum = 0
  for (const ch of ip) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0
  return IP_COLORS[sum % IP_COLORS.length]
}
const accessLog = () => ({
  name: 'access-log',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (IGNORED_PATH.test(req.url || '') || (req.headers.upgrade || '').toLowerCase() === 'websocket') {
        return next()
      }
      const start = Date.now()
      // SPA fallback 会把 req.url 重写成 /index.html，先记住原始地址
      const url = req.url || ''
      const ip =
        (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
        (req.socket.remoteAddress || '-').replace(/^::ffff:/, '')
      const coloredIp = `\x1b[1;${ipColor(ip)}m${ip}\x1b[0m`
      res.on('finish', () => {
        // 容器默认 UTC，这里固定按北京时间输出，避免和宿主机日志对不上
        const time = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai', hour12: false })
        console.log(`[access] ${time} ${coloredIp} ${req.method} ${url} ${res.statusCode} ${Date.now() - start}ms`)
      })
      next()
    })
  },
})

export default defineConfig({
  plugins: [vue(), accessLog()],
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
