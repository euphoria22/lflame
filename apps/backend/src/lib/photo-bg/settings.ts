import { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

/**
 * Настройки обработки фото — меняются в админке («Фон фото» → «Настройки»), хранятся в metadata магазина (photo_bg_settings).
 * rev — номер «переделать всё»: при его увеличении все фото (кроме изменённых вручную) заново обрабатываются из оригиналов.
 */
export type PhotoBgSettings = {
  /** Цвет фона фотографа, без # */
  bg: string
  /** Размер вещи в кадре: доля ширины и высоты кадра 3:4 */
  width: number
  height: number
  /** Фото фотографа (фон почти как наш): привести к сетке целиком, фон не вырезая */
  align: boolean
  /** Однотонный фон другого цвета: заменить нейросетью */
  cut: boolean
  /** Фото на модели / в интерьере: обрезать до 3:4 */
  crop: boolean
  /** Обрабатывать все фото товара, а не только первое */
  allPhotos: boolean
  /** Не трогать товары этих категорий и брендов (фото остаются оригиналами) */
  skipCategories: string[]
  skipBrands: string[]
  /** Свой размер вещи для категорий: handle категории → доли ширины и высоты (что не задано — общий размер) */
  sizes: Record<string, { width?: number; height?: number }>
  rev: number
}

export const DEFAULT_SETTINGS: PhotoBgSettings = {
  bg: "eaeaea", width: 0.76, height: 0.68, align: true, cut: true, crop: true, allPhotos: true,
  skipCategories: ["obuv"], skipBrands: [], sizes: {}, rev: 0,
}

const clamp = (n: unknown, lo: number, hi: number, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d)
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : [])

function sizesOf(raw: unknown): PhotoBgSettings["sizes"] {
  if (!raw || typeof raw !== "object") return {}
  const out: PhotoBgSettings["sizes"] = {}
  for (const [k, v] of Object.entries(raw as Record<string, { width?: unknown; height?: unknown }>).slice(0, 200)) {
    if (!/^[a-z0-9-]{1,80}$/.test(k) || !v || typeof v !== "object") continue
    const width = typeof v.width === "number" && Number.isFinite(v.width) ? Math.min(0.95, Math.max(0.3, v.width)) : undefined
    const height = typeof v.height === "number" && Number.isFinite(v.height) ? Math.min(0.95, Math.max(0.3, v.height)) : undefined
    if (width !== undefined || height !== undefined) out[k] = { ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}) }
  }
  return out
}

export function normalize(raw: Partial<PhotoBgSettings> | null | undefined): PhotoBgSettings {
  const r = { ...(raw ?? {}) }
  // Прежний размер по умолчанию (80% × 72%) — заменяем на «как у фотографа» (76% × 68%), выбранный вместо него
  if (r.width === 0.8 && r.height === 0.72) { r.width = DEFAULT_SETTINGS.width; r.height = DEFAULT_SETTINGS.height }
  const bg = typeof r.bg === "string" && /^#?[0-9a-f]{6}$/i.test(r.bg) ? r.bg.replace("#", "").toLowerCase() : DEFAULT_SETTINGS.bg
  return {
    bg,
    width: clamp(r.width, 0.4, 0.95, DEFAULT_SETTINGS.width),
    height: clamp(r.height, 0.4, 0.95, DEFAULT_SETTINGS.height),
    align: r.align ?? DEFAULT_SETTINGS.align,
    cut: r.cut ?? DEFAULT_SETTINGS.cut,
    crop: r.crop ?? DEFAULT_SETTINGS.crop,
    allPhotos: r.allPhotos ?? DEFAULT_SETTINGS.allPhotos,
    skipCategories: r.skipCategories ? list(r.skipCategories) : DEFAULT_SETTINGS.skipCategories,
    skipBrands: list(r.skipBrands),
    sizes: sizesOf(r.sizes),
    rev: clamp(r.rev, 0, 1e6, 0),
  }
}

async function storeRow(container: MedusaContainer) {
  const [s] = (await container.resolve(Modules.STORE).listStores({}, { take: 1 })) as { id: string; metadata?: Record<string, unknown> | null }[]
  return s
}

export async function loadSettings(container: MedusaContainer): Promise<PhotoBgSettings> {
  const s = await storeRow(container)
  return normalize(s?.metadata?.photo_bg_settings as Partial<PhotoBgSettings> | undefined)
}

export async function saveSettings(container: MedusaContainer, patch: Partial<PhotoBgSettings>, bumpRev = false): Promise<PhotoBgSettings> {
  const s = await storeRow(container)
  const cur = normalize(s?.metadata?.photo_bg_settings as Partial<PhotoBgSettings> | undefined)
  const next = normalize({ ...cur, ...patch, rev: bumpRev ? cur.rev + 1 : cur.rev })
  await container.resolve(Modules.STORE).updateStores(s.id, { metadata: { ...(s.metadata ?? {}), photo_bg_settings: next } })
  return next
}

/** Размер вещи для товара: первая из его категорий со своим размером, иначе общий */
export function sizeFor(s: PhotoBgSettings, categories: string[] = []): { width: number; height: number } {
  for (const c of categories) {
    const o = s.sizes[c]
    if (o) return { width: o.width ?? s.width, height: o.height ?? s.height }
  }
  return { width: s.width, height: s.height }
}

/** Параметры для сервиса обработки фото (размер — с учётом категорий товара) */
export const serviceQuery = (s: PhotoBgSettings, categories: string[] = []) => {
  const { width, height } = sizeFor(s, categories)
  return `&bg=${s.bg}&w=${width}&h=${height}&align=${s.align ? 1 : 0}&cut=${s.cut ? 1 : 0}&crop=${s.crop ? 1 : 0}`
}
