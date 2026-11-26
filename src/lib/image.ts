/** Downscale and re-encode an image as JPEG. Keeps photos small enough for IndexedDB and fast to upload. */
export async function toJpeg(src: Blob, max = 1280, quality = 0.82): Promise<Blob> {
  const bmp = await loadBitmap(src)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * scale)
  const h = Math.round(bmp.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bmp as any, 0, 0, w, h)
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Image encode failed'))), 'image/jpeg', quality))
}

async function loadBitmap(src: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(src)
    } catch {}
  }
  const url = URL.createObjectURL(src)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export function videoFrame(video: HTMLVideoElement, max = 1280): Promise<Blob> {
  const scale = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Capture failed'))), 'image/jpeg', 0.85))
}

export function blobToBase64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result).split(',')[1])
    r.onerror = rej
    r.readAsDataURL(b)
  })
}

export function blobToDataURL(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = rej
    r.readAsDataURL(b)
  })
}

export async function dataURLToBlob(u: string): Promise<Blob> {
  return (await fetch(u)).blob()
}
