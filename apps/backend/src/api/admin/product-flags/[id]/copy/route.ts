import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { copyToOutlet } from "../../../../../lib/catalog/outlet-copy"

/** Скопировать фото, описание и характеристики с обычной карточки в Outlet-карточку (ТЗ, п. 2.3) */
export async function POST(req: MedusaRequest<{ source_id?: string }>, res: MedusaResponse) {
  const source = typeof req.body?.source_id === "string" ? req.body.source_id : ""
  if (!source) { res.status(400).json({ message: "Выберите обычную карточку" }); return }
  try {
    res.json(await copyToOutlet(req.scope, req.params.id, source))
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
