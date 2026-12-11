import "server-only"
import { cacheLife, cacheTag } from "next/cache"

import { storeFetch } from "./store-api"

/** Отзывы на товары (ТЗ, п. 9.9) */
export type Fit = "small" | "ok" | "big"
export type ReviewSummary = { count: number; average: number; stars: Record<1 | 2 | 3 | 4 | 5, number>; fit: Record<Fit, number> }
export type Review = { id: string; name: string; rating: number; text: string; size_fit: Fit | null; verified: boolean; reply: string | null; created_at: string }
export type Reviews = { summary: ReviewSummary; reviews: Review[] }

const EMPTY: Reviews = { summary: { count: 0, average: 0, stars: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, fit: { small: 0, ok: 0, big: 0 } }, reviews: [] }

/** Опубликованные отзывы товара. Кэш; после проверки в админке сбрасывается тегом reviews:<id> */
export async function getReviews(productId: string): Promise<Reviews> {
  "use cache"
  cacheTag("reviews", `reviews:${productId}`)
  cacheLife({ stale: 60, revalidate: 3600, expire: 86400 })
  try {
    return await storeFetch<Reviews>(`/store/product-reviews?product_id=${encodeURIComponent(productId)}`)
  } catch {
    // Отзывы не должны ломать страницу товара
    return EMPTY
  }
}
