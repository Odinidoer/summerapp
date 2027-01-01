import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './style.css'

// 视口自适应：部分手机浏览器（如华为 HarmonyOS 的 ArkWeb）的 100dvh 与实际可见区域不一致，
// 底部会多出一条空白；这里用 JS 实测可见视口高度写入 CSS 变量 --app-h
// （优先 visualViewport，退化为 innerHeight）。
// --safe-b：底部安全区。浏览器标签页里底部已被浏览器工具栏隔开，再叠加
// env(safe-area-inset-bottom) 只会在底部导航条内多出空白；仅当以独立应用
// （添加到桌面，display-mode: standalone）运行时才需要真实安全区。
function setupViewportVars() {
  const root = document.documentElement
  const probe = document.createElement('div')
  probe.style.cssText =
    'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;' +
    'padding-bottom:env(safe-area-inset-bottom,0px);'
  document.body.appendChild(probe)

  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true

  const apply = () => {
    const vv = window.visualViewport
    const vvHeight = vv && vv.scale <= 1.01 ? vv.height : 0
    // 取两者较大值：任一内核把可见高度报小了都会导致底部多出空白
    const h = Math.round(Math.max(vvHeight || 0, window.innerHeight || 0))
    if (h > 0) root.style.setProperty('--app-h', `${h}px`)
    if (isStandalone()) {
      const raw = parseFloat(getComputedStyle(probe).paddingBottom) || 0
      root.style.setProperty('--safe-b', `${Math.min(raw, 34)}px`)
    } else {
      root.style.setProperty('--safe-b', '0px')
    }
  }

  apply()
  window.addEventListener('resize', apply, { passive: true })
  window.addEventListener('pageshow', apply)
  window.addEventListener('orientationchange', () => setTimeout(apply, 120))
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', apply, { passive: true })
  }
}

setupViewportVars()

createApp(App).use(router).mount('#app')
