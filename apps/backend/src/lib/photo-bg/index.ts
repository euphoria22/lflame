import { uploadFilesWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { revalidateCatalog } from "../brands/admin"

/**
 * Фон первого фото товара как у фотографа (#eaeaea, 3:4). Остальные фото не трогаем.
 * Сервис infra/photobg решает, что делать: оставить, дополнить фоном до 3:4, вырезать товар и поставить на наш фон,
 * обрезать фото на модели до 3:4 или отдать человеку («проверить вручную»).
 * Результат и исходник — в metadata.photo_bg: url — первое фото, которое уже проверено (повторно не обрабатываем),
 * original — исходное фото, если его заменили (можно вернуть).
 */
export type PhotoBgAction = "skip" | "pad" | "cut" | "crop" | "review" | "kept" | "reverted" | "error"
export type PhotoBgMeta = { url: string; action: PhotoBgAction; original?: string | null; reason?: string | null; at: string }
type Row = { id: string; handle: string; title: string; status: string; thumbnail: string | null; metadata: Record<string, unknown> | null; images?: { url: string; rank?: number | null }[] }

export const photoBgEnabled = () => Boolean(process.env.PHOTO_BG_URL)
const serviceUrl = () => (process.env.PHOTO_BG_URL || "").replace(/\/+$/, "")
export const bgMeta = (p: { metadata: Record<string, unknown> | null }) => (p.metadata?.photo_bg ?? null) as PhotoBgMeta | null
export const firstImage = (p: Row) => [...(p.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0]?.url ?? null

const FIELDS = ["id", "handle", "title", "status", "thumbnail", "metadata", "images.url", "images.rank"]

export async function loadProduct(container: MedusaContainer, id: string): Promise<Row | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product", fields: FIELDS, filters: { id } })
  return (data[0] as Row) ?? null
}

export async function loadAll(container: MedusaContainer): Promise<Row[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const rows: Row[] = []
  for (let skip = 0; ; skip += 500) {
    const { data } = await query.graph({ entity: "product", fields: FIELDS, filters: { status: "published" }, pagination: { take: 500, skip, order: { created_at: "DESC" } } })
    rows.push(...(data as Row[]))
    if (data.length < 500) break
  }
  return rows
}

/** Первое фото ещё не проверено (новый товар или фото заменили руками) */
export const needsCheck = (p: Row) => {
  const first = firstImage(p)
  return Boolean(first) && bgMeta(p)?.url !== first
}

async function saveMeta(container: MedusaContainer, p: Row, meta: PhotoBgMeta, images?: string[]) {
  await updateProductsWorkflow(container).run({
    input: {
      products: [{
        id: p.id,
        metadata: { ...(p.metadata ?? {}), photo_bg: meta },
        ...(images ? { images: images.map((url) => ({ url })), thumbnail: images[0] } : {}),
      }],
    },
  })
}

/** Проверить и при необходимости заменить первое фото. force — вырезать фон без проверки (решение менеджера) */
export async function processProduct(container: MedusaContainer, p: Row, opts: { force?: boolean; revalidate?: boolean } = {}): Promise<PhotoBgAction> {
  const first = firstImage(p)
  if (!first || !photoBgEnabled()) return "skip"
  const now = new Date().toISOString()
  try {
    const img = await fetch(first, { signal: AbortSignal.timeout(60_000) })
    if (!img.ok) throw new Error(`фото не скачалось (${img.status})`)
    const res = await fetch(`${serviceUrl()}/process${opts.force ? "?force=1" : ""}`, {
      method: "POST", body: Buffer.from(await img.arrayBuffer()), headers: { "content-type": "application/octet-stream" },
      signal: AbortSignal.timeout(180_000),
    })
    if (!res.ok) throw new Error(`сервис фото ответил ${res.status}`)
    const out = (await res.json()) as { action: PhotoBgAction; image?: string; reason?: string }
    if (!out.image) {
      await saveMeta(container, p, { url: first, action: out.action, reason: out.reason ?? null, original: bgMeta(p)?.original ?? null, at: now })
      return out.action
    }
    const { result } = await uploadFilesWorkflow(container).run({
      input: { files: [{ filename: `${p.handle}-1-fon.jpg`, mimeType: "image/jpeg", content: out.image, access: "public" }] },
    })
    const url = result[0].url
    const rest = [...(p.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).slice(1).map((i) => i.url)
    await saveMeta(container, p, { url, action: out.action, original: first, at: now }, [url, ...rest])
    if (opts.revalidate !== false) await revalidateCatalog(["catalog", `product:${p.handle}`]).catch(() => null)
    return out.action
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Фон фото: ${p.handle}: ${(e as Error).message}`)
    await saveMeta(container, p, { url: first, action: "error", reason: (e as Error).message.slice(0, 300), original: bgMeta(p)?.original ?? null, at: now }).catch(() => null)
    return "error"
  }
}

/** Вернуть исходное первое фото */
export async function revertProduct(container: MedusaContainer, p: Row): Promise<void> {
  const m = bgMeta(p)
  if (!m?.original) return
  const rest = [...(p.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).slice(1).map((i) => i.url)
  await saveMeta(container, p, { url: m.original, action: "reverted", original: null, at: new Date().toISOString() }, [m.original, ...rest])
  await revalidateCatalog(["catalog", `product:${p.handle}`]).catch(() => null)
}

/** «Оставить как есть» для фото из «проверить вручную» */
export async function keepProduct(container: MedusaContainer, p: Row): Promise<void> {
  const first = firstImage(p)
  if (first) await saveMeta(container, p, { url: first, action: "kept", original: bgMeta(p)?.original ?? null, at: new Date().toISOString() })
}

let running = false
/** Все непроверенные первые фото (новые товары, заменённые фото). Один запуск за раз */
export async function processPending(container: MedusaContainer, limit = 400): Promise<{ done: number; changed: number } | null> {
  if (running || !photoBgEnabled()) return null
  running = true
  try {
    const pending = (await loadAll(container)).filter(needsCheck).slice(0, limit)
    const handles: string[] = []
    for (const p of pending) {
      const a = await processProduct(container, p, { revalidate: false })
      if (a === "pad" || a === "cut" || a === "crop") handles.push(p.handle)
    }
    if (handles.length) await revalidateCatalog(["catalog", ...handles.map((h) => `product:${h}`)]).catch(() => null)
    return { done: pending.length, changed: handles.length }
  } finally {
    running = false
  }
}

export const isRunning = () => running
