interface Props {
  title: string
  onWallpaper: boolean
}

/** 磁贴名称占用固定的一行，不随内容改变图标的位置。 */
export function TileLabel({ title, onWallpaper }: Props) {
  return (
    <span className="tile-label" data-on-wallpaper={onWallpaper} title={title}>
      {title}
    </span>
  )
}
