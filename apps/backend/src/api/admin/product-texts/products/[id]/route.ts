import { authOf, textRoute } from "../../../../../lib/product-texts/http"
import { productHistory } from "../../../../../lib/product-texts/product"
import { rightsOf } from "../../../../../lib/product-texts/rights"
import { Skip } from "../../../../../lib/product-texts/write"

/** История текстов товара */
export const GET = textRoute(null, async (req) => {
  const h = await productHistory(req.scope, req.params.id)
  if (!h) throw new Skip("Товар не найден")
  return { ...h, rights: await rightsOf(req.scope, authOf(req)) }
})
