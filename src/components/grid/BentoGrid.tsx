import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { AppearanceConfig, Bookmark, TabGroup } from '../../lib/types'
import { kindOf, spanOf, type LayoutMap, type GridTile } from '../../lib/grid/layout'
import { AppIcon } from '../AppIcon'
import { FolderTile } from './FolderTile'
import { WidgetTile } from './WidgetTile'

/** 拖到另一个图标上停留多久才判定为「合并成文件夹」 */
const MERGE_DELAY = 550

const detectTileCollision: CollisionDetection = (args) => {
  // 指针命中的卡片优先，避免大组件靠近边缘时被旁边的小图标抢走目标。
  const hits = pointerWithin(args)
  if (hits.length) return hits

  // 在卡片下方的空白处，优先匹配同列、离指针最近的前一个组件。
  const point = args.pointerCoordinates
  if (point && kindOf(String(args.active.id)) !== 'widget') {
    const widget = args.droppableContainers.reduce<{ id: string; bottom: number } | null>((best, item) => {
      const id = String(item.id)
      const rect = args.droppableRects.get(item.id)
      if (kindOf(id) !== 'widget' || !rect || point.x < rect.left || point.x > rect.right || point.y < rect.bottom) return best
      const distance = point.y - rect.bottom
      if (distance > rect.height / 2 || (best && rect.bottom <= best.bottom)) return best
      return { id, bottom: rect.bottom }
    }, null)
    if (widget) return [{ id: widget.id }]
  }
  return closestCenter(args)
}

interface Props {
  tiles: GridTile[]
  layout: LayoutMap
  columns: number
  iconSize: AppearanceConfig['iconSize']
  /** 图标与文件夹的磨砂背景强度（px），0 表示不加背景 */
  iconBlur?: number
  folderBlur?: number
  bookmarks: Bookmark[]
  onOpen: (b: Bookmark) => void
  onContextMenu: (e: React.MouseEvent, b: Bookmark) => void
  /** 文件夹和小组件的右键。书签自己在 AppIcon 里处理，这里只接另外两种 */
  onTileContextMenu: (e: React.MouseEvent, tile: GridTile) => void
  onOpenFolder: (group: TabGroup) => void
  onReorder: (fromId: string, toId: string, placement?: 'before' | 'after') => void
  /** 把 fromId 合并进 toId（自动成文件夹） */
  onMerge: (fromId: string, toId: string) => void
  onResize: (tileId: string, w: number, h: number) => void
  /** 缩放的实时预览，只改内存不落盘 */
  onPreviewResize: (tileId: string, w: number, h: number) => void
  /** 双击小组件打开编辑面板 */
  onEditWidget: (widgetId: string) => void
  onWallpaper: boolean
  /** 有筛选条件时禁止拖拽：子集里的顺序不代表全局顺序 */
  reorderDisabled: boolean
  onToast: (msg: string) => void
  onSync: () => void
  syncing: boolean
  onRemoveWidget: (id: string) => void
  onWidgetData: (id: string, data: Record<string, unknown>) => void
  /** 「新书签」组件用 */
  onAddBookmark?: (b: Bookmark) => Promise<void>
  onManualAddBookmark?: () => void
  /** 打开浏览器书签管理面板 */
  onOpenBookmarkManager?: () => void
  captureTotal?: number
  capturePending?: number
}

/**
 * Bento 网格。
 *
 * 所有项——书签、文件夹、小组件——都在同一个 CSS Grid 里，
 * 靠 `grid-column-end: span N` 跨格，`grid-auto-flow: row` 按顺序摆放。
 * 这和「自由拖拽的浮层」是两种模型：浮层里每张卡片绝对定位、爱放哪放哪，
 * 而网格保证彼此永不重叠、永远对齐。
 *
 * 选网格模型的原因：图标数量超过几十个后，自由摆放很容易堆成一团，
 * 而且拖完总要手动对齐。网格把这些约束交给 CSS，用户只需要决定顺序和大小。
 */
