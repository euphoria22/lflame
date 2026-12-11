import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { PRODUCT_REVIEWS_MODULE } from "../../modules/product-reviews"
import type ProductReviewsModuleService from "../../modules/product-reviews/service"
import { revalidateCatalog } from "../brands/admin"
import { sendTelegram } from "../notify/telegram"

/**
 * Отзывы на товары (ТЗ, п. 9.9).
 * Оставить отзыв может только вошедший покупатель — один на товар. Отзыв попадает на сайт после проверки в админке.
 * «Покупка подтверждена» — если товар был в его заказе.
 */

export type Fit = "small" | "ok" | "big"
export type Status = "pending" | "published" | "rejected"

export type Review = {
  id: string; product_id: string; customer_id: string; name: string; rating: number; text: string
  size_fit: Fit | null; verified: boolean; status: Status; reply: string | null; moderated_by: string | null; created_at: string | Date
}

export const FITS: Record<Fit, string> = { small: "Маломерит", ok: "Соответствует размеру", big: "Большемерит" }
export const STATUSES: Status[] = ["pending", "published", "rejected"]

const svc = (c: MedusaContainer) => c.resolve<ProductReviewsModuleService>(PRODUCT_REVIEWS_MODULE)
const bad = (m: string) => new MedusaError(MedusaError.Types.INVALID_DATA, m)

/** Проверка того, что прислал покупатель. Ошибка — понятным текстом. */
export function cleanReview(b: { rating?: unknown; text?: unknown; size_fit?: unknown; name?: unknown }) {
  const rating = Number(b.rating)
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad("Поставьте оценку от 1 до 5 звёзд")
  const text = String(b.text ?? "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim()
  if (text.length < 10) throw bad("Напишите хотя бы пару слов — от 10 символов")
  if (text.length > 2000) throw bad("Отзыв длинноват — до 2000 символов")
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(ru|com|net|org|рф)\b/i.test(text)) throw bad("Без ссылок, пожалуйста")
  const fit = b.size_fit == null || b.size_fit === "" ? null : String(b.size_fit)
  if (fit !== null && !(fit in FITS)) throw bad("Выберите, как сел размер")
  const name = String(b.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40)
  return { rating, text, size_fit: fit as Fit | null, name }
}

export type Summary = { count: number; average: number; stars: Record<1 | 2 | 3 | 4 | 5, number>; fit: Record<Fit, number> }

/** Итог по опубликованным отзывам: средняя оценка, сколько каких звёзд, как садится размер. */
export function summarize(rows: Pick<Review, "rating" | "size_fit">[]): Summary {
  const stars = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Summary["stars"]
  const fit: Summary["fit"] = { small: 0, ok: 0, big: 0 }
  let sum = 0
  for (const r of rows) {
    const k = Math.min(5, Math.max(1, Math.round(r.rating))) as 1 | 2 | 3 | 4 | 5
    stars[k]++
    sum += k
    if (r.size_fit && r.size_fit in fit) fit[r.size_fit]++
  }
  return { count: rows.length, average: rows.length ? Math.round((sum / rows.length) * 10) / 10 : 0, stars, fit }
}

/** Имя на сайте: «Анна К.» — без полной фамилии */
export function shortName(first?: string | null, last?: string | null, typed?: string): string {
  const f = (typed || first || "").trim()
  if (!f) return "Покупатель"
  const l = typed ? "" : (last || "").trim()
  return l ? `${f} ${l[0].toUpperCase()}.` : f
}

const publicView = (r: Review) => ({
  id: r.id, name: r.name, rating: r.rating, text: r.text, size_fit: r.size_fit, verified: r.verified, reply: r.reply,
  created_at: new Date(r.created_at).toISOString(),
})

/** Опубликованные отзывы товара и итог — для страницы товара */
export async function publishedFor(c: MedusaContainer, productId: string) {
  const rows = (await svc(c).listProductReviews({ product_id: productId, status: "published" }, { take: 500, order: { created_at: "DESC" } })) as unknown as Review[]
  return { summary: summarize(rows), reviews: rows.map(publicView) }
}

/** Покупал ли покупатель этот товар на сайте */
async function bought(c: MedusaContainer, customerId: string, productId: string): Promise<boolean> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = (await query.graph({
    entity: "order", fields: ["id", "status", "items.product_id"], filters: { customer_id: customerId }, pagination: { take: 300 },
  })) as unknown as { data: { status: string; items?: { product_id?: string | null }[] }[] }
  return data.some((o) => o.status !== "canceled" && (o.items ?? []).some((i) => i.product_id === productId))
}

