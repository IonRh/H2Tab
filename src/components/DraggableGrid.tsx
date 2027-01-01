import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useState } from 'react'
import type { Bookmark } from '../lib/types'
import { AppIcon } from './AppIcon'

interface Props {
  bookmarks: Bookmark[]
  /** 拖拽完成，回调给出被拖项和目标项 */
  onReorder: (activeId: string, overId: string) => void
  onOpen: (b: Bookmark) => void
  onContextMenu: (e: React.MouseEvent, b: Bookmark) => void
  onWallpaper: boolean
  /** 每行个数，0 表示自动填充 */
  columns: number
}

/**
 * 可拖拽的图标网格。
 *
 * 交互设计：
 *   - 鼠标按住即拖（PointerSensor，距离阈值 6px，避免点击被误判成拖拽）
 *   - 触摸设备长按 200ms 才进入拖拽，否则滚页面会误触发
 *   - 键盘可操作：Tab 聚焦后按空格拾起，方向键移动
 */
export function DraggableGrid({
  bookmarks,
  onReorder,
  onOpen,
  onContextMenu,
  onWallpaper,
  columns,
}: Props) {
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null)

  const sensors = useSensors(
    // 鼠标：轻微移动才判定为拖拽
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // 触摸：长按 200ms，容差 8px（手指会抖）
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
    // 键盘：无障碍支持
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const ids = bookmarks.map((b) => b.id)
  const activeBookmark = activeId ? bookmarks.find((b) => b.id === activeId) : null

  const handleDragStart = (e: DragStartEvent) => {
    setActiveId(e.active.id)
    document.body.classList.add('dragging-active', 'no-select-during-drag')
  }

  const handleDragEnd = (e: DragEndEvent) => {
    setActiveId(null)
    document.body.classList.remove('dragging-active', 'no-select-during-drag')

    const { active, over } = e
    if (!over || active.id === over.id) return
    onReorder(String(active.id), String(over.id))
  }

  const handleDragCancel = () => {
    setActiveId(null)
    document.body.classList.remove('dragging-active', 'no-select-during-drag')
  }

  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: `repeat(${columns || 'auto-fill'}, minmax(76px, 1fr))`,
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <div className="grid gap-x-4 gap-y-7" style={gridStyle}>
          {bookmarks.map((b) => (
            <SortableTile
              key={b.id}
              bookmark={b}
              onOpen={onOpen}
              onContextMenu={onContextMenu}
              onWallpaper={onWallpaper}
              isDragging={activeId === b.id}
            />
          ))}
        </div>
      </SortableContext>

      {/* 拖拽时跟随鼠标的浮层，用 Portal 不必管层级 */}
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0, 0.2, 1)' }}>
        {activeBookmark ? (
          <div className="dragging-tile opacity-95 scale-105">
            <AppIcon
              bookmark={activeBookmark}
              onOpen={() => {}}
              onContextMenu={() => {}}
              onWallpaper={onWallpaper}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}

/** 单个可排序的磁贴 */
function SortableTile({
  bookmark,
  onOpen,
  onContextMenu,
  onWallpaper,
  isDragging,
}: {
  bookmark: Bookmark
  onOpen: (b: Bookmark) => void
  onContextMenu: (e: React.MouseEvent, b: Bookmark) => void
  onWallpaper: boolean
  isDragging: boolean
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: bookmark.id,
  })

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        // 被拖起时在原位留个淡影，明确「它从这里被拿走了」
        opacity: isDragging ? 0.35 : 1,
      }}
      className={isDragging ? 'dragging-tile' : 'bookmark-tile'}
      {...attributes}
      {...listeners}
    >
      <AppIcon
        bookmark={bookmark}
        onOpen={onOpen}
        onContextMenu={onContextMenu}
        onWallpaper={onWallpaper}
      />
    </div>
  )
}
