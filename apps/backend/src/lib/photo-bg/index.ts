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
/**
 * rest — остальные фото (только пропорция 3:4): текущий адрес → исходный (null — фото и так было 3:4 или его оставили).
 * Фото, которого нет в rest, ещё не проверено
 */
export type PhotoBgMeta = { url: string; action: PhotoBgAction; original?: string | null; reason?: string | null; at: string; rest?: Record<string, string | null>; v?: number }

/**
 * Версия правил обработки первого фото: сделанные по старым правилам переделываются из оригинала.
 * 2 — размер вещи в кадре как у фотографа (вырезанные фото), 3 — дополненные до 3:4 без полос по бокам
 */
export const SIZE_VERSION = 3
const outdated = (m: PhotoBgMeta | null) => Boolean(m && m.original && (
  (m.action === "cut" && (m.v ?? 1) < 2) || (m.action === "pad" && (m.v ?? 1) < 3)
))
type Row = { id: string; handle: string; title: string; status: string; thumbnail: string | null; metadata: Record<string, unknown> | null; images?: { url: string; rank?: number | null }[]; categories?: { handle: string }[] }

export const photoBgEnabled = () => Boolean(process.env.PHOTO_BG_URL)
const serviceUrl = () => (process.env.PHOTO_BG_URL || "").replace(/\/+$/, "")
export const bgMeta = (p: { metadata: Record<string, unknown> | null }) => (p.metadata?.photo_bg ?? null) as PhotoBgMeta | null
export const firstImage = (p: Row) => [...(p.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0]?.url ?? null

const FIELDS = ["id", "handle", "title", "status", "thumbnail", "metadata", "images.url", "images.rank", "categories.handle"]

/** Аксессуары в кадре мельче одежды — как у фотографа (шапка не размером с куртку) */
const SMALL = new Set(["golovnye-ubory", "sumki-i-ryukzaki", "aksessuary", "obuv", "nizhnee-bele-i-noski"])
const SMALL_TITLE = /^(шапк|бейсболк|кепк|панам|балаклав|сумк|рюкзак|кошел|бумажник|ремень|шарф|перчат|носк|трусы|боксер|кроссовк|кеды|ботинк)/i
const kindOf = (p: Row) => (p.categories?.some((c) => SMALL.has(c.handle)) || SMALL_TITLE.test(p.title) ? "small" : "clothes")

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

const sorted = (p: Row) => [...(p.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map((i) => i.url)

/** Есть непроверенные фото: новый товар, первое фото заменили руками или добавили новые */
export const needsCheck = (p: Row) => {
  const urls = sorted(p)
  if (!urls.length) return false
  const m = bgMeta(p)
  // Ошибка (сервис или хранилище фото были недоступны) — пробуем снова
  return m?.url !== urls[0] || m?.action === "error" || outdated(m) || urls.slice(1).some((u) => !(u in (m?.rest ?? {})))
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

/** Понятная причина сетевой ошибки: «fetch failed» сам по себе ничего не говорит */
const why = (e: unknown) => {
  const c = (e as { cause?: { code?: string; message?: string } }).cause
  return c?.code || c?.message || (e as Error).message
}

/** Отвечает ли сервис фото (infra/photobg) */
export async function serviceOk(): Promise<string | null> {
  if (!photoBgEnabled()) return "не подключён (PHOTO_BG_URL)"
  try {
    const r = await fetch(`${serviceUrl()}/health`, { signal: AbortSignal.timeout(5000) })
    return r.ok ? null : `отвечает ${r.status}`
  } catch (e) {
    return `не отвечает (${why(e)})`
  }
}

async function callService(url: string, query: string): Promise<{ action: PhotoBgAction; image?: string; reason?: string }> {
  let body: ArrayBuffer
  try {
    const img = await fetch(url, { signal: AbortSignal.timeout(60_000) })
    if (!img.ok) throw new Error(`ответ ${img.status}`)
    body = await img.arrayBuffer()
  } catch (e) {
    throw new Error(`фото не скачалось с ${new URL(url).host}: ${why(e)}`)
  }
  let res: Response
  try {
    res = await fetch(`${serviceUrl()}/process${query}`, {
      method: "POST", body, headers: { "content-type": "application/octet-stream" }, signal: AbortSignal.timeout(180_000),
    })
  } catch (e) {
    throw new Error(`сервис фото не отвечает: ${why(e)}`)
  }
  if (!res.ok) throw new Error(`сервис фото ответил ${res.status}`)
  return (await res.json()) as { action: PhotoBgAction; image?: string; reason?: string }
}

async function upload(container: MedusaContainer, name: string, base64: string): Promise<string> {
  const { result } = await uploadFilesWorkflow(container).run({
    input: { files: [{ filename: name, mimeType: "image/jpeg", content: base64, access: "public" }] },
  })
  return result[0].url
}

/**
 * Проверить фото товара. Первое — фон как у фотографа (force — вырезать фон без проверки, решение менеджера),
 * остальные — только пропорция 3:4. Возвращает, что сделано с первым фото
 */
export async function processProduct(container: MedusaContainer, p: Row, opts: { force?: boolean; revalidate?: boolean } = {}): Promise<PhotoBgAction> {
  const urls = sorted(p)
  if (!urls.length || !photoBgEnabled()) return "skip"
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const now = new Date().toISOString()
  const prev = bgMeta(p)
  const next = [...urls]
  let meta: PhotoBgMeta = { ...(prev ?? { url: urls[0], action: "skip" as PhotoBgAction, at: now }), rest: { ...(prev?.rest ?? {}) } }
  let changed = false
  let action: PhotoBgAction = prev?.url === urls[0] ? prev.action : "skip"

  // Первое фото: фон. Вырезанное по старым правилам размера — заново из оригинала
  const redo = prev?.url === urls[0] && outdated(prev)
  // Прошлая попытка с ошибкой (сервис или хранилище были недоступны) — пробуем первое фото снова
  const retry = prev?.url === urls[0] && prev.action === "error"
  if (opts.force || prev?.url !== urls[0] || redo || retry) {
    const source = redo ? prev!.original! : urls[0]
    try {
      const out = await callService(source, `?kind=${kindOf(p)}${opts.force ? "&force=1" : ""}`)
      action = out.action
      if (out.image) {
        next[0] = await upload(container, `${p.handle}-1-fon.jpg`, out.image)
        meta = { ...meta, url: next[0], action: out.action, original: source, reason: null, at: now, v: SIZE_VERSION }
        changed = true
      } else if (redo) {
        // Оригинал больше не требует замены фона — возвращаем его
        next[0] = source
        meta = { ...meta, url: source, action: out.action, reason: out.reason ?? null, original: null, at: now, v: SIZE_VERSION }
        changed = true
      } else {
        meta = { ...meta, url: urls[0], action: out.action, reason: out.reason ?? null, original: prev?.original ?? null, at: now, v: SIZE_VERSION }
      }
    } catch (e) {
      logger.warn(`Фон фото: ${p.handle}: ${(e as Error).message}`)
      action = "error"
      meta = { ...meta, url: urls[0], action: "error", reason: (e as Error).message.slice(0, 300), original: prev?.original ?? null, at: now }
    }
  }

  // Остальные фото: только пропорция 3:4
  const rest = meta.rest!
  for (let i = 1; i < urls.length; i++) {
    if (urls[i] in rest) continue
    try {
      const out = await callService(urls[i], "?mode=ratio")
      if (out.image) {
        next[i] = await upload(container, `${p.handle}-${i + 1}-3x4.jpg`, out.image)
        rest[next[i]] = urls[i]
        changed = true
      } else rest[urls[i]] = null
    } catch (e) {
      // Не отмечаем проверенным — попробуем в следующий раз
      logger.warn(`Фон фото: ${p.handle}, фото ${i + 1}: ${(e as Error).message}`)
    }
  }
  // В rest — только фото, которые сейчас у товара
  const keep = new Set(next.slice(1))
  meta.rest = Object.fromEntries(Object.entries(rest).filter(([u]) => keep.has(u)))

  await saveMeta(container, p, meta, changed ? next : undefined)
  if (changed && opts.revalidate !== false) await revalidateCatalog(["catalog", `product:${p.handle}`]).catch(() => null)
  return action
}

/** Вернуть исходные фото (первое и обрезанные остальные). Больше этот товар не трогаем */
export async function revertProduct(container: MedusaContainer, p: Row): Promise<void> {
  const m = bgMeta(p)
  if (!m) return
  const urls = sorted(p)
  const next = urls.map((u, i) => (i === 0 ? m.original ?? u : m.rest?.[u] ?? u))
  if (next.every((u, i) => u === urls[i])) return
  await saveMeta(container, p, {
    url: next[0], action: "reverted", original: null, at: new Date().toISOString(),
    rest: Object.fromEntries(next.slice(1).map((u) => [u, null])),
  }, next)
  await revalidateCatalog(["catalog", `product:${p.handle}`]).catch(() => null)
}

/** «Оставить как есть» для фото из «проверить вручную» */
export async function keepProduct(container: MedusaContainer, p: Row): Promise<void> {
  const m = bgMeta(p)
  const first = firstImage(p)
  if (first) await saveMeta(container, p, { url: first, action: "kept", original: m?.original ?? null, at: new Date().toISOString(), rest: m?.rest ?? {} })
}

let running = false
/** Все непроверенные первые фото (новые товары, заменённые фото). Один запуск за раз */
export async function processPending(container: MedusaContainer, limit = 400): Promise<{ done: number; changed: number } | null> {
  if (running || !photoBgEnabled()) return null
  // Сервис недоступен — не трогаем товары (иначе весь каталог уйдёт в ошибки), попробуем через час
  const down = await serviceOk()
  if (down) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Фон фото: сервис ${down} — проверка отложена`)
    return null
  }
  running = true
  try {
    const pending = (await loadAll(container)).filter(needsCheck).slice(0, limit)
    const handles: string[] = []
    for (const p of pending) {
      const before = sorted(p).join()
      await processProduct(container, p, { revalidate: false })
      const after = await loadProduct(container, p.id)
      if (after && sorted(after).join() !== before) handles.push(p.handle)
    }
    if (handles.length) await revalidateCatalog(["catalog", ...handles.map((h) => `product:${h}`)]).catch(() => null)
    return { done: pending.length, changed: handles.length }
  } finally {
    running = false
  }
}

export const isRunning = () => running
