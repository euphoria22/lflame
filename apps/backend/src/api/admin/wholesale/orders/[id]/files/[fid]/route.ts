import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { getFile } from "../../../../../../../lib/wholesale/dropship"

/** Файл заказа: накладная или чек об оплате */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const { id, fid } = req.params as { id: string; fid: string }
  const f = await getFile(req.scope, id, fid)
  if (!f) { res.status(404).json({ message: "Файл не найден" }); return }
  res.setHeader("Content-Type", f.mime)
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`)
  res.send(f.data)
}
