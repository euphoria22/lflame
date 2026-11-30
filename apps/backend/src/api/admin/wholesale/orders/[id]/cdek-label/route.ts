import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ws } from "../../../../../../lib/wholesale/core"
import { dropLabelPdf } from "../../../../../../lib/wholesale/dropship"

/** Ярлык СДЭК для дроп-заказа (PDF) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const [o] = await ws(req.scope).listWholesaleOrders({ id: (req.params as { id: string }).id })
  if (!o?.cdek_uuid) { res.status(404).json({ message: "Заказа в СДЭК нет" }); return }
  const pdf = await dropLabelPdf(o.cdek_uuid)
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `inline; filename="sdek-${o.number}.pdf"`)
  res.send(Buffer.from(pdf))
}
