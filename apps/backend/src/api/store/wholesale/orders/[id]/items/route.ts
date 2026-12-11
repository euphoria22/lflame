import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { approvedPartner } from "../../../../../../lib/wholesale/auth"
import { dropEditable, editDropByPartner } from "../../../../../../lib/wholesale/dropship"
import { orderWithItems } from "../../../../../../lib/wholesale/orders"

type Body = { items?: { variant_id?: string; qty?: number; sale?: number | null; deposit?: boolean }[] }

const view = (d: NonNullable<Awaited<ReturnType<typeof orderWithItems>>>) => ({
  order: {
    id: d.order.id, number: d.order.number, status: d.order.status, sale_own: Boolean(d.order.sale_own), from_site: d.order.from_site,
    shipping: d.order.shipping, delivery_cost: d.order.delivery_cost, editable: dropEditable(d.order),
  },
  items: d.items.map((i) => ({ variant_id: i.variant_id, title: i.title, brand: i.brand, size: i.size, image: i.image, handle: i.handle, qty: i.qty, price: i.price, retail_price: i.retail_price, deposit: Boolean(i.deposit) })),
})

/** Состав дроп-заказа для правки партнёром (ТЗ, п. 9.10) */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const d = await orderWithItems(req.scope, (req.params as { id: string }).id)
  if (!d || d.order.partner_id !== p.id || d.order.kind !== "dropship") throw new MedusaError(MedusaError.Types.NOT_FOUND, "Заказ не найден")
  res.json(view(d))
}

/** Новый состав: все товары заказа с количеством и ценой продажи */
export async function POST(req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  const d = await editDropByPartner(req.scope, p, (req.params as { id: string }).id, req.body ?? {})
  res.json(view(d!))
}
