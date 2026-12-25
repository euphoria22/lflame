import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, getVariantAvailability } from "@medusajs/framework/utils"
import { sortSizes } from "./sizes"
import { modelKeys } from "./model-key"
import { Subtype, subtypeOf } from "./subtypes"
import { salesByMoyskladId, salesUnitsByMoyskladId } from "../moysklad/sales"
import { realGtin } from "./gtin"
import { isPreorderVariant, wholePreorder } from "./preorder"

/**
 * Данные каталога для витрины (ТЗ, п. 6.2, 6.3).
 * Витрина кэширует их и сама фильтрует: при 1–10 тыс. товаров это быстрее и проще
 * отдельного поискового движка, а кэш сбрасывается по событию (п. 7.1).
 */

/** name_ru — как бренд пишут по-русски («Стон Айленд, Стоун Айленд»): для поиска по сайту и текстов страниц */
export type CatalogBrandRef = { handle: string; name: string; name_ru?: string | null }
export type CatalogCategoryRef = { handle: string; name: string }

export type CatalogItem = {
  id: string
  handle: string
  title: string
  brand: CatalogBrandRef | null
  category: CatalogCategoryRef | null
  /** Подраздел большого раздела по названию товара: «Футболки» / «Лонгсливы», «Худи» / «Свитшоты»… (lib/catalog/subtypes.ts) */
  subtype: Subtype | null
  gender: string
  color: string | null
  color_name: string | null
  thumbnail: string | null
  /** Второе фото для смены при наведении */
  hover_image: string | null
  /** Минимальная цена среди размеров в наличии (или среди всех, если нет в наличии), ₽ */
  price: number
  /** Зачёркнутая цена для этой же позиции, ₽ */
  compare_at: number | null
  /** preorder — этот размер под предзаказ (если предзаказ отмечен не на все размеры) */
  sizes: { size: string; in_stock: boolean; variant_id: string; preorder?: boolean }[]
  in_stock: boolean
  /**
   * Предзаказ: товар в пути, остаток внесён в МС (пометка на витрине, флажок в админке).
   * Карточка целиком — все размеры в наличии под предзаказ; часть размеров — см. sizes[].preorder и preorder_sizes
   */
  preorder: boolean
  /** Размеры под предзаказ (названия), если предзаказ отмечен не на всю карточку; иначе пусто */
  preorder_sizes: string[]
  /** Последнее изменение карточки (lastmod в карте сайта) */
  updated_at?: string
  /** Ожидаемая дата поступления предзаказа, ГГГГ-ММ-ДД */
  preorder_date: string | null
  /** Для сортировки «Популярные»: продажи за 60 дней (магазин + сайт), фото, описание, закрепление */
  sales: number
  /**
   * Остаток для сортировки, 0…1 (логарифм: 1 — от 40 штук). Смесь остатка товара и всей модели (все цвета):
   * много пришло — товар поднимаем. Точное число витрине не отдаём
   */
  stock_level: number
  /** Точный остаток товара и модели, шт. — только внутри сервера (Telegram), из ответа витрине убирается */
  stock_units?: number
  model_units?: number
  /** Только внутри сервера: товар МойСклад, продано за SALES_DAYS дней (сайт и розница, штук) */
  external_id?: string | null
  sales_units?: number
  /** Модель без цвета (для разведения цветов одной модели в листинге) */
  model?: string
  /** Утеплённость (заполняется вручную в админке): warm, demi, light */
  warmth?: string | null
  /** Умная сортировка: балл карточки и признак «мало показов» (для квоты) — добавляются в ответе витрине */
  score?: number
  low_stats?: boolean
  images_count: number
  has_description: boolean
  pinned: boolean
  /** Флажок «Новинка» в админке: товар в новинках независимо от даты */
  new_manual: boolean
  /** Пришёл с первой загрузкой каталога (запуск сайта) — не новинка, если не отмечен вручную */
  initial_import: boolean
  /** Outlet: вещь с небольшим дефектом (флажок в админке) и описание дефекта */
  outlet: boolean
  outlet_note: string | null
  /** Outlet-карточка скопирована с обычной (handle обычной) — ссылки «Есть без дефекта» / «Есть с дефектом» */
  outlet_of?: string | null
  /** Скидка программы лояльности не действует */
  no_loyalty: boolean
  created_at: string
  /** Путь на старом сайте (для 301, ТЗ, п. 7.14) */
  old_path: string | null
}

