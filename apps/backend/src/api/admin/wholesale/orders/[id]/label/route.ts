import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getLabel } from "../../../../../../lib/wholesale/dropship"

/** Накладная, которую приложил партнёр */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const l = await getLabel(req.scope, (req.params as { id: string }).id)
  if (!l) { res.status(404).json({ message: "Накладной нет" }); return }
  res.setHeader("Content-Type", l.mime)
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(l.name)}`)
  res.send(l.data)
}
