import { textRoute } from "../../../../../../lib/product-texts/http"
import { publishDescription } from "../../../../../../lib/product-texts/product"

/** { description, head } — сотрудник проверил факты: описание на сайт и отметка «проверено» */
export const POST = textRoute("edit", async (req, actor) =>
  publishDescription(req.scope, { productId: req.params.id, description: req.body?.description, head: String(req.body?.head ?? ""), actor }))
