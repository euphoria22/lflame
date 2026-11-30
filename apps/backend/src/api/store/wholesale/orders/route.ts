import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../lib/wholesale/auth"
import { ws } from "../../../../lib/wholesale/core"
import { trackUrl } from "../../../../lib/wholesale/dropship"
import { orderMoney } from "../../../../lib/wholesale/settlement"
import { createOrder, DROP_STATUS_LABEL, ItemInput, PAYMENT_LABEL, STATUS_LABEL } from "../../../../lib/wholesale/orders"
import { Payment } from "../../../../lib/wholesale/pricing"

/** Заявки партнёра с составом */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const orders = await ws(req.scope).listWholesaleOrders({ partner_id: p.id }, { take: 200, order: { created_at: "DESC" } })
  const items = orders.length ? await ws(req.scope).listWholesaleOrderItems({ order_id: orders.map((o) => o.id) }, { take: 10000 }) : []
  const labels = new Set(orders.length ? (await ws(req.scope).listWholesaleLabels({ order_id: orders.map((o) => o.id) }, { select: ["order_id"], take: 10000 })).map((l) => l.order_id) : [])
  res.json({
    orders: orders.map((o) => ({
      id: o.id, number: o.number, kind: o.kind, status: o.status,
      status_label: (o.kind === "dropship" ? DROP_STATUS_LABEL : STATUS_LABEL)[o.status as keyof typeof STATUS_LABEL],
      ...(o.kind === "dropship" ? {
        drop: {
          recipient: o.recipient, shipping: o.shipping, partner_ref: o.partner_ref, delivery_cost: o.delivery_cost,
          track_number: o.track_number, track_url: trackUrl(o.track_number), paid_at: o.paid_at, due_at: o.due_at, has_label: labels.has(o.id),
          deferred: o.deferred, from_site: o.from_site, settled_at: o.settled_at,
          money: orderMoney(o as never, items.filter((i) => i.order_id === o.id) as never),
        },
      } : {}),
      returned_total: o.returned_total ?? 0, refunded_at: o.refunded_at ?? null,
      payment: o.payment, payment_label: PAYMENT_LABEL[o.payment as Payment], comment: o.comment, total: o.total, units: o.units,
      created_at: o.created_at, updated_at: o.updated_at,
      items: items.filter((i) => i.order_id === o.id).sort((a, b) => `${a.brand} ${a.title} ${a.size}`.localeCompare(`${b.brand} ${b.title} ${b.size}`)).map((i) => ({ title: i.title, brand: i.brand, size: i.size, handle: i.handle, image: i.image, qty: i.qty, price: i.price, retail_price: i.retail_price, returned_qty: i.returned_qty ?? 0 })),
    })),
  })
}

export async function POST(req: AuthenticatedMedusaRequest<{ payment: Payment; comment?: string; items: ItemInput[] }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const order = await createOrder(req.scope, p, req.body)
  res.json({ order: { id: order.id, number: order.number } })
}
