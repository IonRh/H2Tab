/** 将本地图片缩成小尺寸 PNG，避免同步原始大图。 */
export async function encodeBookmarkIcon(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
    throw new Error('请选择不超过 5 MB 的 PNG、JPEG、WebP、GIF 或 AVIF 图片')
  }
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法处理图片')
    const scale = Math.min(128 / image.width, 128 / image.height)
    const w = image.width * scale
    const h = image.height * scale
    ctx.drawImage(image, (128 - w) / 2, (128 - h) / 2, w, h)
    return canvas.toDataURL('image/png')
  } finally {
    image.close()
  }
}