/** Мой отзыв на этот товар (если уже писал) — чтобы не показывать форму второй раз */
export async function mineFor(c: MedusaContainer, customerId: string, productId: string) {
  const [row] = (await svc(c).listProductReviews({ product_id: productId, customer_id: customerId }, { take: 1 })) as unknown as Review[]
  return row ? { ...publicView(row), status: row.status } : null
}

export async function submitReview(c: MedusaContainer, customerId: string, productId: string, body: Parameters<typeof cleanReview>[0]) {
  const data = cleanReview(body)
  const pid = String(productId ?? "").slice(0, 100)
  if (!pid) throw bad("Не найден товар")
  const product = await c.resolve(Modules.PRODUCT).retrieveProduct(pid).catch(() => null)
  if (!product || product.status !== "published") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Не найден товар")
  if (await mineFor(c, customerId, pid)) throw bad("Вы уже оставили отзыв на этот товар")
  const customer = await c.resolve(Modules.CUSTOMER).retrieveCustomer(customerId)
  const verified = await bought(c, customerId, pid)
  const row = (await svc(c).createProductReviews({
    product_id: pid, customer_id: customerId, name: shortName(customer.first_name, customer.last_name, data.name),
    rating: data.rating, text: data.text, size_fit: data.size_fit, verified, status: "pending",
  })) as unknown as Review
  // Сообщаем магазину: отзыв ждёт проверки
  const logger = c.resolve(ContainerRegistrationKeys.LOGGER)
  void sendTelegram(`⭐ Новый отзыв ${"★".repeat(data.rating)}${"☆".repeat(5 - data.rating)} — ${product.title}${verified ? " (покупка подтверждена)" : ""}\n${data.text.slice(0, 300)}\n\nПроверить: Товары → Отзывы`, logger)
  return { ...publicView(row), status: row.status }
}

/** Список для проверки в админке */
export async function adminList(c: MedusaContainer, f: { status?: string; rating?: string; offset?: number; product_id?: string; q?: string }) {
  const filters: Record<string, unknown> = {}
  if (f.product_id) filters.product_id = f.product_id.slice(0, 100)
  const q = (f.q ?? "").trim().slice(0, 100).replace(/[\\%_]/g, (m) => `\\${m}`)
  if (q) filters.$or = [{ text: { $ilike: `%${q}%` } }, { name: { $ilike: `%${q}%` } }]
  if (f.status && (STATUSES as string[]).includes(f.status)) filters.status = f.status
  const r = Number(f.rating)
  if (Number.isInteger(r) && r >= 1 && r <= 5) filters.rating = r
  const [rows, count] = (await svc(c).listAndCountProductReviews(filters, { take: 50, skip: Math.max(0, f.offset ?? 0), order: { created_at: "DESC" } })) as unknown as [Review[], number]
  const pendingCount = (await svc(c).listAndCountProductReviews({ status: "pending" }, { take: 1 }))[1]
  const pids = [...new Set(rows.map((x) => x.product_id))]
  const cids = [...new Set(rows.map((x) => x.customer_id))]
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const products = pids.length
    ? ((await query.graph({ entity: "product", fields: ["id", "title", "handle", "thumbnail"], filters: { id: pids } })).data as { id: string; title: string; handle: string; thumbnail: string | null }[])
    : []
  const customers = cids.length
    ? ((await query.graph({ entity: "customer", fields: ["id", "email", "first_name", "last_name"], filters: { id: cids } })).data as { id: string; email: string; first_name: string | null; last_name: string | null }[])
    : []
  const pm = new Map(products.map((p) => [p.id, p]))
  const cm = new Map(customers.map((x) => [x.id, x]))
  return {
    count, pending: pendingCount,
    reviews: rows.map((x) => ({
      ...publicView(x), status: x.status, moderated_by: x.moderated_by, manual: !x.customer_id,
      product: pm.get(x.product_id) ?? { id: x.product_id, title: "Товар удалён", handle: "", thumbnail: null },
      customer: cm.has(x.customer_id) ? { id: x.customer_id, email: cm.get(x.customer_id)!.email, name: [cm.get(x.customer_id)!.first_name, cm.get(x.customer_id)!.last_name].filter(Boolean).join(" ") } : { id: x.customer_id, email: "", name: "" },
    })),
  }
}

