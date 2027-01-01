import { TileLabel } from './TileLabel'
import { Folder } from 'lucide-react'
import type { Bookmark, TabGroup } from '../../lib/types'
import { useFavicon } from '../../lib/hooks/useFavicon'

interface Props {
  group: TabGroup
  members: Bookmark[]
  onOpenFolder: () => void
  onWallpaper: boolean
}

/**
 * 文件夹磁贴。
 *
 * 整块只有一种行为：打开文件夹，进去之后再点具体的书签。
 * 缩略图是纯展示——之前它带独立点击，24px 的小格子很容易点偏，
 * 想开 A 却开了 B，比多点一次难受得多。
 */
export function FolderTile({ group, members, onOpenFolder, onWallpaper }: Props) {
  // 最多显示 4 个缩略图，排成 2×2
  const preview = members.slice(0, 4)

  return (
    <div className="flex min-w-0 flex-col items-center">
      <button
        type="button"
        aria-label={`打开文件夹：${group.title}（${members.length} 项）`}
        title={group.title}
        onClick={onOpenFolder}
        className="tile-square tile-folder tile-lift group/folder relative grid place-items-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        // 空文件夹才有底色；底色统一放 index.css 的 .tile-folder[data-empty] 里，
        // 这样开了文件夹模糊时磨砂背景能正常覆盖它
        data-empty={preview.length === 0 ? 'true' : undefined}
        data-on-wallpaper={onWallpaper ? 'true' : undefined}
      >
        {preview.length === 0 ? (
          <Folder aria-hidden="true" className="size-1/2 text-primary" />
        ) : (
          <div
            aria-hidden="true"
            // data-folder-preview：磨砂开启时由样式表整体内缩，不顶到外框
            data-folder-preview
            className="absolute inset-0 grid grid-cols-2 grid-rows-2 gap-[8%]"
          >
            {preview.map((bookmark) => (
              <FolderThumb key={bookmark.id} bookmark={bookmark} />
            ))}
          </div>
        )}
      </button>
      <TileLabel title={group.title} onWallpaper={onWallpaper} />
    </div>
  )
}

/** 文件夹里的小缩略图：纯展示，点击交给外层整块按钮 */
function FolderThumb({ bookmark }: { bookmark: Bookmark }) {
  const icon = useFavicon({ stored: bookmark.favicon, url: bookmark.url, size: 64 })

  return (
    <span className="grid min-w-0 min-h-0 place-items-center overflow-hidden rounded-[22%]">
      {icon.src ? (
        <img
          key={icon.src}
          src={icon.src}
          alt=""
          draggable={false}
          className="icon-in w-full h-full min-h-0 object-contain"
          onLoad={icon.onLoad}
          onError={icon.onError}
        />
      ) : (
        // 兜底给个圆底：小格子里光有字母太淡，看不出这是个已加载的项
        <span
          className="w-full h-full flex items-center justify-center text-[10px] font-semibold"
          style={{ background: 'rgba(128,128,128,0.3)', color: 'var(--foreground)' }}
        >
          {(Array.from(bookmark.title)[0] ?? '?').toUpperCase()}
        </span>
      )}
    </span>
  )
}
