import { db } from '../db'
import { blobToDataURL, dataURLToBlob } from './image'

const TABLES = ['entries', 'workouts', 'weights', 'health', 'saved', 'kv'] as const

export async function exportBackup(): Promise<Blob> {
  const out: any = { app: 'plate', version: 1, exportedAt: new Date().toISOString(), tables: {} }
  for (const t of TABLES) {
    const rows = await (db as any)[t].toArray()
    out.tables[t] = await Promise.all(
      rows.map(async (r: any) => (r.photo instanceof Blob ? { ...r, photo: await blobToDataURL(r.photo) } : r)),
    )
  }
  return new Blob([JSON.stringify(out)], { type: 'application/json' })
}

export async function importBackup(file: Blob) {
  const j = JSON.parse(await file.text())
  if (j.app !== 'plate' || !j.tables) throw new Error('This isn’t a Plate backup file.')
  await db.transaction('rw', TABLES.map((t) => (db as any)[t]), async () => {
    for (const t of TABLES) {
      const table = (db as any)[t]
      await table.clear()
      const rows = await Promise.all(
        (j.tables[t] || []).map(async (r: any) =>
          typeof r.photo === 'string' && r.photo.startsWith('data:') ? { ...r, photo: await dataURLToBlob(r.photo) } : r,
        ),
      )
      await table.bulkPut(rows)
    }
  })
}

export async function shareOrDownload(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: blob.type })
  const nav: any = navigator
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: filename })
      return
    } catch (e: any) {
      if (e?.name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export async function eraseAll() {
  await db.delete()
  try {
    localStorage.clear()
  } catch {}
}
