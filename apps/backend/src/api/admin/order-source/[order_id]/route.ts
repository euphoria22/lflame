import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { orderSources } from "../../../../lib/site-stats/order-source"

/** Откуда пришёл покупатель заказа (блок «Откуда пришёл» в карточке заказа) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["id", "display_id", "created_at", "metadata"], filters: { id: (req.params as { order_id: string }).order_id } })
  const o = data[0] as { display_id: number | string; created_at: string; metadata: Record<string, unknown> | null } | undefined
  if (!o) { res.status(404).json({ message: "Заказ не найден" }); return }
  const map = await orderSources(req.scope, [{ display_id: Number(o.display_id), created_at: o.created_at, metadata: o.metadata }])
  res.json({ source: map.get(Number(o.display_id)) })
}
