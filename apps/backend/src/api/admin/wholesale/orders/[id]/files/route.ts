import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { attachFile, orderFiles } from "../../../../../../lib/wholesale/dropship"

/** Магазин прикладывает чек к заказу партнёра — партнёр увидит и скачает его в кабинете */
export async function POST(req: MedusaRequest<{ data?: string; name?: string }>, res: MedusaResponse) {
  const id = (req.params as { id: string }).id
  await attachFile(req.scope, id, req.body ?? {}, "Менеджер", { kind: "receipt", by: "shop" })
  res.json({ files: await orderFiles(req.scope, id) })
}
