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
  rev: number
}

export const DEFAULT_SETTINGS: PhotoBgSettings = {
  bg: "eaeaea", width: 0.8, height: 0.72, align: true, cut: true, crop: true, allPhotos: true,
  skipCategories: ["obuv"], skipBrands: [], rev: 0,
}

const clamp = (n: unknown, lo: number, hi: number, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d)
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : [])

export function normalize(raw: Partial<PhotoBgSettings> | null | undefined): PhotoBgSettings {
  const r = raw ?? {}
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

/** Параметры для сервиса обработки фото */
export const serviceQuery = (s: PhotoBgSettings) =>
  `&bg=${s.bg}&w=${s.width}&h=${s.height}&align=${s.align ? 1 : 0}&cut=${s.cut ? 1 : 0}&crop=${s.crop ? 1 : 0}`
