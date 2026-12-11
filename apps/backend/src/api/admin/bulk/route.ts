import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { applyBulk, listBulk } from "../../../lib/catalog/bulk-edit"

/** Массовое редактирование товаров (ТЗ, п. 9.7). Доступ — раздел «Товары» */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ products: await listBulk(req.scope) })
}

/** { changes: [{ id, description?, specs?, seo_title?, seo_description?, outlet_note?, warmth? }], flags?: { ids, set } } */
export async function POST(req: MedusaRequest<{ changes?: Record<string, unknown>[]; flags?: { ids?: unknown; set?: Record<string, boolean> } }>, res: MedusaResponse) {
  try {
    res.json(await applyBulk(req.scope, Array.isArray(req.body?.changes) ? req.body.changes : [], req.body?.flags))
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
