import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { nameOf } from "../../../lib/access/guard"
import { applyBulk, listBulk } from "../../../lib/catalog/bulk-edit"

/** Массовое редактирование товаров (ТЗ, п. 9.7). Доступ — раздел «Товары» */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ products: await listBulk(req.scope) })
}

/** { changes: [{ id, description?, specs?, seo_title?, seo_description?, outlet_note?, warmth?, base? }], flags?: { ids, set } } → { updated, flagged, conflicts }. base — тексты, которые были в таблице до правки */
export async function POST(req: MedusaRequest<{ changes?: Record<string, unknown>[]; flags?: { ids?: unknown; set?: Record<string, boolean> } }>, res: MedusaResponse) {
  const id = (req as { auth_context?: { actor_id?: string } }).auth_context?.actor_id ?? ""
  try {
    res.json(await applyBulk(req.scope, Array.isArray(req.body?.changes) ? req.body.changes : [], req.body?.flags, async () => ({ id, name: await nameOf(req.scope, id) })))
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
