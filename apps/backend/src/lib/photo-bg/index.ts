import { uploadFilesWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { revalidateCatalog } from "../brands/admin"
import { loadSettings, serviceQuery, type PhotoBgSettings } from "./settings"
import { withoutTexts } from "../product-texts/fields"

/**
 * Фото товаров как у фотографа: фон #eaeaea, 3:4, вещь по центру и стандартного размера.
 * Сервис infra/photobg решает, что делать: оставить, подогнать фон и размер, вырезать вещь и поставить на наш фон,
 * обрезать фото на модели до 3:4 или отдать человеку («проверить вручную»).
 * Результат и исходник — в metadata.photo_bg: url — первое фото, которое уже проверено (повторно не обрабатываем),
 * original — исходное фото, если его заменили (можно вернуть).
 */
// fit — старое правило (вырезание прямоугольником без нейросети), больше не используется: такие фото переделываются
// align — фото фотографа приведено к сетке целиком (фон не вырезан)
export type PhotoBgAction = "skip" | "fit" | "align" | "pad" | "cut" | "crop" | "review" | "kept" | "reverted" | "error"
/**
 * rest — остальные фото (те же правила, без «проверить вручную»): текущий адрес → исходный (null — фото и так было 3:4 или его оставили).
 * Фото, которого нет в rest, ещё не проверено
 */
// manual — фото, которые менеджер поменял или вернул вручную: проверка по кнопке их больше не трогает
export type PhotoBgMeta = { url: string; action: PhotoBgAction; original?: string | null; reason?: string | null; at: string; rest?: Record<string, string | null>; v?: number; manual?: Record<string, true> }

/**
 * Версия правил обработки: сделанные по старым правилам фото переделываются из оригинала (по кнопке в админке).
 * 2 — размер вещи как у фотографа; 3 — фон, размер и 3:4 за раз (с вырезанием прямоугольником без нейросети);
 * 4 — фон меняет только нейросеть; фото фотографа — к сетке целиком, без вырезания фона; один размер для одежды и аксессуаров
 * 5 — остальные фото только 3:4; первое фото с человеком (нашли лицо) — только 3:4, без сетки
 */
export const SIZE_VERSION = 5
const version = (m: PhotoBgMeta) => m.v ?? 1
// Первое фото, изменённое по старым правилам, — заново из оригинала
// Номер правил для товара: версия кода и номер «переделать всё» из настроек (кнопка в админке)
const target = (s: PhotoBgSettings) => SIZE_VERSION * 1000 + s.rev
// Первое фото, обработанное по старым правилам или настройкам, — заново из оригинала
const outdated = (m: PhotoBgMeta | null, s: PhotoBgSettings) => Boolean(m && version(m) < target(s) && !["kept", "reverted", "error", "review"].includes(m.action))
// Остальные фото: по новым правилам (кроме товаров, где менеджер вернул оригинал или оставил как есть)
const restOutdated = (m: PhotoBgMeta | null, s: PhotoBgSettings) => Boolean(m && version(m) < target(s) && !["kept", "reverted", "error"].includes(m.action))
type Row = { id: string; handle: string; title: string; status: string; thumbnail: string | null; metadata: Record<string, unknown> | null; images?: { url: string; rank?: number | null }[]; categories?: { handle: string }[]; brand?: { handle: string } | null }

export const photoBgEnabled = () => Boolean(process.env.PHOTO_BG_URL)
const serviceUrl = () => (process.env.PHOTO_BG_URL || "").replace(/\/+$/, "")
export const bgMeta = (p: { metadata: Record<string, unknown> | null }) => (p.metadata?.photo_bg ?? null) as PhotoBgMeta | null
export const firstImage = (p: Row) => [...(p.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))[0]?.url ?? null

const FIELDS = ["id", "handle", "title", "status", "thumbnail", "metadata", "images.url", "images.rank", "categories.handle", "brand.handle"]

/** Аксессуары в кадре мельче одежды — как у фотографа (шапка не размером с куртку) */
const SMALL = new Set(["golovnye-ubory", "sumki-i-ryukzaki", "aksessuary", "obuv", "nizhnee-bele-i-noski"])
const SMALL_TITLE = /^(шапк|бейсболк|кепк|панам|балаклав|сумк|рюкзак|кошел|бумажник|ремень|шарф|перчат|носк|трусы|боксер|кроссовк|кеды|ботинк)/i
// Обувь проверка по кнопке не трогает: фото остаются оригиналами (ручная замена в админке — можно)
const SHOES_TITLE = /^(кроссовк|кеды|ботинк|туфл|сапог|сандал|слипон|лофер|мокасин|шлепанц|сланц|угги|мюли|сабо|челси|дерби|оксфорд)/i
/** Товар не обрабатываем (настройки: категории и бренды-исключения; обувь узнаём ещё и по названию) */
export const isSkipped = (p: Row, s: PhotoBgSettings) => Boolean(
  p.categories?.some((c) => s.skipCategories.includes(c.handle)) ||
  (p.brand && s.skipBrands.includes(p.brand.handle)) ||
  (s.skipCategories.includes("obuv") && SHOES_TITLE.test(p.title)),
)

/** Изменённые автоматически фото товара-исключения — вернуть оригиналы (кроме изменённых вручную) */
function toRestore(p: Row): string[] | null {
  const m = bgMeta(p)
  if (!m) return null
  const urls = sorted(p)
  const next = urls.map((u, i) => (m.manual?.[u] ? u : i === 0 ? (m.url === u ? m.original ?? u : u) : m.rest?.[u] ?? u))
  return next.some((u, i) => u !== urls[i]) ? next : null
}

const catsOf = (p: Row) => (p.categories ?? []).map((c) => c.handle)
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
export const needsCheck = (p: Row, s: PhotoBgSettings) => {
  const urls = sorted(p)
  if (!urls.length) return false
  // Исключения (обувь и т. п.): только если надо вернуть оригиналы, изменённые раньше
  if (isSkipped(p, s)) return Boolean(toRestore(p))
  const m = bgMeta(p)
  // Ошибка (сервис или хранилище фото были недоступны) — пробуем снова
  return m?.url !== urls[0] || m?.action === "error" || outdated(m, s) || (s.allPhotos && (restOutdated(m, s) || urls.slice(1).some((u) => !(u in (m?.rest ?? {})))))
}

async function saveMeta(container: MedusaContainer, p: Row, meta: PhotoBgMeta, images?: string[]) {
  await updateProductsWorkflow(container).run({
    input: {
      products: [{
        id: p.id,
        metadata: { ...withoutTexts(p.metadata), photo_bg: meta },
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
 * остальные — по тем же правилам. Возвращает, что сделано с первым фото
 */
export async function processProduct(container: MedusaContainer, p: Row, opts: { force?: boolean; revalidate?: boolean; settings?: PhotoBgSettings } = {}): Promise<PhotoBgAction> {
  const st = opts.settings ?? (await loadSettings(container))
  const urls = sorted(p)
  if (!urls.length || !photoBgEnabled()) return "skip"
  // Обувь не обрабатываем: изменённое раньше автоматически возвращаем к оригиналу
  if (isSkipped(p, st)) {
    const next = toRestore(p)
    if (next) {
      const m = bgMeta(p)!
      const first = m.manual?.[urls[0]]
      await saveMeta(container, p, {
        url: next[0], action: first ? m.action : "kept", original: first ? m.original ?? null : null, at: new Date().toISOString(),
        rest: Object.fromEntries(next.slice(1).map((u) => [u, m.manual?.[u] ? m.rest?.[u] ?? null : null])), manual: m.manual, v: target(st),
      }, next)
      if (opts.revalidate !== false) await revalidateCatalog(["catalog", `product:${p.handle}`]).catch(() => null)
    }
    return "skip"
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const now = new Date().toISOString()
  const prev = bgMeta(p)
  const next = [...urls]
  let meta: PhotoBgMeta = { ...(prev ?? { url: urls[0], action: "skip" as PhotoBgAction, at: now }), rest: { ...(prev?.rest ?? {}) } }
  let changed = false
  let action: PhotoBgAction = prev?.url === urls[0] ? prev.action : "skip"

  // Первое фото: фон. Вырезанное по старым правилам размера — заново из оригинала
  const redo = prev?.url === urls[0] && outdated(prev, st)
  // Прошлая попытка с ошибкой (сервис или хранилище были недоступны) — пробуем первое фото снова
  const retry = prev?.url === urls[0] && prev.action === "error"
  if (opts.force || prev?.url !== urls[0] || redo || retry) {
    // Переделка и повтор — из оригинала, если первое фото уже наше (иначе обработали бы обработанное)
    const source = (redo || retry) && prev?.original ? prev.original : urls[0]
    try {
      const out = await callService(source, `?kind=${kindOf(p)}${opts.force ? "&force=1" : ""}${serviceQuery(st, catsOf(p))}`)
      action = out.action
      if (out.image) {
        next[0] = await upload(container, `${p.handle}-1-fon.jpg`, out.image)
        meta = { ...meta, url: next[0], action: out.action, original: source, reason: null, at: now, v: target(st) }
        changed = true
      } else if (source !== urls[0]) {
        // Оригинал больше не требует замены фона — возвращаем его
        next[0] = source
        meta = { ...meta, url: source, action: out.action, reason: out.reason ?? null, original: null, at: now, v: target(st) }
        changed = true
      } else {
        meta = { ...meta, url: urls[0], action: out.action, reason: out.reason ?? null, original: prev?.original ?? null, at: now, v: target(st) }
      }
    } catch (e) {
      logger.warn(`Фон фото: ${p.handle}: ${(e as Error).message}`)
      action = "error"
      meta = { ...meta, url: urls[0], action: "error", reason: (e as Error).message.slice(0, 300), original: prev?.original ?? null, at: now }
    }
  }

  // Остальные фото: те же правила — фон #eaeaea, размер вещи, 3:4 (фото на модели — только 3:4).
  // Сделанные по старым правилам переделываются из оригинала
  const rest = meta.rest!
  const redoRest = restOutdated(prev, st)
  let restFailed = false
  for (let i = 1; i < urls.length; i++) {
    if (meta.manual?.[urls[i]]) continue
    // Только первое фото (настройка): изменённые раньше остальные фото возвращаем к оригиналам
    if (!st.allPhotos) {
      if (rest[urls[i]]) { next[i] = rest[urls[i]]!; delete rest[urls[i]]; rest[next[i]] = null; changed = true }
      continue
    }
    if (urls[i] in rest && !redoRest) continue
    const source = rest[urls[i]] ?? urls[i]
    try {
      const out = await callService(source, `?kind=${kindOf(p)}&rest=1${serviceQuery(st, catsOf(p))}`)
      if (out.image) {
        next[i] = await upload(container, `${p.handle}-${i + 1}-3x4.jpg`, out.image)
        delete rest[urls[i]]
        rest[next[i]] = source
        changed = true
      } else {
        // Оригинал менять не нужно — возвращаем его
        if (source !== urls[i]) { next[i] = source; changed = true }
        delete rest[urls[i]]
        rest[source] = null
      }
    } catch (e) {
      // Не отмечаем проверенным — попробуем в следующий раз
      restFailed = true
      logger.warn(`Фон фото: ${p.handle}, фото ${i + 1}: ${(e as Error).message}`)
    }
  }
  if (!restFailed && meta.action !== "error" && !["kept", "reverted"].includes(meta.action)) meta.v = target(st)
  // В rest — только фото, которые сейчас у товара
  const keep = new Set(next.slice(1))
  meta.rest = Object.fromEntries(Object.entries(rest).filter(([u]) => keep.has(u)))

  await saveMeta(container, p, meta, changed ? next : undefined)
  if (changed && opts.revalidate !== false) await revalidateCatalog(["catalog", `product:${p.handle}`]).catch(() => null)
  return action
}

/** Фото товара для ручной замены фона: текущий адрес и исходный, если фото меняли */
export function productPhotos(p: Row): { index: number; url: string; original: string | null; manual: boolean }[] {
  const m = bgMeta(p)
  return sorted(p).map((url, index) => ({
    index, url,
    original: index === 0 ? (m?.url === url ? m.original ?? null : null) : m?.rest?.[url] ?? null,
    manual: Boolean(m?.manual?.[url]),
  }))
}

/** Решение менеджера: заменить фон одного фото нейросетью (из исходного фото, без проверок «сливается ли с фоном») */
export async function forcePhoto(container: MedusaContainer, p: Row, index: number): Promise<PhotoBgAction> {
  const photos = productPhotos(p)
  const ph = photos[index]
  if (!ph) throw new Error("Фото не найдено")
  const prev = bgMeta(p)
  const now = new Date().toISOString()
  const urls = photos.map((x) => x.url)
  const source = ph.original ?? ph.url
  const st = await loadSettings(container)
  const out = await callService(source, `?kind=${kindOf(p)}&force=1${serviceQuery(st, catsOf(p))}`)
  if (!out.image) return out.action
  const next = [...urls]
  next[index] = await upload(container, `${p.handle}-${index + 1}-fon.jpg`, out.image)
  const meta: PhotoBgMeta = { ...(prev ?? { url: urls[0], action: "skip", at: now }), rest: { ...(prev?.rest ?? {}) }, manual: { ...(prev?.manual ?? {}) } }
  delete meta.manual![ph.url]
  meta.manual![next[index]] = true
  if (index === 0) Object.assign(meta, { url: next[0], action: "cut", original: source, reason: null, at: now, v: target(st) })
  else { delete meta.rest![ph.url]; meta.rest![next[index]] = source }
  await saveMeta(container, p, meta, next)
  await revalidateCatalog(["catalog", `product:${p.handle}`]).catch(() => null)
  return "cut"
}

/** Вернуть оригинал одного фото; проверка по кнопке его больше не трогает */
export async function revertPhoto(container: MedusaContainer, p: Row, index: number): Promise<void> {
  const ph = productPhotos(p)[index]
  if (!ph?.original) return
  const prev = bgMeta(p)!
  const next = productPhotos(p).map((x) => x.url)
  next[index] = ph.original
  const meta: PhotoBgMeta = { ...prev, rest: { ...(prev.rest ?? {}) }, manual: { ...(prev.manual ?? {}) } }
  delete meta.manual![ph.url]
  meta.manual![ph.original] = true
  if (index === 0) Object.assign(meta, { url: ph.original, action: "kept", original: null, at: new Date().toISOString() })
  else { delete meta.rest![ph.url]; meta.rest![ph.original] = null }
  await saveMeta(container, p, meta, next)
  await revalidateCatalog(["catalog", `product:${p.handle}`]).catch(() => null)
}

/** Поиск товаров для ручной замены фона: по названию или адресу */
export async function searchProducts(container: MedusaContainer, q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return (await loadAll(container))
    .filter((p) => words.every((w) => `${p.title} ${p.handle}`.toLowerCase().includes(w)))
    .slice(0, 10)
    .map((p) => ({ id: p.id, title: p.title, handle: p.handle, photos: productPhotos(p) }))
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
    const st = await loadSettings(container)
    const pending = (await loadAll(container)).filter((p) => needsCheck(p, st)).slice(0, limit)
    const handles: string[] = []
    for (const p of pending) {
      const before = sorted(p).join()
      await processProduct(container, p, { revalidate: false, settings: st })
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
