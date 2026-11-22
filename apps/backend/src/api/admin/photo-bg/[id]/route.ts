import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { keepProduct, loadProduct, processProduct, revertProduct } from "../../../../lib/photo-bg"

/** Один товар: process — проверить снова, force — вырезать фон всё равно, keep — оставить как есть, revert — вернуть оригинал */
export async function POST(req: MedusaRequest<{ action: "process" | "force" | "keep" | "revert" }>, res: MedusaResponse) {
  const p = await loadProduct(req.scope, (req.params as { id: string }).id)
  if (!p) { res.status(404).json({ message: "Товар не найден" }); return }
  const a = req.body?.action
  if (a === "revert") await revertProduct(req.scope, p)
  else if (a === "keep") await keepProduct(req.scope, p)
  else res.json({ result: await processProduct(req.scope, p, { force: a === "force" }) })
  if (!res.headersSent) res.json({ ok: true })
}
