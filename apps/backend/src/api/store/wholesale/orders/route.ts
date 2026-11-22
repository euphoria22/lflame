import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../lib/wholesale/auth"
import { ws } from "../../../../lib/wholesale/core"
import { createOrder, ItemInput, PAYMENT_LABEL, STATUS_LABEL } from "../../../../lib/wholesale/orders"
import { Payment } from "../../../../lib/wholesale/pricing"

/** Заявки партнёра с составом */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const orders = await ws(req.scope).listWholesaleOrders({ partner_id: p.id }, { take: 200, order: { created_at: "DESC" } })
  const items = orders.length ? await ws(req.scope).listWholesaleOrderItems({ order_id: orders.map((o) => o.id) }, { take: 10000 }) : []
  res.json({
    orders: orders.map((o) => ({
      id: o.id, number: o.number, status: o.status, status_label: STATUS_LABEL[o.status as keyof typeof STATUS_LABEL],
      payment: o.payment, payment_label: PAYMENT_LABEL[o.payment as Payment], comment: o.comment, total: o.total, units: o.units,
      created_at: o.created_at, updated_at: o.updated_at,
      items: items.filter((i) => i.order_id === o.id).sort((a, b) => `${a.brand} ${a.title} ${a.size}`.localeCompare(`${b.brand} ${b.title} ${b.size}`)).map((i) => ({ title: i.title, brand: i.brand, size: i.size, handle: i.handle, image: i.image, qty: i.qty, price: i.price, retail_price: i.retail_price })),
    })),
  })
}

export async function POST(req: AuthenticatedMedusaRequest<{ payment: Payment; comment?: string; items: ItemInput[] }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const order = await createOrder(req.scope, p, req.body)
  res.json({ order: { id: order.id, number: order.number } })
}
