import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { vkApi, vkConfigured } from "./client"

/**
 * Отзывы покупателей из обсуждения сообщества ВКонтакте — для страницы «О магазине».
 * Раз в несколько часов забираем свежие комментарии темы и храним в metadata магазина (vk_reviews):
 * сайт не обращается к ВКонтакте при каждом открытии страницы.
 * Ответы сообщества, пустые и совсем короткие комментарии, комментарии со ссылками — не показываем.
 */
export const REVIEWS_GROUP = 173206643
export const REVIEWS_TOPIC = 41927272
export const REVIEWS_URL = `https://vk.ru/topic-${REVIEWS_GROUP}_${REVIEWS_TOPIC}`

export type Review = { id: number; name: string; text: string; date: string }
export type ReviewsData = { total: number; items: Review[]; url: string; at: string | null }

type Comment = { id: number; from_id: number; date: number; text: string }
type Profile = { id: number; first_name: string; last_name: string }

/** «Анна Смирнова» → «Анна С.»: полное имя покупателя на сайте не показываем */
const shortName = (p?: Profile) => (p ? `${p.first_name}${p.last_name ? ` ${p.last_name[0]}.` : ""}` : "Покупатель")

// Упоминания вида [id123|Анна] — оставляем только имя
const clean = (t: string) => t.replace(/\[(?:id|club|public)\d+\|([^\]]+)\]/g, "$1").replace(/\s+\n/g, "\n").trim()

async function storeRow(container: MedusaContainer) {
  const [s] = (await container.resolve(Modules.STORE).listStores({}, { take: 1 })) as { id: string; metadata?: Record<string, unknown> | null }[]
  return s
}

export async function loadReviews(container: MedusaContainer): Promise<ReviewsData> {
  const s = await storeRow(container)
  const d = (s?.metadata?.vk_reviews ?? null) as Omit<ReviewsData, "url"> | null
  return { total: d?.total ?? 0, items: d?.items ?? [], url: REVIEWS_URL, at: d?.at ?? null }
}

/** Забрать свежие отзывы из ВКонтакте. ВКонтакте не подключён — ничего не делаем */
export async function syncReviews(container: MedusaContainer): Promise<number | null> {
  if (!vkConfigured()) return null
  const res = await vkApi<{ count: number; items: Comment[]; profiles?: Profile[] }>("board.getComments", {
    group_id: REVIEWS_GROUP, topic_id: REVIEWS_TOPIC, count: 100, sort: "desc", extended: 1,
  })
  const people = new Map((res.profiles ?? []).map((p) => [p.id, p]))
  const items: Review[] = res.items
    .filter((c) => c.from_id > 0) // ответы от имени сообщества — не отзывы
    .map((c) => ({ id: c.id, name: shortName(people.get(c.from_id)), text: clean(c.text ?? ""), date: new Date(c.date * 1000).toISOString() }))
    .filter((r) => r.text.length >= 40 && r.text.length <= 1200 && !/https?:\/\/|vk\.cc|t\.me/i.test(r.text))
    .slice(0, 30)
  const s = await storeRow(container)
  await container.resolve(Modules.STORE).updateStores(s.id, {
    metadata: { ...(s.metadata ?? {}), vk_reviews: { total: res.count, items, at: new Date().toISOString() } },
  })
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Отзывы ВКонтакте: ${items.length} из ${res.count}`)
  return items.length
}
