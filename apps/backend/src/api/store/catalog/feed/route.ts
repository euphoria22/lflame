import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { loadFeedDetails } from "../../../../lib/catalog/store-catalog"

/** Для товарных выгрузок витрины: описания, характеристики и штрихкоды производителя (ТЗ, п. 7.13). Кэшируется на стороне витрины. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ products: await loadFeedDetails(req.scope) })
}