export type CatalogVariant = {
  id: string
  size: string
  sku: string | null
  price: number
  compare_at: number | null
  /** Доступно к заказу (не больше 10, точное число витрине не нужно) */
  available: number
  /** Размер под предзаказ */
  preorder?: boolean
  /** Штрихкод производителя — для разметки; внутренние коды сюда не попадают (lib/catalog/gtin.ts) */
  gtin?: string | null
}

export type CatalogProduct = CatalogItem & {
  description: string | null
  images: string[]
  variants: CatalogVariant[]
  brand_description: string | null
  specs: string | null
  /** Свои SEO-заголовок и описание из админки (массовое редактирование, ТЗ, п. 9.7); пусто — по шаблону п. 7.5 */
  seo_title?: string | null
  seo_description?: string | null
  status: "published" | "draft"
  discontinued: boolean
  updated_at: string
}

type Row = {
  id: string
  handle: string
  title: string
  external_id?: string | null
  description?: string | null
  status: string
  thumbnail?: string | null
  created_at: string | Date
  updated_at: string | Date
  metadata?: Record<string, unknown> | null
  discountable?: boolean | null
  images?: { url: string; rank?: number }[]
  categories?: { handle: string; name: string }[]
  brand?: { handle: string; name: string; name_ru?: string | null; description?: string | null; is_active?: boolean } | null
  sales_channels?: { id: string }[]
  variants?: {
    id: string
    title: string
    sku?: string | null
    barcode?: string | null
    variant_rank?: number | null
    metadata?: Record<string, unknown> | null
    prices?: { amount: number; currency_code: string }[]
  }[]
}

const FIELDS = [
  "id", "handle", "title", "description", "status", "thumbnail", "created_at", "updated_at", "metadata", "external_id", "discountable",
  "images.url", "images.rank",
  "categories.handle", "categories.name",
  "brand.handle", "brand.name", "brand.name_ru", "brand.is_active",
  "sales_channels.id",
  "variants.id", "variants.title", "variants.sku", "variants.barcode", "variants.variant_rank", "variants.metadata",
  "variants.prices.amount", "variants.prices.currency_code",
]

function resolveQuery(container: MedusaContainer) {
  return container.resolve(ContainerRegistrationKeys.QUERY)
}

async function availability(
  container: MedusaContainer,
  variantIds: string[],
  salesChannelId: string
): Promise<Map<string, number>> {
  const query = resolveQuery(container)
  const map = new Map<string, number>()
  for (let i = 0; i < variantIds.length; i += 1000) {
    const res = await getVariantAvailability(query, {
      variant_ids: variantIds.slice(i, i + 1000),
      sales_channel_id: salesChannelId,
    })
    for (const [id, v] of Object.entries(res)) {
      map.set(id, Math.max(0, v.availability ?? 0))
    }
  }
  return map
}

function rub(prices: { amount: number; currency_code: string }[] | undefined): number {
  return Number(prices?.find((p) => p.currency_code === "rub")?.amount ?? 0)
}

function toVariants(row: Row, stock: Map<string, number>): CatalogVariant[] {
  const variants = (row.variants ?? []).map((v) => ({
    id: v.id,
    size: v.title,
    sku: v.sku ?? null,
    rank: v.variant_rank ?? 0,
    price: rub(v.prices),
    compare_at: (v.metadata?.compare_at_price as number | null | undefined) ?? null,
    available: Math.min(10, stock.get(v.id) ?? 0),
    preorder: isPreorderVariant(row.metadata, v.id),
    gtin: realGtin(v.barcode),
  }))
  const order = sortSizes(variants.map((v) => v.size))
  return variants
    .sort((a, b) => a.rank - b.rank || order.indexOf(a.size) - order.indexOf(b.size))
    .map(({ rank: _rank, ...v }) => v)
}