export function BentoGrid({
  tiles,
  layout,
  columns,
  iconSize,
  iconBlur = 0,
  folderBlur = 0,
  bookmarks,
  onOpen,
  onContextMenu,
  onTileContextMenu,
  onOpenFolder,
  onReorder,
  onMerge,
  onResize,
  onPreviewResize,
  onEditWidget,
  onWallpaper,
  reorderDisabled,
  onToast,
  onSync,
  syncing,
  onRemoveWidget,
  onWidgetData,
  onAddBookmark,
  onManualAddBookmark,
  onOpenBookmarkManager,
  captureTotal,
  capturePending,
}: Props) {
  const [activeId, setActiveId] = useState<string | null>(null)
  /** 被拖格子的实测像素尺寸，给 DragOverlay 用 */
  const [dragSize, setDragSize] = useState<{ w: number; h: number } | null>(null)
  /**
   * 当前被「一直拖着不松手」的目标 id。
   *
   * 拖到另一个图标上停留超过 MERGE_DELAY 才认为用户想合并，
   * 快速划过只当普通排序。不这样区分的话，每次想调整顺序都会被误合并。
   */
  const [mergeTarget, setMergeTarget] = useState<string | null>(null)
  const mergeTimer = useRef<number>()

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const ids = tiles.map((t) => t.id)
  const activeTile = activeId ? tiles.find((t) => t.id === activeId) : null

  const clearMergeTarget = () => {
    window.clearTimeout(mergeTimer.current)
    setMergeTarget(null)
  }

  const handleDragStart = (e: DragStartEvent) => {
    if (reorderDisabled) return
    const id = String(e.active.id)
    setActiveId(id)
    // 量被拖格子的真实像素尺寸。
    // 网格列宽和行高不同；拖动浮层优先复用磁贴的实测尺寸，
    // 而且行高还跟 gap 有关。硬算出来的 overlay 比实际卡片小一圈，
    // 拖起来就像卡片突然缩水变了形。
    // 这里不能用 CSS.escape——文件顶部的 `import { CSS } from '@dnd-kit/utilities'`
    // 把全局的 CSS 对象遮蔽了。tile id 是我们自己拼的（bm:/folder:/widget: 前缀），
    // 不会有引号或反斜杠，直接放进属性选择器是安全的。
    const el = document.querySelector(`[data-tile="${id}"]`)
    if (el) {
      const r = el.getBoundingClientRect()
      setDragSize({ w: r.width, h: r.height })
    }
    document.body.classList.add('dragging-active', 'no-select-during-drag')
  }

  const handleDragOver = (e: DragOverEvent) => {
    const fromId = e.active ? String(e.active.id) : null
    const overId = e.over ? String(e.over.id) : null
    const fromTile = fromId ? tiles.find((t) => t.id === fromId) : null
    const toTile = overId ? tiles.find((t) => t.id === overId) : null

    // 只有「书签 → 书签/文件夹」才可能合并；小组件不参与
    if (
      fromTile?.kind !== 'bookmark' ||
      !toTile ||
      toTile.kind === 'widget' ||
      !overId ||
      fromId === overId
    ) {
      clearMergeTarget()
      return
    }

    if (mergeTarget === overId) return

    window.clearTimeout(mergeTimer.current)
    setMergeTarget(null)
    // 停留够久才亮起合并提示，给用户反悔的机会
    mergeTimer.current = window.setTimeout(() => setMergeTarget(overId), MERGE_DELAY)
  }

  const handleDragEnd = (e: DragEndEvent) => {
    const merging = mergeTarget
    setActiveId(null)
    setDragSize(null)
    clearMergeTarget()
    document.body.classList.remove('dragging-active', 'no-select-during-drag')

    const { active, over } = e
    if (!over || active.id === over.id) return

    // 停留够久 → 合并；否则只调整顺序
    if (merging && merging === String(over.id)) {
      onMerge(String(active.id), String(over.id))
      return
    }
    const fromId = String(active.id)
    const toId = String(over.id)
    const placement = kindOf(fromId) !== 'widget' && kindOf(toId) === 'widget' && !(e.activatorEvent instanceof KeyboardEvent)
      ? (active.rect.current.translated && active.rect.current.translated.top + active.rect.current.translated.height / 2 < over.rect.top + over.rect.height / 2 ? 'before' : 'after')
      : undefined
    onReorder(fromId, toId, placement)
  }

  const handleDragCancel = () => {
    clearMergeTarget()
    setActiveId(null)
    setDragSize(null)
    document.body.classList.remove('dragging-active', 'no-select-during-drag')
  }

  const gridRef = useRef<HTMLDivElement>(null)
  const [availableColumns, setAvailableColumns] = useState<number | null>(null)

  /**
   * 入场淡入只播一次，播完把类摘掉。
   *
   * 必须摘，不能留：网格上只要还挂着 animation，它就是 backdrop root，
   * 磁贴的 backdrop-filter 采样不到壁纸，「图标模糊」滑块会完全失效。
   * 实测有动画时磁贴区域像素标准差 80.11、摘掉后 2.17（20px 模糊）。
   * 用 setTimeout 兜底：动画被 prefers-reduced-motion 压到 0.01ms 时
   * animationend 未必每次都来，光靠事件可能一直挂着。
   */
  const [entering, setEntering] = useState(true)
  useEffect(() => {
    if (!entering) return
    const el = gridRef.current
    const done = () => setEntering(false)
    el?.addEventListener('animationend', done, { once: true })
    const fallback = window.setTimeout(done, 600)
    return () => {
      el?.removeEventListener('animationend', done)
      window.clearTimeout(fallback)
    }
  }, [entering])

  // 用 useLayoutEffect 在首帧绘制前完成测量，避免多格组件先按 1 列渲染一帧再跳回
  useLayoutEffect(() => {
    const grid = gridRef.current
    if (!grid) return
    const measure = () => {
      const style = getComputedStyle(grid)
      const size = Number.parseFloat(style.getPropertyValue('--tile-icon-size')) || 72
      const gap = Number.parseFloat(style.columnGap) || 0
      setAvailableColumns(Math.max(1, Math.floor((grid.clientWidth + gap) / (size + gap))))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(grid)
    return () => observer.disconnect()
  }, [iconSize, reorderDisabled])

  const actualColumns = availableColumns === null ? null : Math.min(columns || Infinity, availableColumns)
  const gridStyle: React.CSSProperties = {
    gridTemplateColumns: actualColumns
      ? `repeat(${actualColumns}, min(100%, var(--tile-icon-size)))`
      : 'repeat(auto-fill, min(100%, var(--tile-icon-size)))',
    // 禁止向前回填，否则排在组件后面的图标仍可能跳到上方。
    gridAutoFlow: 'row',
  }

  if (reorderDisabled) {
    // 筛选状态下 dnd-kit 会把顺序拖乱，直接渲染成不可拖的静态网格
    return (
      <div
        ref={gridRef}
        className={`bento-grid grid justify-center gap-3${entering ? ' bento-grid-entering' : ''}`}
        data-icon-size={iconSize}
        data-icon-frost={iconBlur > 0 ? 'true' : 'false'}
        data-folder-frost={folderBlur > 0 ? 'true' : 'false'}
        style={gridStyle}
      >
        {tiles.map((t) => (
          <StaticTile
            key={t.id}
            tile={t}
            layout={layout}
            maxColumns={actualColumns}
            bookmarks={bookmarks}
            onOpen={onOpen}
            onContextMenu={onContextMenu}
            onTileContextMenu={onTileContextMenu}
            onOpenFolder={onOpenFolder}
            onResize={onResize}
            onWallpaper={onWallpaper}
            onSync={onSync}
            syncing={syncing}
            onRemoveWidget={onRemoveWidget}
            onWidgetData={onWidgetData}
            onAddBookmark={onAddBookmark}
            onManualAddBookmark={onManualAddBookmark}
            onOpenBookmarkManager={onOpenBookmarkManager}
            captureTotal={captureTotal}
            capturePending={capturePending}
          />
        ))}
      </div>
    )
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={detectTileCollision}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <div
          ref={gridRef}
          className={`bento-grid grid justify-center gap-3${entering ? ' bento-grid-entering' : ''}`}
          data-icon-size={iconSize}
          data-icon-frost={iconBlur > 0 ? 'true' : 'false'}
          data-folder-frost={folderBlur > 0 ? 'true' : 'false'}
          style={gridStyle}
        >
          {tiles.map((t) => (
            <SortableTile
              key={t.id}
              tile={t}
              layout={layout}
            maxColumns={actualColumns}
              bookmarks={bookmarks}
              onOpen={onOpen}
              onContextMenu={onContextMenu}
              onTileContextMenu={onTileContextMenu}
              onOpenFolder={onOpenFolder}
              onResize={onResize}
              onPreviewResize={onPreviewResize}
              onEditWidget={onEditWidget}
              onWallpaper={onWallpaper}
              isDragging={activeId === t.id}
              mergeTarget={mergeTarget === t.id}
              onToast={onToast}
              onSync={onSync}
              syncing={syncing}
              onRemoveWidget={onRemoveWidget}
              onWidgetData={onWidgetData}
              onAddBookmark={onAddBookmark}
              onManualAddBookmark={onManualAddBookmark}
              onOpenBookmarkManager={onOpenBookmarkManager}
              captureTotal={captureTotal}
              capturePending={capturePending}
            />
          ))}
        </div>
      </SortableContext>

      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0, 0.2, 1)' }}>
        {activeTile && dragSize ? (
          <div
            className="dragging-tile bento-preview h-full"
            data-icon-size={iconSize}
            data-icon-frost={iconBlur > 0 ? 'true' : 'false'}
            data-folder-frost={folderBlur > 0 ? 'true' : 'false'}
            style={{
              // 与原磁贴尺寸一致，避免拖动时卡片跳变。
              width: dragSize?.w,
              height: dragSize?.h,
            }}
          >
            <TileContent
              tile={activeTile}
              bookmarks={bookmarks}
              onOpen={onOpen}
              onContextMenu={onContextMenu}
              onOpenFolder={onOpenFolder}
              onWallpaper={onWallpaper}
              onSync={onSync}
              syncing={syncing}
              onRemoveWidget={onRemoveWidget}
              onWidgetData={onWidgetData}
              onAddBookmark={onAddBookmark}
              onManualAddBookmark={onManualAddBookmark}
              onOpenBookmarkManager={onOpenBookmarkManager}
              captureTotal={captureTotal}
              capturePending={capturePending}
            />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}

/** 可排序的格子 */
function SortableTile({
  tile,
  layout,
  maxColumns,
  isDragging,
  mergeTarget,
  onResize,
  onPreviewResize,
  onEditWidget,
  ...rest
}: {
  tile: GridTile
  layout: LayoutMap
  maxColumns: number | null
  isDragging: boolean
  /** 拖拽停留在此项上，松开即合并 */
  mergeTarget: boolean
  bookmarks: Bookmark[]
  onOpen: (b: Bookmark) => void
  onContextMenu: (e: React.MouseEvent, b: Bookmark) => void
  onTileContextMenu: (e: React.MouseEvent, tile: GridTile) => void
  onOpenFolder: (g: TabGroup) => void
  onResize: (id: string, w: number, h: number) => void
  onPreviewResize: (id: string, w: number, h: number) => void
  onEditWidget: (widgetId: string) => void
  onWallpaper: boolean
  onToast: (m: string) => void
  onSync: () => void
  syncing: boolean
  onRemoveWidget: (id: string) => void
  onWidgetData: (id: string, d: Record<string, unknown>) => void
  onAddBookmark?: (b: Bookmark) => Promise<void>
  onManualAddBookmark?: () => void
  onOpenBookmarkManager?: () => void
  captureTotal?: number
  capturePending?: number
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: tile.id,
  })
  const span = spanOf(tile.id, layout, tile.widgetType)

  return (
    <div
      ref={setNodeRef}
      data-tile={tile.id}
      style={{
        gridColumn: `span ${Math.min(span.w, maxColumns ?? 1)}`,
        gridRow: `span ${span.h}`,
        transform: CSS.Translate.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : 1,
        minWidth: 0,
        minHeight: 0,
      }}
      className={`${isDragging ? 'dragging-tile' : 'group/tile relative min-w-0'}${
        mergeTarget ? ' merge-target' : ''
      }`}
      onDoubleClick={() => {
        // 双击小组件进入编辑（便签、待办、倒数日都能在这里改）
        if (tile.kind === 'widget' && tile.widgetId) onEditWidget(tile.widgetId)
      }}
      onContextMenu={(e) => {
        // 书签的右键在 AppIcon 里自己处理（那里能拿到准确的 bookmark），
        // 文件夹和小组件的外层是普通 div，只能在这接
        if (tile.kind !== 'bookmark') rest.onTileContextMenu(e, tile)
      }}
      {...attributes}
      {...listeners}
    >
      <TileContent
        tile={tile}
        bookmarks={rest.bookmarks}
        onOpen={rest.onOpen}
        onContextMenu={rest.onContextMenu}
        onOpenFolder={rest.onOpenFolder}
        onWallpaper={rest.onWallpaper}
        onSync={rest.onSync}
        syncing={rest.syncing}
        onRemoveWidget={rest.onRemoveWidget}
        onWidgetData={rest.onWidgetData}
        onAddBookmark={rest.onAddBookmark}
        onManualAddBookmark={rest.onManualAddBookmark}
        onOpenBookmarkManager={rest.onOpenBookmarkManager}
        captureTotal={rest.captureTotal}
        capturePending={rest.capturePending}
      />
      {tile.kind === 'widget' && (
        <ResizeHandle tileId={tile.id} span={span} onResize={onResize} onPreview={onPreviewResize} />
      )}
    </div>
  )
}

/** 筛选状态下用的静态格子，尺寸照旧但没有拖拽 */
function StaticTile({
  tile,
  layout,
  maxColumns,
  ...rest
}: {
  tile: GridTile
  layout: LayoutMap
  maxColumns: number | null
  bookmarks: Bookmark[]
  onOpen: (b: Bookmark) => void
  onContextMenu: (e: React.MouseEvent, b: Bookmark) => void
  onTileContextMenu: (e: React.MouseEvent, tile: GridTile) => void
  onOpenFolder: (g: TabGroup) => void
  onResize: (id: string, w: number, h: number) => void
  onWallpaper: boolean
  onSync: () => void
  syncing: boolean
  onRemoveWidget: (id: string) => void
  onWidgetData: (id: string, d: Record<string, unknown>) => void
  onAddBookmark?: (b: Bookmark) => Promise<void>
  onManualAddBookmark?: () => void
  onOpenBookmarkManager?: () => void
  captureTotal?: number
  capturePending?: number
}) {
  const span = spanOf(tile.id, layout, tile.widgetType)
  return (
    <div
      data-tile={tile.id}
      style={{
        gridColumn: `span ${Math.min(span.w, maxColumns ?? 1)}`,
        gridRow: `span ${span.h}`,
        minWidth: 0,
        minHeight: 0,
      }}
      className="relative min-w-0"
      onContextMenu={(e) => {
        if (tile.kind !== 'bookmark') rest.onTileContextMenu(e, tile)
      }}
    >
      <TileContent tile={tile} {...rest} />
    </div>
  )
}

/** 按类型分发到具体的格子内容 */
function TileContent({
  tile,
  bookmarks,
  onOpen,
  onContextMenu,
  onOpenFolder,
  onWallpaper,
  onSync,
  syncing,
  onRemoveWidget,
  onWidgetData,
  onAddBookmark,
  onManualAddBookmark,
  onOpenBookmarkManager,
  captureTotal,
  capturePending,
}: {
  tile: GridTile
  layout?: LayoutMap
  bookmarks: Bookmark[]
  onOpen: (b: Bookmark) => void
  onContextMenu: (e: React.MouseEvent, b: Bookmark) => void
  /** 由外层格子接管，这里不需要用——留个类型是为了让展开 rest 时不多报错 */
  onTileContextMenu?: (e: React.MouseEvent, tile: GridTile) => void
  onOpenFolder: (g: TabGroup) => void
  onWallpaper: boolean
  onSync: () => void
  syncing: boolean
  onRemoveWidget: (id: string) => void
  onWidgetData: (id: string, d: Record<string, unknown>) => void
  onAddBookmark?: (b: Bookmark) => Promise<void>
  onManualAddBookmark?: () => void
  onOpenBookmarkManager?: () => void
  captureTotal?: number
  capturePending?: number
}) {
  if (tile.kind === 'folder' && tile.group) {
    return (
      <FolderTile
        group={tile.group}
        members={tile.members ?? []}
        onOpenFolder={() => onOpenFolder(tile.group!)}
        onWallpaper={onWallpaper}
      />
    )
  }

  if (tile.kind === 'widget' && tile.widgetId && tile.widget) {
    return (
      <WidgetTile
        widget={tile.widget}
        bookmarks={bookmarks}
        onOpen={onOpen}
        onWallpaper={onWallpaper}
        onSync={onSync}
        syncing={syncing}
        onRemove={() => onRemoveWidget(tile.widgetId!)}
        onDataChange={(d) => onWidgetData(tile.widgetId!, d)}
        onAdd={onAddBookmark}
        onManualAdd={onManualAddBookmark}
        onOpenManager={onOpenBookmarkManager}
        captureTotal={captureTotal}
        capturePending={capturePending}
      />
    )
  }

  if (tile.bookmark) {
    return (
      <AppIcon
        bookmark={tile.bookmark}
        onOpen={onOpen}
        onContextMenu={onContextMenu}
        onWallpaper={onWallpaper}
      />
    )
  }

  return null
}

/**
 * 右下角的缩放把手。
 *
 * 拖动过程中**实时**把新尺寸报给外层（onPreview），让格子真的跟着变大变小。
 * 只在松手时写一次的话，用户拖了半天看不到任何反馈，根本不知道会变成多大
 * ——这是这个组件最初的设计缺陷。
 *
 * 落盘仍然只在松手时做一次，避免每移动一像素就写一次存储。
 */
function ResizeHandle({
  tileId,
  span,
  onResize,
  onPreview,
}: {
  tileId: string
  span: { w: number; h: number }
  onResize: (id: string, w: number, h: number) => void
  onPreview: (id: string, w: number, h: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const pendingRef = useRef<{ w: number; h: number } | null>(null)

  /** 网格列宽与行高可以不同，分别读取横向和纵向步长。 */
  const stepPx = () => {
    const grid = ref.current?.closest('[data-tile]')?.parentElement
    if (!grid) return { x: 124, y: 108 }
    const style = getComputedStyle(grid)
    const column = Number.parseFloat(style.gridTemplateColumns)
    const row = Number.parseFloat(style.gridAutoRows)
    const gapX = Number.parseFloat(style.columnGap) || 0
    const gapY = Number.parseFloat(style.rowGap) || 0
    return { x: (column || 112) + gapX, y: (row || 96) + gapY }
  }

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      const step = stepPx()
      // 用 trunc 不用 round：round 在刚好半格时来回跳，往回拖会粘住不小
      const dw = Math.trunc((e.clientX - d.x) / step.x)
      const dh = Math.trunc((e.clientY - d.y) / step.y)
      const w = Math.min(4, Math.max(1, d.w + dw))
      const h = Math.min(4, Math.max(1, d.h + dh))

      // 尺寸没变就不重复通知，避免每像素都触发一次重渲染
      if (pendingRef.current?.w === w && pendingRef.current?.h === h) return
      pendingRef.current = { w, h }
      setHint(`${w}×${h}`)
      // 实时预览：让格子立刻变成拖到的大小
      onPreview(tileId, w, h)
    }
    const onUp = () => {
      const d = dragRef.current
      if (!d) return
      dragRef.current = null
      const p = pendingRef.current
      pendingRef.current = null
      setHint(null)
      if (p) onResize(tileId, p.w, p.h)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [tileId, onResize, onPreview])

  return (
    <>
      <div
        ref={ref}
        onPointerDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          dragRef.current = { x: e.clientX, y: e.clientY, w: span.w, h: span.h }
        }}
        // 用 hidden 而不是 opacity-0：后者在拖拽动画、图层混合时可能露出半截，
        // 屏幕上会留下一个无主的灰色三角
        className="absolute right-0.5 bottom-[calc(var(--tile-caption,24px)+2px)] w-4 h-4 cursor-nwse-resize hidden
                   group-hover/tile:block z-10"
        style={{
          background: 'linear-gradient(135deg, transparent 50%, currentColor 50%)',
          color: 'var(--muted-foreground)',
          opacity: 0.6,
          borderRadius: '0 0 4px 0',
        }}
        title="拖动调整大小"
      />
      {hint && (
        <div className="absolute right-1 bottom-[calc(var(--tile-caption,24px)+16px)] px-1.5 py-0.5 rounded text-[10px] z-20 pointer-events-none"
          style={{ background: 'rgba(0,0,0,0.75)', color: '#fff' }}>
          {hint}
        </div>
      )}
    </>
  )
}
