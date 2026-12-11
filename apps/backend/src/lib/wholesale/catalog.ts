import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, getVariantAvailability } from "@medusajs/framework/utils"
import { heldStock } from "./stock-hold"

import { sortSizes } from "../catalog/sizes"
import { PriceRule, PricingConfig, Scope, wholesalePrice } from "./pricing"
import { activeCampaignInfo, campaignPrices } from "../campaign"
import { isPreorderVariant, wholePreorder } from "../catalog/preorder"

/**
 * Каталог для оптовых партнёров: все опубликованные товары сайта, точный остаток по размерам, все фото,
 * розничная цена и оптовая — для наличных и для перевода. Основа (без цен партнёра) кэшируется на 3 минуты.
 */
export type BaseVariant = { id: string; size: string; sku: string | null; retail: number; compare_at: number | null; stock: number; /** Цена на сайте сейчас (в акцию — цена акции) */ site: number; ms_id: string | null; ms_type: "variant" | "product"
  /** Себестоимость именно этого размера; null — нет (цена «себестоимость + %» требует уточнения) */
  cost: number | null
  /** Размер под предзаказ (предзаказ может быть отмечен не на все размеры) */
  preorder: boolean }
export type BaseProduct = {
  id: string; handle: string; title: string; brand: { handle: string; name: string } | null; category: { handle: string; name: string } | null
  gender: string; color_name: string | null; images: string[]; preorder: boolean; preorder_date: string | null; outlet: boolean
  cost: number | null; description: string | null; specs: string | null; created_at: string; variants: BaseVariant[]
}

type Row = {
  id: string; handle: string; title: string; description?: string | null; thumbnail?: string | null; created_at: string | Date
  external_id?: string | null; metadata?: Record<string, unknown> | null
  images?: { url: string; rank?: number }[]
  categories?: { handle: string; name: string }[]
  brand?: { handle: string; name: string; is_active?: boolean } | null
  sales_channels?: { id: string }[]
  variants?: { id: string; title: string; sku?: string | null; variant_rank?: number; metadata?: Record<string, unknown> | null; prices?: { amount: number; currency_code: string }[] }[]
}

/**
 * Кэш каталога. Сборка — тяжёлый запрос (весь каталог с остатками), он идёт в том же процессе, что и розница.
 * Поэтому: устаревший кэш отдаём сразу и обновляем в фоне; одновременные запросы ждут одну сборку, а не запускают свои.
 * Партнёр не ждёт сборки — только самый первый запрос после запуска сервера.
 * Пересборка — по изменениям (subscribers/wholesale-catalog-reset.ts, сверка остатков, заказы, себестоимость);
 * таймер — только страховка.
 */
let cache: { at: number; items: BaseProduct[] } | null = null
let building: Promise<BaseProduct[]> | null = null
const TTL = 30 * 60 * 1000
/** Партнёры заходили недавно — после изменений собираем каталог сразу в фоне, чтобы следующий заход был свежим */
const ACTIVE_MS = 15 * 60 * 1000
let lastUse = 0
let lastContainer: MedusaContainer | null = null
let rebuildTimer: NodeJS.Timeout | null = null
/** Номер изменения: сборка, во время которой данные поменялись, сразу считается устаревшей */
let gen = 0

/**
 * Данные изменились (товар, остаток, заказ, себестоимость): каталог помечается устаревшим.
 * Если партнёры сейчас в кабинете — через 5 секунд собирается заново в фоне (пачка изменений — одна сборка);
 * если нет — соберётся при следующем заходе.
 */
export function resetWholesaleCatalog() {
  gen++
  if (!cache) return
  cache.at = 0
  if (rebuildTimer || !lastContainer || Date.now() - lastUse > ACTIVE_MS) return
  const container = lastContainer
  rebuildTimer = setTimeout(() => {
    rebuildTimer = null
    if (cache && cache.at === 0) loadWholesaleBase(container, { background: true }).catch(() => { /* остаётся прежний */ })
  }, 5000)
}

