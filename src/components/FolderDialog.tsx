import { useState } from 'react'
import { X, Plus, Trash2, Check, Pencil } from 'lucide-react'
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
  onRemove: (b: Bookmark) => void
  onAdd: (b: Bookmark) => void
  /** 打开书签编辑框（改图标、标题、标签），由外层接管弹窗 */
  onEdit?: (b: Bookmark) => void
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
  onRemove,
  onAdd,
  onEdit,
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
                  // 右键直接进编辑：网格里图标小，右键比去找那个铅笔按钮快
                  onContextMenu={
                    onEdit
                      ? (e) => {
                          e.preventDefault()
                          onEdit(b)
                        }
                      : undefined
                  }
                >
                  {/* 弹层是实底，图标名称跟主题走；传 false 别让它用壁纸款的白色文字 */}
                  <AppIcon bookmark={b} onWallpaper={false} onOpen={onOpen} />

                  {/*
                    悬停时右上角出现「编辑」「移出」两个小按钮。
                    两层都是 absolute，用 flex 竖排靠右；
                    鼠标设备上默认透明，触摸设备常显——否则手机上根本没有悬停态，
                    这两个操作会永远摸不到。
                  */}
                  <div
                    className="absolute right-0 top-0 flex flex-col gap-1 opacity-0 transition-opacity duration-150
                               group-hover/member:opacity-100 group-focus-within/member:opacity-100
                               [@media(hover:none)]:opacity-100"
                  >
                    {onEdit && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          onEdit(b)
                        }}
                        className="grid size-6 place-items-center rounded-full bg-card text-foreground shadow-sm
                                   transition-transform duration-150 hover:scale-110 active:scale-95
                                   focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`编辑：${b.title}`}
                        title="编辑书签（可换图标）"
                      >
                        <Pencil aria-hidden="true" className="size-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemove(b)}
                      className="grid size-6 place-items-center rounded-full bg-card text-foreground shadow-sm
                                 transition-transform duration-150 hover:scale-110 active:scale-95
                                 focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`移出文件夹：${b.title}`}
                      title="移出文件夹"
                    >
                      <X aria-hidden="true" className="size-3" />
                    </button>
                  </div>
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