function toItem(row: Row, variants: CatalogVariant[], start: number, sales = 0, units = 0, salesUnits = 0): CatalogItem {
  const images = [...(row.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map((i) => i.url)
  const inStock = variants.filter((v) => v.available > 0)
  const pool = (inStock.length ? inStock : variants).filter((v) => v.price > 0)
  const cheapest = pool.reduce<CatalogVariant | null>((min, v) => (!min || v.price < min.price ? v : min), null)
  const meta = row.metadata ?? {}
  const whole = wholePreorder(meta, variants.map((v) => ({ id: v.id, in_stock: v.available > 0 })))
  return {
    id: row.id,
    handle: row.handle,
    title: row.title,
    // Скрытый в админке бренд не показывается на сайте (товары остаются)
    brand: row.brand && row.brand.is_active !== false ? { handle: row.brand.handle, name: row.brand.name, name_ru: row.brand.name_ru ?? null } : null,
    category: row.categories?.[0] ? { handle: row.categories[0].handle, name: row.categories[0].name } : null,
    subtype: subtypeOf(row.categories?.[0]?.handle, row.title),
    gender: (meta.gender as string) ?? "men",
    color: (meta.color as string | null) ?? null,
    color_name: (meta.color_name as string | null) ?? null,
    thumbnail: row.thumbnail ?? images[0] ?? null,
    hover_image: images[1] ?? null,
    price: cheapest?.price ?? 0,
    compare_at: cheapest?.compare_at && cheapest.compare_at > cheapest.price ? cheapest.compare_at : null,
    sizes: variants.map((v) => ({ size: v.size, in_stock: v.available > 0, variant_id: v.id, ...(v.preorder ? { preorder: true } : {}) })),
    in_stock: inStock.length > 0,
    preorder: whole,
    preorder_sizes: meta.preorder && !whole ? variants.filter((v) => v.preorder).map((v) => v.size) : [],
    preorder_date: meta.preorder && typeof meta.preorder_date === "string" ? meta.preorder_date : null,
    sales,
    stock_level: 0,
    stock_units: units,
    external_id: row.external_id ?? null,
    sales_units: salesUnits,
    warmth: typeof meta.warmth === "string" && ["warm", "demi", "light"].includes(meta.warmth) ? meta.warmth : null,
    images_count: images.length,
    has_description: Boolean(row.description && row.description.trim() && !/^Оригинальный товар/i.test(row.description.trim())),
    pinned: meta.pinned === true,
    new_manual: meta.is_new === true,
    initial_import: new Date(row.created_at).getTime() < start + INITIAL_IMPORT_WINDOW,
    outlet: Boolean(meta.outlet),
    outlet_note: meta.outlet && typeof meta.outlet_note === "string" ? meta.outlet_note : null,
    outlet_of: meta.outlet && typeof meta.outlet_of === "string" ? meta.outlet_of : null,
    // «Без скидок вообще» (поле Medusa «Скидки» выключено) — Club тоже не действует
    no_loyalty: Boolean(meta.no_loyalty) || row.discountable === false,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
    old_path: oldPath(meta.old_site_url),
  }
}

function oldPath(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null
  try {
    return new URL(url).pathname.replace(/\/+$/, "") || null
  } catch {
    return null
  }
}

/** Остаток вариантов в канале «Интернет-магазин» (для «Сообщить о поступлении»). */
export async function variantStock(container: MedusaContainer, variantIds: string[]): Promise<Map<string, number>> {
  return availability(container, variantIds, await salesChannelId(container))
}

async function salesChannelId(container: MedusaContainer): Promise<string> {
  const { data } = await resolveQuery(container).graph({ entity: "store", fields: ["default_sales_channel_id"] })
  return data[0]?.default_sales_channel_id as string
}

/** Первая загрузка каталога длится не дольше суток: всё, что создано в эти сутки, — стартовый ассортимент. */
const INITIAL_IMPORT_WINDOW = 24 * 3600 * 1000
let catalogStartCache: number | null = null

/** Когда на сайте появился первый товар (начало первой загрузки из МойСклад). */
async function catalogStart(container: MedusaContainer): Promise<number> {
  if (catalogStartCache !== null) return catalogStartCache
  const { data } = await resolveQuery(container).graph({
    entity: "product", fields: ["created_at"], pagination: { take: 1, order: { created_at: "ASC" } },
  })
  const first = data[0] ? new Date((data[0] as { created_at: string | Date }).created_at).getTime() : Date.now()
  catalogStartCache = first
  return first
}

/** Все опубликованные товары канала «Интернет-магазин» в лёгком виде для листингов. */
export async function loadCatalogItems(container: MedusaContainer): Promise<CatalogItem[]> {
  const query = resolveQuery(container)
  const channel = await salesChannelId(container)
  const rows: Row[] = []
  const take = 500
  for (let skip = 0; ; skip += take) {
    const { data } = await query.graph({
      entity: "product",
      fields: FIELDS,
      filters: { status: "published" },
      pagination: { take, skip, order: { created_at: "DESC" } },
    })
    rows.push(...(data as Row[]))
    if (data.length < take) break
  }
  const visible = rows.filter((r) => r.sales_channels?.some((s) => s.id === channel))
  const stock = await availability(container, visible.flatMap((r) => (r.variants ?? []).map((v) => v.id)), channel)
  const [start, sales, plain] = await Promise.all([catalogStart(container), salesByMoyskladId(container), salesUnitsByMoyskladId(container)])
  const units = (r: Row) => (r.variants ?? []).reduce((sum, v) => sum + (stock.get(v.id) ?? 0), 0)
  const items = visible.map((r) => toItem(r, toVariants(r, stock), start, sales.get(r.external_id ?? "") ?? 0, units(r), plain.get(r.external_id ?? "") ?? 0)).filter((i) => i.price > 0)
  // Остаток модели — все цвета вместе: «пришло 40 свитшотов одной модели»
  const keys = modelKeys(items)
  const byModel = new Map<string, number>()
  for (const i of items) byModel.set(keys.get(i.id)!, (byModel.get(keys.get(i.id)!) ?? 0) + (i.stock_units ?? 0))
  for (const i of items) {
    i.model = keys.get(i.id)!
    i.model_units = byModel.get(i.model) ?? 0
    i.stock_level = stockLevel(i.stock_units ?? 0, i.model_units)
  }
  return items
}

/** Остаток в шкалу 0…1: 1 шт. — 0.19, 10 — 0.65, 40 и больше — 1; округление до 0.1 (точное число наружу не уходит) */
export function stockLevel(units: number, modelUnits: number): number {
  const f = (n: number) => Math.min(1, Math.log1p(Math.max(0, n)) / Math.log1p(40))
  return Math.round((0.6 * f(units) + 0.4 * f(modelUnits)) * 10) / 10
}

/**
 * Один товар по адресу. Снятые с продажи возвращаются с discontinued=true,
 * чтобы витрина сделала 301 (ТЗ, п. 7.6). Неопубликованные без пометки — null (404).
 */
export async function loadCatalogProduct(container: MedusaContainer, handle: string): Promise<CatalogProduct | null> {
  const query = resolveQuery(container)
  const { data } = await query.graph({
    entity: "product",
    fields: [...FIELDS, "description", "brand.description"],
    filters: { handle },
  })
  const row = data[0] as Row | undefined
  if (!row) return null
  const discontinued = Boolean(row.metadata?.discontinued)
  if (row.status !== "published" && !discontinued) return null

  const channel = await salesChannelId(container)
  const stock = await availability(container, (row.variants ?? []).map((v) => v.id), channel)
  const variants = toVariants(row, stock)
  const images = [...(row.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map((i) => i.url)
  return {
    ...toItem(row, variants, await catalogStart(container)),
    description: row.description ?? null,
    images,
    variants,
    brand_description: row.brand?.is_active !== false ? row.brand?.description ?? null : null,
    // Состав, крой, детали, уход — «Ключ: значение» по строкам (перенесены со старого сайта)
    specs: typeof row.metadata?.old_site_specs === "string" ? row.metadata.old_site_specs : null,
    seo_title: typeof row.metadata?.seo_title === "string" && row.metadata.seo_title.trim() ? row.metadata.seo_title.trim() : null,
    seo_description: typeof row.metadata?.seo_description === "string" && row.metadata.seo_description.trim() ? row.metadata.seo_description.trim() : null,
    status: row.status === "published" ? "published" : "draft",
    discontinued,
    updated_at: new Date(row.updated_at).toISOString(),
  }
}

export type FeedDetails = { description: string | null; specs: string | null; gtin: Record<string, string> }

/** Описание, характеристики и штрихкоды производителя опубликованных товаров — для выгрузок (в лёгком каталоге их нет). */
export async function loadFeedDetails(container: MedusaContainer): Promise<Record<string, FeedDetails>> {
  const query = resolveQuery(container)
  const channel = await salesChannelId(container)
  const out: Record<string, FeedDetails> = {}
  const take = 500
  for (let skip = 0; ; skip += take) {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "description", "metadata", "variants.id", "variants.barcode", "sales_channels.id"],
      filters: { status: "published" },
      pagination: { take, skip, order: { created_at: "DESC" } },
    })
    for (const r of data as Row[]) {
      // Только товары интернет-магазина — те же, что в каталоге
      if (!r.sales_channels?.some((s) => s.id === channel)) continue
      const codes = (r.variants ?? []).flatMap((v) => { const g = realGtin(v.barcode); return g ? [[v.id, g]] : [] })
      out[r.id] = {
        description: r.description ?? null,
        specs: typeof r.metadata?.old_site_specs === "string" ? r.metadata.old_site_specs : null,
        gtin: Object.fromEntries(codes),
      }
    }
    if (data.length < take) return out
  }
}

export type TaxonomyBrand = {
  handle: string
  name: string
  country: string | null
  logo_url: string | null
  name_ru: string | null
  short_description: string | null
  description: string | null
  seo_title: string | null
  seo_description: string | null
  seo_text: string | null
}

export type TaxonomyCategory = {
  handle: string
  name: string
  description: string | null
  rank: number
  parent_handle: string | null
  seo_title: string | null
  seo_description: string | null
  seo_text: string | null
}

/** Справочники для меню, страниц брендов и категорий, SEO-полей (ТЗ, п. 7.5, 7.11). */
export async function loadTaxonomy(container: MedusaContainer): Promise<{ brands: TaxonomyBrand[]; categories: TaxonomyCategory[] }> {
  const query = resolveQuery(container)
  const { data: brands } = await query.graph({
    entity: "brand",
    fields: ["handle", "name", "name_ru", "country", "logo_url", "short_description", "description", "seo_title", "seo_description", "seo_text", "is_active"],
    pagination: { take: 10000 },
  })
  const { data: categories } = await query.graph({
    entity: "product_category",
    fields: ["handle", "name", "description", "rank", "metadata", "is_active", "is_internal", "parent_category.handle"],
    pagination: { take: 10000 },
  })
  type Cat = {
    handle: string; name: string; description?: string | null; rank?: number
    metadata?: Record<string, unknown> | null; is_active: boolean; is_internal: boolean
    parent_category?: { handle: string } | null
  }
  return {
    brands: (brands as unknown as (TaxonomyBrand & { is_active: boolean })[])
      .filter((b) => b.is_active)
      .map(({ is_active: _a, ...b }) => b),
    categories: (categories as Cat[])
      .filter((c) => c.is_active && !c.is_internal)
      .map((c) => ({
        handle: c.handle,
        name: c.name,
        description: c.description || null,
        rank: c.rank ?? 0,
        parent_handle: c.parent_category?.handle ?? null,
        seo_title: (c.metadata?.seo_title as string) ?? null,
        seo_description: (c.metadata?.seo_description as string) ?? null,
        seo_text: (c.metadata?.seo_text as string) ?? null,
      })),
  }
}
