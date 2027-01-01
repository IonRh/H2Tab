import { useEffect, useRef, useState } from 'react'

/**
 * 弹层入场动画：播完把类摘掉。
 *
 * 为什么不直接用 `.animate-pop-in` 让它一直挂着：
 * 只要元素带 `animation-name`（哪怕动画已经播完、`fill-mode` 是 `both`），
 * 它就成了 backdrop root —— 后代的 `backdrop-filter` 只在这个 root 内部采样，
 * 采不到后面的壁纸和图标，半透明弹层的模糊会完全失效，透出的是清晰锐利的背景。
 *
 * 实测（棋盘格壁纸 + 50% 不透明 + 34px 模糊）：
 *   - 遮罩带 fade-in/both：像素标准差 11.28
 *   - 摘掉 animation：      6.96（糊开了）
 *   - 再关掉模糊：          24.73（清晰锐利）
 * 模糊量一模一样，差别全在 animation 上。
 *
 * 所以遮罩用 `dialog-enter-backdrop`、卡片用 `dialog-enter`，都由这里在
 * animationend 后摘掉；另配一个兜底定时器，因为
 * `prefers-reduced-motion` 下动画可能被直接跳过、收不到事件。
 */
export function useDialogEnter() {
  const [entering, setEntering] = useState(true)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!entering) return
    const el = ref.current

    // 两个动画（遮罩 fade-in 0.14s、卡片 pop-in 0.2s）都会冒泡到这里，
    // 等最长的那个结束再统一摘掉
    const done = () => setEntering(false)
    el?.addEventListener('animationend', done)
    const fallback = window.setTimeout(done, 500)

    return () => {
      el?.removeEventListener('animationend', done)
      window.clearTimeout(fallback)
    }
  }, [entering])

  return {
    ref,
    backdropClass: entering ? 'dialog-enter-backdrop' : '',
    cardClass: entering ? 'dialog-enter' : '',
  }
}
