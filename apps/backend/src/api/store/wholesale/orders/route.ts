import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { approvedPartner } from "../../../../lib/wholesale/auth"
import { ws } from "../../../../lib/wholesale/core"
import { dropEditable, receiptEditable, recipientEditable, trackUrl } from "../../../../lib/wholesale/dropship"
import { orderMoney } from "../../../../lib/wholesale/settlement"
import { createOrder, DROP_STATUS_LABEL, ItemInput, PAYMENT_LABEL, STATUS_LABEL } from "../../../../lib/wholesale/orders"
import { Payment } from "../../../../lib/wholesale/pricing"

type Q = { kind?: string; q?: string; month?: string; status?: string; limit?: string }

/**
 * Поиск дроп-заказов партнёра: номер, свой номер, получатель, модель/бренд/артикул; месяц (по Москве); статус.
 * status: active — в работе, label — нужна накладная, shipped — отправлены, canceled — отменены.
 */
async function findIds(req: AuthenticatedMedusaRequest, partnerId: string, f: Q) {
  const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const where: string[] = [`o.deleted_at is null`, `o.partner_id = ?`]
  const args: (string | number)[] = [partnerId]
  if (f.kind === "dropship" || f.kind === "wholesale") { where.push(`o.kind = ?`); args.push(f.kind) }
  if (f.month && /^\d{4}-\d{2}$/.test(f.month)) { where.push(`to_char(o.created_at at time zone 'Europe/Moscow', 'YYYY-MM') = ?`); args.push(f.month) }
  if (f.status === "active") where.push(`o.status in ('new','approved','confirmed','paid')`)
  if (f.status === "shipped" || f.status === "canceled") { where.push(`o.status = ?`); args.push(f.status) }
  if (f.status === "label") where.push(`o.status in ('new','approved','confirmed','paid') and o.shipping = 'own' and not exists (select 1 from wholesale_label l where l.order_id = o.id and l.kind = 'label' and l.deleted_at is null)`)
  const q = (f.q ?? "").trim().slice(0, 80)
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`
    where.push(`(o.number::text = ? or o.partner_ref ilike ? or o.recipient::text ilike ? or o.track_number ilike ? or exists (select 1 from wholesale_order_item i where i.order_id = o.id and i.deleted_at is null and (i.title ilike ? or i.brand ilike ? or i.sku ilike ?)))`)
    args.push(q.replace(/\D/g, "") || "-", like, like, like, like, like, like)
  }
  const rows = (await pg.raw(`select o.id from wholesale_order o where ${where.join(" and ")} order by o.created_at desc limit 5000`, args)).rows as { id: string }[]
  return rows.map((r) => r.id)
}

/** Заявки партнёра с составом. С параметрами (kind, q, month, status, limit) — поиск, итоги по найденному и список месяцев */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const f = (req.query ?? {}) as Q
  const filtered = Boolean(f.kind || f.q || f.month || f.status || f.limit)
  const ids = filtered ? await findIds(req, p.id, f) : null
  const limit = Math.min(500, Math.max(1, Number(f.limit) || 30))
  const orders = ids
    ? (ids.length ? await ws(req.scope).listWholesaleOrders({ id: ids.slice(0, limit) }, { take: limit, order: { created_at: "DESC" } }) : [])
    : await ws(req.scope).listWholesaleOrders({ partner_id: p.id }, { take: 200, order: { created_at: "DESC" } })
  const items = orders.length ? await ws(req.scope).listWholesaleOrderItems({ order_id: orders.map((o) => o.id) }, { take: 10000 }) : []
  const files = orders.length ? await ws(req.scope).listWholesaleLabels({ order_id: orders.map((o) => o.id) }, { select: ["id", "order_id", "kind", "by", "name", "created_at"], take: 10000 }) : []
  const labels = new Set(files.filter((f) => f.kind === "label").map((f) => f.order_id))
  const receipts = (id: string) => files.filter((f) => f.kind === "receipt" && f.order_id === id).length
  // Итоги по всему найденному (не только по показанным): продажи и заработок без отменённых, список месяцев для фильтра
  let found: { total: number; sales: number; earn: number; months: string[] } | undefined
  if (ids) {
    const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const all = ids.length ? (await ws(req.scope).listWholesaleOrders({ id: ids }, { take: ids.length })).filter((o) => o.status !== "canceled") : []
    const allItems = all.length ? await ws(req.scope).listWholesaleOrderItems({ order_id: all.map((o) => o.id) }, { take: 50000 }) : []
    const by = new Map<string, typeof allItems>()
    for (const i of allItems) by.set(i.order_id, [...(by.get(i.order_id) ?? []), i])
    let sales = 0, earn = 0
    for (const o of all) { const m = orderMoney(o as never, (by.get(o.id) ?? []) as never); sales += m.retail; earn += m.commission }
    const months = ((await pg.raw(`select distinct to_char(created_at at time zone 'Europe/Moscow', 'YYYY-MM') as m from wholesale_order where deleted_at is null and partner_id = ? ${f.kind === "dropship" || f.kind === "wholesale" ? "and kind = ?" : ""} order by m desc`, f.kind === "dropship" || f.kind === "wholesale" ? [p.id, f.kind] : [p.id])).rows as { m: string }[]).map((r) => r.m)
    found = { total: ids.length, sales: Math.round(sales), earn: Math.round(earn), months }
  }
  res.json({
    ...(found ? { found } : {}),
    orders: orders.map((o) => ({
      id: o.id, number: o.number, kind: o.kind, status: o.status, fake: o.fake, receipts: receipts(o.id),
      // Свои чеки партнёр может заменить или удалить, пока оплата не подтверждена
      receipts_editable: !receiptEditable(o as never),
      // Чеки (партнёра и от магазина) — со ссылкой на скачивание
      files: files.filter((f) => f.order_id === o.id && f.kind === "receipt").map((f) => ({ id: f.id, by: f.by, name: f.name, created_at: f.created_at })),
      status_label: o.fake ? (o.status === "shipped" ? "Чек не подтверждён — ждём оплату" : "Отменён: чек не прошёл проверку") : (o.kind === "dropship" ? DROP_STATUS_LABEL : STATUS_LABEL)[o.status as keyof typeof STATUS_LABEL],
      ...(o.kind === "dropship" ? {
        drop: {
          recipient: o.recipient, shipping: o.shipping, carrier: o.carrier ?? null, partner_ref: o.partner_ref, delivery_cost: o.delivery_cost,
          track_number: o.track_number, track_url: trackUrl(o.track_number), paid_at: o.paid_at, due_at: o.due_at, has_label: labels.has(o.id),
          deferred: o.deferred, from_site: o.from_site, settled_at: o.settled_at, editable: dropEditable(o as never), recipient_editable: recipientEditable(o as never),
          money: orderMoney(o as never, items.filter((i) => i.order_id === o.id) as never),
        },
      } : {}),
      returned_total: o.returned_total ?? 0, refunded_at: o.refunded_at ?? null,
      payment: o.payment, payment_label: PAYMENT_LABEL[o.payment as Payment], comment: o.comment, total: o.total, units: o.units,
      created_at: o.created_at, updated_at: o.updated_at,
      items: items.filter((i) => i.order_id === o.id).sort((a, b) => `${a.brand} ${a.title} ${a.size}`.localeCompare(`${b.brand} ${b.title} ${b.size}`)).map((i) => ({ title: i.title, brand: i.brand, size: i.size, handle: i.handle, image: i.image, qty: i.qty, price: i.price, retail_price: i.retail_price, deposit: Boolean(i.deposit), returned_qty: i.returned_qty ?? 0 })),
    })),
  })
}

export async function POST(req: AuthenticatedMedusaRequest<{ payment: Payment; comment?: string; items: ItemInput[] }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const order = await createOrder(req.scope, p, req.body)
  res.json({ order: { id: order.id, number: order.number } })
}
