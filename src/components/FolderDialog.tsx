import { useState } from 'react'
import { X, Plus, Trash2, Check } from 'lucide-react'
import type { Bookmark, TabGroup } from '../lib/types'
import { AppIcon } from './AppIcon'
import { useFavicon } from '../lib/hooks/useFavicon'
import { useDialogEnter } from '../lib/hooks/useDialogEnter'

interface Props {
  group: TabGroup
  members: Bookmark[]
  /** 不在这个文件夹里的书签，供「移入」挑选 */
  candidates: Bookmark[]
  onClose: () => void
  onRename: (title: string) => void
  onDelete: () => void
  onOpen: (b: Bookmark) => void
  onAdd: (b: Bookmark) => void
  /** 在文件夹内容上打开统一的右键菜单 */
  onContextMenu?: (e: React.MouseEvent, b: Bookmark) => void
}

/**
 * 文件夹内的书签网格。
 *
 * 用弹层而不是跳转页面：新标签页上翻页会丢掉搜索框内容和滚动位置，
 * 用户从文件夹出来还得重新找地方。
 */
export function FolderDialog({
  group,
  members,
  candidates,
  onClose,
  onRename,
  onDelete,
  onOpen,
  onAdd,
  onContextMenu,
}: Props) {
  const [title, setTitle] = useState(group.title)
  const [editingTitle, setEditingTitle] = useState(false)
  const [picking, setPicking] = useState(false)
  // 入场动画播完要摘类，否则遮罩会成为 backdrop root，把半透明弹层的模糊吃掉
  const enter = useDialogEnter()

  /*
    弹层材质统一走 .dialog-surface。

    之前是 .glass（白色 14% 不透明），背后的书签图标直接透进来，
    文件夹名和按钮全糊在一起，读都读不清。所以默认改成实底，
    透明度交给设置里的「弹层不透明度」——想要通透就自己往下调，
    调低时模糊会跟着起来（见 index.css 里的 .dialog-surface）。
  */
  const subColor = 'var(--muted-foreground)'
  const textColor = 'var(--foreground)'

  return (
    <div
      ref={enter.ref}
      className={`fixed inset-0 z-50 flex items-center justify-center p-6 ${enter.backdropClass}`}
      style={{ background: 'rgba(0,0,0,0.55)' }}
      onClick={onClose}
    >
      <div
        className={`dialog-surface w-full max-w-xl max-h-[78dvh] flex flex-col rounded-2xl overflow-hidden ${enter.cardClass}`}
        style={{ color: 'var(--card-foreground)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div
          className="flex items-center gap-2 px-4 py-3 shrink-0"
          style={{ borderBottom: `1px solid ${subColor}33` }}
        >
          {editingTitle ? (
            <>
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onRename(title)
                    setEditingTitle(false)
                  }
                  if (e.key === 'Escape') setEditingTitle(false)
                }}
                onBlur={() => {
                  onRename(title)
                  setEditingTitle(false)
                }}
                className="flex-1 bg-transparent outline-none text-sm px-1.5 py-0.5 rounded"
                style={{ color: textColor, border: `1px solid ${subColor}55` }}
              />
            </>
          ) : (
            <button
              onClick={() => setEditingTitle(true)}
              className="text-sm font-medium truncate hover:opacity-75"
              style={{ color: textColor }}
              title="点击重命名"
            >
              {group.title}
              <span className="ml-1.5 text-xs font-normal" style={{ color: subColor }}>
                {members.length} 项
              </span>
            </button>
          )}

          <div className="ml-auto flex items-center gap-1">
            <button
              onClick={() => setPicking((v) => !v)}
              className="p-1.5 rounded-lg transition-opacity hover:opacity-75"
              style={{ color: subColor }}
              title="把书签移进来"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                if (members.length > 0) {
                  // 说明清楚：书签不会跟着删，只是放回顶层
                  onDelete()
                } else {
                  onDelete()
                }
              }}
              className="p-1.5 rounded-lg transition-opacity hover:opacity-75"
              style={{ color: subColor }}
              title="删除文件夹（里面的书签会放回顶层）"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg transition-opacity hover:opacity-75"
              style={{ color: subColor }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 移入候选 */}
        {picking && (
          <div
            className="max-h-40 overflow-auto px-2 py-2 shrink-0"
            style={{ borderBottom: `1px solid ${subColor}33` }}
          >
            <div className="text-[11px] px-2 pb-1" style={{ color: subColor }}>
              {candidates.length === 0 ? '没有可移入的书签' : '选择要移入的书签'}
            </div>
            {candidates.map((b) => (
              <button
                key={b.id}
                onClick={() => onAdd(b)}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs
                           transition-opacity hover:opacity-75"
                style={{ color: textColor }}
              >
                <RowIcon bookmark={b} />
                <span className="truncate flex-1">{b.title}</span>
                <Check className="w-3 h-3 opacity-40" />
              </button>
            ))}
          </div>
        )}

        {/* 书签图标网格 */}
        <div className="flex-1 min-h-0 overflow-auto p-4">
          {members.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 py-10">
              <span className="text-xs" style={{ color: subColor }}>
                这个文件夹是空的
              </span>
              <button
                onClick={() => setPicking(true)}
                className="text-xs px-3 py-1.5 rounded-lg transition-opacity hover:opacity-75"
                style={{ background: 'rgba(128,128,128,0.2)', color: textColor }}
              >
                移入书签
              </button>
            </div>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,80px),1fr))] gap-x-3 gap-y-4">
              {members.map((b) => (
                <li
                  key={b.id}
                  className="group/member relative min-w-0"
                  onContextMenu={onContextMenu ? (e) => onContextMenu(e, b) : undefined}
                >
                  {/* 弹层是实底，图标名称跟主题走；传 false 别让它用壁纸款的白色文字 */}
                  <AppIcon bookmark={b} onWallpaper={false} onOpen={onOpen} />

                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

function RowIcon({ bookmark }: { bookmark: Bookmark }) {
  const icon = useFavicon({ stored: bookmark.favicon, url: bookmark.url, size: 32 })
  if (!icon.src) {
    return (
      <span
        className="w-4 h-4 rounded-sm shrink-0 flex items-center justify-center text-[9px] font-semibold"
        style={{ background: 'rgba(128,128,128,0.25)', color: 'var(--muted-foreground)' }}
      >
        {(Array.from(bookmark.title)[0] ?? '?').toUpperCase()}
      </span>
    )
  }
  return (
    <img
      key={icon.src}
      src={icon.src}
      alt=""
      className="w-4 h-4 rounded-sm object-contain shrink-0"
      onLoad={icon.onLoad}
      onError={icon.onError}
    />
  )
}