/** fresh — для проверки остатков при заказе: устаревший кэш не отдаём, ждём сборку */
export async function loadWholesaleBase(container: MedusaContainer, opts: { fresh?: boolean; background?: boolean } = {}): Promise<BaseProduct[]> {
  if (!opts.background) { lastUse = Date.now(); lastContainer = container }
  if (cache && Date.now() - cache.at < TTL) return cache.items
  if (!building) {
    const g = gen
    building = buildWholesaleBase(container)
      .then((items) => { cache = { at: g === gen ? Date.now() : 0, items }; return items })
      .finally(() => { building = null })
  }
  if (cache && !opts.fresh) {
    building.catch(() => { /* остаётся прежний каталог */ })
    return cache.items
  }
  return building
}

async function buildWholesaleBase(container: MedusaContainer): Promise<BaseProduct[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  // Идёт акция, а цены партнёров — от обычной цены: берём розницу до акции
  const camp = await activeCampaignInfo(container)
  const campRegular = new Map<string, number>()
  if (camp?.settings.b2b === "regular") for (const [vid, it] of await campaignPrices(container)) campRegular.set(vid, it.old_price)
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { data: store } = await query.graph({ entity: "store", fields: ["default_sales_channel_id"] })
  const channel = store[0]?.default_sales_channel_id as string
  const rows: Row[] = []
  for (let skip = 0; ; skip += 500) {
    const { data } = await query.graph({
      entity: "product",
      fields: [
        "id", "handle", "title", "description", "thumbnail", "created_at", "external_id", "metadata",
        "images.url", "images.rank", "categories.handle", "categories.name", "brand.handle", "brand.name", "brand.is_active",
        "sales_channels.id", "variants.id", "variants.title", "variants.sku", "variants.variant_rank", "variants.metadata",
        "variants.prices.amount", "variants.prices.currency_code",
      ],
      filters: { status: "published" },
      pagination: { take: 500, skip, order: { created_at: "DESC" } },
    })
    rows.push(...(data as Row[]))
    if (data.length < 500) break
  }
  const visible = rows.filter((r) => r.sales_channels?.some((s) => s.id === channel))
  const ids = visible.flatMap((r) => (r.variants ?? []).map((v) => v.id))
  const stock = new Map<string, number>()
  for (let i = 0; i < ids.length; i += 1000) {
    const res = await getVariantAvailability(query, { variant_ids: ids.slice(i, i + 1000), sales_channel_id: channel })
    for (const [id, v] of Object.entries(res)) stock.set(id, Math.max(0, v.availability ?? 0))
  }
  // Заказы партнёров, которых сверка с МС ещё не учла, — уже не в наличии (ТЗ, п. 3.3)
  for (const [id, q] of await heldStock(container)) if (stock.has(id)) stock.set(id, Math.max(0, stock.get(id)! - q))
  // Закупка из МС — отдельная таблица, наружу не уходит
  const cardRows = (await pg.raw(`select product_id, cost_price, variant_costs from sort_card_data where deleted_at is null`)).rows as { product_id: string; cost_price: number | null; variant_costs: Record<string, number | null> | null }[]
  const costs = new Map<string, number>(cardRows.filter((r) => r.cost_price !== null).map((r) => [r.product_id, Number(r.cost_price)]))
  // По размерам: у размера без своей себестоимости (предзаказ в пути) её нет — не берём среднюю по модели
  const sizeCosts = new Map(cardRows.filter((r) => r.variant_costs).map((r) => [r.product_id, r.variant_costs!]))

  const items: BaseProduct[] = []
  for (const r of visible) {
    const meta = r.metadata ?? {}
    const order = sortSizes((r.variants ?? []).map((v) => v.title))
    const variants = (r.variants ?? [])
      .map((v) => {
        const msId = typeof v.metadata?.moysklad_id === "string" ? v.metadata.moysklad_id : null
        return {
          id: v.id, size: v.title, sku: v.sku ?? null, rank: v.variant_rank ?? 0,
          // Акция с ценами партнёров «от обычной цены» — розница до акции
          retail: campRegular.get(v.id) ?? Number(v.prices?.find((p) => p.currency_code === "rub")?.amount ?? 0),
          site: Number(v.prices?.find((p) => p.currency_code === "rub")?.amount ?? 0),
          compare_at: campRegular.has(v.id) ? null : typeof v.metadata?.compare_at_price === "number" ? v.metadata.compare_at_price : null,
          stock: stock.get(v.id) ?? 0,
          ms_id: msId,
          ms_type: (msId && msId === r.external_id ? "product" : "variant") as BaseVariant["ms_type"],
          // Пока себестоимость по размерам не загружена (до первого обновления из МС) — по модели, как раньше
          cost: sizeCosts.has(r.id) ? (Number(sizeCosts.get(r.id)![v.id]) || null) : (costs.get(r.id) ?? null),
          preorder: isPreorderVariant(meta, v.id),
        }
      })
      .filter((v) => v.retail > 0)
      .sort((a, b) => a.rank - b.rank || order.indexOf(a.size) - order.indexOf(b.size))
      .map(({ rank: _r, ...v }) => v)
    if (!variants.length) continue
    const images = [...(r.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map((i) => i.url)
    if (!images.length && r.thumbnail) images.push(r.thumbnail)
    items.push({
      id: r.id, handle: r.handle, title: r.title,
      brand: r.brand && r.brand.is_active !== false ? { handle: r.brand.handle, name: r.brand.name } : null,
      category: r.categories?.[0] ? { handle: r.categories[0].handle, name: r.categories[0].name } : null,
      gender: typeof meta.gender === "string" ? meta.gender : "men",
      color_name: typeof meta.color_name === "string" ? meta.color_name : null,
      // Карточка целиком — предзаказ, если все размеры в наличии под предзаказ; иначе отметка у размеров
      images, preorder: wholePreorder(meta, variants.map((v) => ({ id: v.id, in_stock: v.stock > 0 }))),
      preorder_date: meta.preorder && typeof meta.preorder_date === "string" ? meta.preorder_date : null,
      outlet: Boolean(meta.outlet),
      cost: costs.get(r.id) ?? null,
      description: r.description ?? null,
      specs: typeof meta.old_site_specs === "string" ? meta.old_site_specs : null,
      created_at: new Date(r.created_at).toISOString(),
      variants,
    })
  }
  return items
}

/** Цена размера для партнёра. Закупка у модели одна на все размеры */
export function variantPrice(p: BaseProduct, v: BaseVariant, partnerId: string, rules: PriceRule[], cfg: PricingConfig, scope: Scope = "wholesale") {
  return wholesalePrice({ retail: v.retail, cost: v.cost, brand: p.brand?.handle ?? null, category: p.category?.handle ?? null, preorder: v.preorder }, partnerId, rules, cfg, scope)
}

/** Товар для партнёра: без закупки и служебных полей. drop — ещё и цена дропшиппинга (для партнёров с дропом) */
export function forPartner(p: BaseProduct, partnerId: string, rules: PriceRule[], cfg: PricingConfig, full = false, drop = false) {
  const sizes = p.variants.map((v) => {
    const w = variantPrice(p, v, partnerId, rules, cfg)
    return {
      variant_id: v.id, size: v.size, sku: v.sku, stock: v.stock, ...(v.preorder ? { preorder: true } : {}), retail: v.retail, site: v.site, compare_at: v.compare_at, cash: w.cash, transfer: w.transfer,
      // Цена требует уточнения (нет себестоимости для правила «себестоимость + %»): партнёр видит «Требует уточнения», заказать нельзя
      ask: w.ask,
      ...(drop ? (() => { const d = variantPrice(p, v, partnerId, rules, cfg, "dropship"); return { drop: d.cash, drop_ask: d.ask } })() : {}),
    }
  })
  // Цена карточки — по размерам в наличии с известной ценой; «требует уточнения» — только если таких нет
  const inStock = sizes.filter((s) => s.stock > 0)
  const priced = (inStock.length ? inStock : sizes).filter((s) => !s.ask)
  const pool = priced.length ? priced : inStock.length ? inStock : sizes
  const min = pool.reduce((a, s) => (s.cash < a.cash ? s : a), pool[0])
  return {
    id: p.id, handle: p.handle, title: p.title, brand: p.brand, category: p.category, gender: p.gender, color_name: p.color_name,
    image: p.images[0] ?? null, images_count: p.images.length, preorder: p.preorder, preorder_date: p.preorder_date, outlet: p.outlet,
    created_at: p.created_at,
    retail: min.retail, compare_at: min.compare_at, cash: min.cash, transfer: min.transfer, ask: min.ask, ...(drop ? { drop: min.drop, drop_ask: min.drop_ask } : {}),
    stock: sizes.reduce((a, s) => a + s.stock, 0),
    sizes,
    ...(full ? { images: p.images, description: p.description, specs: p.specs } : {}),
  }
}
