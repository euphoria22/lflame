import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { forcePhoto, keepProduct, loadProduct, processProduct, productPhotos, revertPhoto, revertProduct } from "../../../../lib/photo-bg"

type Body = { action: "process" | "force" | "keep" | "revert" | "force_photo" | "revert_photo"; index?: number }

/**
 * Один товар: process — проверить снова, force — вырезать фон первого фото всё равно, keep — оставить как есть,
 * revert — вернуть все оригиналы; force_photo / revert_photo — заменить фон нейросетью / вернуть оригинал одного фото (index)
 */
export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const p = await loadProduct(req.scope, (req.params as { id: string }).id)
  if (!p) { res.status(404).json({ message: "Товар не найден" }); return }
  const a = req.body?.action
  const index = Number(req.body?.index ?? 0)
  try {
    if (a === "revert") await revertProduct(req.scope, p)
    else if (a === "keep") await keepProduct(req.scope, p)
    else if (a === "force_photo") {
      const result = await forcePhoto(req.scope, p, index)
      if (result !== "cut") { res.status(422).json({ message: "Нейросеть не нашла вещь на этом фото" }); return }
    } else if (a === "revert_photo") await revertPhoto(req.scope, p, index)
    else { res.json({ result: await processProduct(req.scope, p, { force: a === "force" }) }); return }
  } catch (e) {
    res.status(502).json({ message: (e as Error).message }); return
  }
  const fresh = await loadProduct(req.scope, p.id)
  res.json({ ok: true, photos: fresh ? productPhotos(fresh) : [] })
}
