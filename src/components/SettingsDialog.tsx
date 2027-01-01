import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { SettingsContent, type SettingsTab } from '../options/App'

interface Props {
  initialTab: SettingsTab
  onClose: () => void
  /** 导入 JSON 后刷新宿主页面数据 */
  onImported?: () => void
}

/**
 * 右侧设置浮窗。
 *
 * 用原生 dialog + showModal：Esc 可关、焦点圈在浮窗内、
 * 关闭后焦点自动还给触发按钮。遮罩故意很淡、不给整页加模糊，
 * 这样调壁纸和图标时能直接看到页面上的实际效果。
 */
export function SettingsDialog({ initialTab, onClose, onImported }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    // 记录打开时的焦点元素，卸载时还回去
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()

    const onCancel = (e: Event) => {
      // 接管 Esc：让 React 卸载节点，而不是浏览器直接 close
      e.preventDefault()
      closeRef.current()
    }
    const onClick = (e: MouseEvent) => {
      // 浮窗铺满 dialog，点到 dialog 自身就是点了右侧以外的遮罩
      if (e.target === dialog) closeRef.current()
    }
    dialog.addEventListener('cancel', onCancel)
    dialog.addEventListener('click', onClick)

    return () => {
      dialog.removeEventListener('cancel', onCancel)
      dialog.removeEventListener('click', onClick)
      if (dialog.open) dialog.close()
      if (previous?.closest('[data-searchbox]')) {
        // close() 原生会把焦点还给打开前的搜索框，而程序性聚焦搜索框
        // 会触发搜索态的全页虚化遮罩；主动 blur 掉，让焦点落回 body
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
      } else {
        // 其余情况把焦点归还给打开前的元素（通常是设置按钮）
        previous?.focus()
      }
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className="settings-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tabmark-settings-title"
    >
      <div className="settings-panel">
        <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b shrink-0">
          <h2 id="tabmark-settings-title" className="text-base font-semibold">
            H2Tab 设置
          </h2>
          <button
            type="button"
            onClick={() => closeRef.current()}
            aria-label="关闭设置"
            className="w-8 h-8 rounded-md flex items-center justify-center hover:bg-secondary transition-colors"
            style={{ color: 'var(--muted-foreground)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
          <SettingsContent initialTab={initialTab} onImported={onImported} />
        </div>
      </div>
    </dialog>
  )
}
