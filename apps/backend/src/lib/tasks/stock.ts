import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { variantStock } from "../catalog/store-catalog"
import { omskNow } from "../shifts/shifts"
import { Channel, loadHomeSettings, tasksSvc } from "./settings"
import { Check, TaskRow } from "./tasks"
import { isPreorderVariant } from "../catalog/preorder"

/**
 * Остатки для витрин без синхронизации (ТЗ, п. 9.2): ВКонтакте, Oskelly, партнёр.
 * После каждой сверки остатков сравниваем со снимком: размер закончился (был > 0, стал 0) — задача «Закончился»,
 * появился снова — «Снова в наличии». Если размер вернулся раньше, чем кто-то успел отметить задачу, задачи гасят друг друга.
 * Товары с пометкой «Предзаказ» не отслеживаются: они продаются без остатка.
 */

type Snapshot = { at: string; v: Record<string, number> }
type VariantInfo = { id: string; size: string; product_id: string }
type ProductInfo = { id: string; title: string; handle: string; thumbnail: string | null; sizes: VariantInfo[] }

/** Больше стольких изменений за раз — скорее сбой сверки, чем продажи: задачи не создаём */
export const MAX_CHANGES = 150

export type StockEvent = { product_id: string; out: string[]; back: string[]; left: string[] }

/** Сравнение снимков — чистая функция для тестов */
export function diffStock(products: ProductInfo[], prev: Record<string, number>, cur: Map<string, number>): StockEvent[] {
  const events: StockEvent[] = []
  for (const p of products) {
    const out: string[] = [], back: string[] = []
    for (const v of p.sizes) {
      const was = prev[v.id]
      if (was === undefined) continue // новый размер или товар — не событие
      const now = cur.get(v.id) ?? 0
      if (was > 0 && now <= 0) out.push(v.size)
      else if (was <= 0 && now > 0) back.push(v.size)
    }
    if (out.length || back.length) events.push({ product_id: p.id, out, back, left: p.sizes.filter((v) => (cur.get(v.id) ?? 0) > 0).map((v) => v.size) })
  }
  return events
}

async function loadProducts(c: MedusaContainer): Promise<ProductInfo[]> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data: store } = await query.graph({ entity: "store", fields: ["default_sales_channel_id"] })
  const channel = store[0]?.default_sales_channel_id as string
  const out: ProductInfo[] = []
  for (let skip = 0; ; skip += 500) {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "title", "handle", "thumbnail", "metadata", "sales_channels.id", "variants.id", "variants.title", "variants.variant_rank"],
      filters: { status: "published" },
      pagination: { take: 500, skip },
    })
    for (const p of data as { id: string; title: string; handle: string; thumbnail: string | null; metadata?: Record<string, unknown> | null; sales_channels?: { id: string }[]; variants?: { id: string; title: string; variant_rank?: number | null }[] }[]) {
      if (!p.sales_channels?.some((s) => s.id === channel)) continue
      // Размеры под предзаказ — не в задачах по остаткам (предзаказ может быть отмечен не на все размеры)
      const sizes = [...(p.variants ?? [])].filter((v) => !isPreorderVariant(p.metadata, v.id)).sort((a, b) => (a.variant_rank ?? 0) - (b.variant_rank ?? 0)).map((v) => ({ id: v.id, size: v.title, product_id: p.id }))
      if (!sizes.length) continue
      out.push({ id: p.id, title: p.title, handle: p.handle, thumbnail: p.thumbnail, sizes })
    }
    if (data.length < 500) break
  }
  return out
}

const checksFor = (channels: Channel[], kind: "stock_out" | "stock_back"): Check[] =>
  channels.map((ch) => ({ id: ch.id, label: ch.label, hint: kind === "stock_out" ? ch.out : ch.back, message: ch.message, done_by: null, done_at: null }))

const untouched = (t: TaskRow) => !(t.checks as Check[] ?? []).some((x) => x.done_at)
const sizesOf = (t: TaskRow) => ((t.data?.sizes as string[] | undefined) ?? [])

/** Текст для чата партнёра */
export function partnerText(kind: "stock_out" | "stock_back", title: string, sizes: string[], whole: boolean) {
  if (kind === "stock_out") return whole ? `Закончился полностью: ${title}` : `Закончился ${sizes.length > 1 ? "размеры" : "размер"} ${sizes.join(", ")}: ${title}`
  return `Снова в наличии ${sizes.length > 1 ? "размеры" : "размер"} ${sizes.join(", ")}: ${title}`
}

