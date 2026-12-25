import "server-only"
import { cacheLife, cacheTag } from "next/cache"

import { salePreorder } from "./preorder"
import type { SortData } from "./sort/order"
import type { CatalogItem, CatalogProduct, Taxonomy } from "./types"

/** Кэш живёт сутки: свежими данные держат сбросы по событиям из Medusa и CMS и фоновое обновление раз в 10 минут.
 * Короткий срок давал подлагивания: по его истечении очередной посетитель ждал загрузку данных заново */
const DAY = 86400
const WEEK = 7 * 86400

/** Сколько дней товар считается новинкой. */
// Новые поступления — новинки 45 дней, как и ручная галочка «Новинка» (её снимает Medusa, lib/catalog/new-flag.ts)
const NEW_DAYS = 45

const BACKEND = (process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")
const KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""

/** Короткий перезапуск Medusa (обновление, нехватка памяти) не должен валить сборку и страницы: 3 попытки. */
async function fetchRetry(url: string, init: RequestInit, attempts = 3): Promise<Response> {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, init)
      if ((res.status === 502 || res.status === 503) && i < attempts) throw new Error(`Medusa ${res.status}`)
      return res
    } catch (e) {
      if (i >= attempts) throw e
      await new Promise((r) => setTimeout(r, 2000 * i))
    }
  }
}

async function store<T>(path: string): Promise<T> {
  const res = await fetchRetry(`${BACKEND}${path}`, {
    headers: { "x-publishable-api-key": KEY, accept: "application/json" },
  })
  if (res.status === 404) {
    throw new NotFoundError(path)
  }
  if (!res.ok) {
    // Ошибка не кэшируется: исключение выходит из "use cache" (ТЗ, п. 7.1)
    throw new Error(`Medusa ${res.status} ${path}`)
  }
  return res.json() as Promise<T>
}

/** «Худи и Свитшоты» из МойСклад → «Худи и свитшоты»: заглавная только первая */
const sentence = <T extends { name: string } | null>(c: T): T => (c ? { ...c, name: c.name.charAt(0).toUpperCase() + c.name.slice(1).toLowerCase() } : c)

export class NotFoundError extends Error {}

/**
 * Весь каталог в лёгком виде. Кэш сбрасывается тегом "catalog" по событию из Medusa,
 * плюс страховочное обновление раз в 5 минут.
 */
export async function getCatalog(): Promise<CatalogItem[]> {
  "use cache"
  cacheTag("catalog")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const { items } = await store<{ items: CatalogItem[] }>("/store/catalog/products")
  // Признак новинки считается здесь, внутри кэша: текущее время нельзя брать при статической сборке
  const now = Date.now()
  // Новинка: отмечена вручную в админке или поступила после запуска сайта и не старше 45 дней.
  // Стартовый ассортимент (первая загрузка из МойСклад) новинкой сам по себе не считается.
  const withNew = items.map((i) => ({
    ...salePreorder(i, now),
    category: sentence(i.category),
    is_new: Boolean(i.new_manual) || (!i.initial_import && now - new Date(i.created_at).getTime() < NEW_DAYS * 86400 * 1000),
  }))
  return withNew
}

/**
 * Умная сортировка: настройки разведения соседей, действующие закрепления и версия порядка.
 * Сервер недоступен — null: листинги сортируются по дате поступления.
 */
export async function getSort(): Promise<SortData | null> {
  "use cache"
  cacheTag("catalog")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  try {
    return await store<SortData>("/store/catalog/sort")
  } catch {
    return null
  }
}

export async function getTaxonomy(): Promise<Taxonomy> {
  "use cache"
  cacheTag("catalog")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const t = await store<Taxonomy>("/store/catalog/taxonomy")
  return { ...t, categories: t.categories.map(sentence) }
}

/** Карточка товара; null — товара нет (404). */
export async function getProduct(handle: string): Promise<CatalogProduct | null> {
  "use cache"
  cacheTag("catalog", `product:${handle}`)
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  try {
    const { product } = await store<{ product: CatalogProduct }>(`/store/catalog/products/${encodeURIComponent(handle)}`)
    return { ...salePreorder(product, Date.now()), category: sentence(product.category) }
  } catch (e) {
    if (e instanceof NotFoundError) return null
    throw e
  }
}

/** Для выгрузок: описание, характеристики и штрихкоды производителя (в лёгком каталоге их нет). Нет ответа — выгрузка без них. */
export type FeedDetails = Record<string, { description: string | null; specs: string | null; gtin: Record<string, string> }>
export async function getFeedDetails(): Promise<FeedDetails> {
  "use cache"
  cacheTag("catalog")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  try {
    return (await store<{ products: FeedDetails }>("/store/catalog/feed")).products
  } catch (e) {
    if (e instanceof NotFoundError) return {}
    throw e
  }
}

/** Настройки магазина для витрины: Сплит (бейджи), логотипы оплаты в подвале. Кэш 10 минут; сброс — тег settings. */
export type ShopOptions = { split_payment: boolean; split_merchant_id: string | null; payment_logos: { name: string; logo: string | null }[]; affiliate: boolean; gift_cards: boolean; features: SiteFeatures; free_shipping_from: number; free_shipping_methods: string[] }
/** Разделы сайта, включаемые в админке («Настройки сайта»). По умолчанию — всё включено */
export type SiteFeatures = { blog: boolean; outlet: boolean; vk_reviews: boolean; b2b_apply: boolean }
const ALL_ON: SiteFeatures = { blog: true, outlet: true, vk_reviews: true, b2b_apply: true }
export async function getShopOptions(): Promise<ShopOptions> {
  "use cache"
  cacheTag("settings")
  cacheLife({ stale: 300, revalidate: DAY, expire: WEEK })
  try {
    const o = await store<Partial<ShopOptions>>("/store/checkout/options")
    return { split_payment: Boolean(o.split_payment), split_merchant_id: o.split_merchant_id ?? null, payment_logos: o.payment_logos ?? [], affiliate: Boolean(o.affiliate), gift_cards: o.gift_cards !== false, features: { ...ALL_ON, ...(o.features ?? {}) }, free_shipping_from: Number(o.free_shipping_from) || 0, free_shipping_methods: o.free_shipping_methods ?? [] }
  } catch {
    return { split_payment: false, split_merchant_id: null, payment_logos: [], affiliate: false, gift_cards: true, features: ALL_ON, free_shipping_from: 0, free_shipping_methods: [] }
  }
}

export type VkReview = { id: number; name: string; text: string; date: string }
export type VkReviews = { total: number; items: VkReview[]; url: string }

/** Отзывы покупателей из обсуждения ВКонтакте (бэкенд забирает их сам раз в 6 часов) */
export async function getVkReviews(): Promise<VkReviews | null> {
  "use cache"
  cacheTag("reviews")
  cacheLife({ stale: 300, revalidate: DAY, expire: WEEK })
  try {
    return await store<VkReviews>("/store/reviews")
  } catch {
    return null
  }
}