type AdminBody = { status?: unknown; reply?: unknown; name?: unknown; rating?: unknown; text?: unknown; size_fit?: unknown; verified?: unknown; date?: unknown }

/** Поля, которые магазин может задать сам (добавить отзыв или исправить чужой). Без проверки на ссылки — пишет сотрудник. */
export function cleanAdmin(b: AdminBody, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const has = (k: keyof AdminBody) => !partial || b[k] !== undefined
  if (has("name")) {
    const name = String(b.name ?? "").replace(/\s+/g, " ").trim()
    if (!name) throw bad("Укажите имя покупателя")
    if (name.length > 40) throw bad("Имя — до 40 символов")
    out.name = name
  }
  if (has("rating")) {
    const rating = Number(b.rating)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad("Поставьте оценку от 1 до 5 звёзд")
    out.rating = rating
  }
  if (has("text")) {
    const text = String(b.text ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim()
    if (text.length < 2) throw bad("Напишите текст отзыва")
    if (text.length > 2000) throw bad("Отзыв — до 2000 символов")
    out.text = text
  }
  if (b.size_fit !== undefined) {
    const fit = b.size_fit === null || b.size_fit === "" ? null : String(b.size_fit)
    if (fit !== null && !(fit in FITS)) throw bad("Неизвестное значение «как сел размер»")
    out.size_fit = fit
  }
  if (b.verified !== undefined) out.verified = Boolean(b.verified)
  if (b.date !== undefined && b.date !== null && b.date !== "") {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(b.date))
    // Полдень по Москве — чтобы дата не «съезжала» на соседний день
    const d = m ? new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00+03:00`) : null
    if (!d || isNaN(+d) || d.getTime() > Date.now() + 86400000 || d.getFullYear() < 2000) throw bad("Неверная дата отзыва")
    out.created_at = d
  }
  return out
}

/** Отзыв, добавленный магазином вручную (например, перенесённый из соцсетей или от покупателя в магазине) */
export async function adminCreate(c: MedusaContainer, b: AdminBody & { product_id?: unknown }, by: string) {
  const pid = String(b.product_id ?? "").slice(0, 100)
  if (!pid) throw bad("Выберите товар")
  const product = await c.resolve(Modules.PRODUCT).retrieveProduct(pid).catch(() => null)
  if (!product) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Не найден товар")
  const data = cleanAdmin(b, false)
  const status = b.status === undefined ? "published" : b.status
  if (!(STATUSES as unknown[]).includes(status)) throw bad("Неизвестный статус")
  const reply = String(b.reply ?? "").trim().slice(0, 1000) || null
  const row = (await svc(c).createProductReviews({
    product_id: pid, customer_id: "", verified: false, ...data, status: status as Status, reply, moderated_by: by.slice(0, 80),
  } as never)) as unknown as Review
  // Дата задана вручную — ставим её отдельным обновлением (при создании её проставляет база)
  if (data.created_at) await svc(c).updateProductReviews({ id: row.id, created_at: data.created_at } as never)
  void revalidateCatalog([`reviews:${pid}`]).catch(() => undefined)
  return { ok: true, id: row.id }
}

/** Опубликовать / отклонить / ответить от магазина / исправить отзыв */
export async function moderate(c: MedusaContainer, id: string, b: AdminBody, by: string) {
  const patch: Record<string, unknown> = { id, moderated_by: by.slice(0, 80), ...cleanAdmin(b, true) }
  if (b.status !== undefined) {
    if (!(STATUSES as unknown[]).includes(b.status)) throw bad("Неизвестный статус")
    patch.status = b.status
  }
  if (b.reply !== undefined) {
    const reply = String(b.reply ?? "").trim()
    if (reply.length > 1000) throw bad("Ответ — до 1000 символов")
    patch.reply = reply || null
  }
  const row = (await svc(c).retrieveProductReview(id).catch(() => { throw new MedusaError(MedusaError.Types.NOT_FOUND, "Отзыв не найден") })) as unknown as Review
  await svc(c).updateProductReviews(patch)
  // Страница товара на сайте кэшируется — обновляем её отзывы сразу
  void revalidateCatalog([`reviews:${row.product_id}`]).catch(() => undefined)
  return { ok: true }
}

export async function removeReview(c: MedusaContainer, id: string) {
  const row = (await svc(c).retrieveProductReview(id).catch(() => null)) as unknown as Review | null
  await svc(c).softDeleteProductReviews([id])
  if (row) void revalidateCatalog([`reviews:${row.product_id}`]).catch(() => undefined)
  return { ok: true }
}