const titleOf = (kind: "stock_out" | "stock_back", whole: boolean) => (kind === "stock_out" ? (whole ? "Закончился полностью" : "Закончился размер") : "Снова в наличии")

/** Проверка после сверки остатков: снимок → задачи. Первый запуск только запоминает снимок */
export async function trackStock(c: MedusaContainer): Promise<{ out: number; back: number; skipped?: string }> {
  const log = c.resolve(ContainerRegistrationKeys.LOGGER)
  const svc = tasksSvc(c)
  const products = await loadProducts(c)
  const cur = await variantStock(c, products.flatMap((p) => p.sizes.map((v) => v.id)))
  const prev = await svc.getDoc<Snapshot>("stock")
  const snapshot: Snapshot = { at: new Date().toISOString(), v: Object.fromEntries(products.flatMap((p) => p.sizes.map((v) => [v.id, cur.get(v.id) ?? 0]))) }
  if (!prev) {
    await svc.putDoc("stock", snapshot)
    return { out: 0, back: 0, skipped: "первый снимок" }
  }
  const events = diffStock(products, prev.v, cur)
  const changes = events.reduce((a, e) => a + e.out.length + e.back.length, 0)
  if (changes > MAX_CHANGES) {
    log.warn(`«Главная»: за одну сверку изменилось ${changes} размеров — похоже на сбой, задачи по остаткам не созданы`)
    await svc.putDoc("stock", snapshot)
    return { out: 0, back: 0, skipped: `слишком много изменений (${changes})` }
  }
  const byId = new Map(products.map((p) => [p.id, p]))
  const channels = (await loadHomeSettings(c)).channels
  const today = omskNow().date
  let nOut = 0, nBack = 0
  // Каждый товар встречается в событиях один раз, поэтому открытые задачи достаточно прочитать один раз
  const open = events.length ? ((await svc.listStaffTasks({ status: "open", kind: ["stock_out", "stock_back"] }, { take: 5000 })) as unknown as TaskRow[]) : []
  for (const e of events) {
    const p = byId.get(e.product_id)!
    const mineOpen = open.filter((t) => t.data?.product_id === p.id && untouched(t))
    for (const kind of ["stock_out", "stock_back"] as const) {
      let sizes = kind === "stock_out" ? e.out : e.back
      if (!sizes.length) continue
      // Обратное событие, которое ещё никто не начал делать, гасится: размер вернулся / снова закончился
      const opposite = mineOpen.find((t) => t.kind !== kind)
      if (opposite) {
        const rest = sizesOf(opposite).filter((s) => !sizes.includes(s))
        const gone = sizes.filter((s) => sizesOf(opposite).includes(s))
        sizes = sizes.filter((s) => !gone.includes(s))
        if (gone.length) {
          if (rest.length) await svc.updateStaffTasks({ id: opposite.id, data: { ...opposite.data, sizes: rest, left: e.left, text: partnerText(opposite.kind as "stock_out", p.title, rest, false) } })
          else await svc.updateStaffTasks({ id: opposite.id, status: "canceled", data: { ...opposite.data, canceled: kind === "stock_out" ? "снова закончился" : "снова в наличии" } })
        }
      }
      if (!sizes.length) continue
      const whole = kind === "stock_out" && e.left.length === 0
      const same = mineOpen.find((t) => t.kind === kind)
      if (same) {
        const all = [...new Set([...sizesOf(same), ...sizes])]
        await svc.updateStaffTasks({ id: same.id, title: `${titleOf(kind, whole)}: ${p.title}`, data: { ...same.data, sizes: all, left: e.left, whole, text: partnerText(kind, p.title, all, whole) } })
      } else {
        await svc.createStaffTasks([{
          kind, key: `${kind === "stock_out" ? "out" : "back"}:${p.id}:${Date.now().toString(36)}`, date: today, title: `${titleOf(kind, whole)}: ${p.title}`,
          note: null, assignee: null, checks: checksFor(channels, kind) as unknown as Record<string, unknown>,
          data: { product_id: p.id, handle: p.handle, product_title: p.title, thumbnail: p.thumbnail, sizes, left: e.left, whole, text: partnerText(kind, p.title, sizes, whole) },
        }])
      }
      if (kind === "stock_out") nOut++
      else nBack++
    }
  }
  await svc.putDoc("stock", snapshot)
  if (nOut || nBack) log.info(`«Главная»: закончилось товаров — ${nOut}, снова в наличии — ${nBack}`)
  return { out: nOut, back: nBack }
}
