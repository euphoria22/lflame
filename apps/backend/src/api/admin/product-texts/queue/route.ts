import { textQueue } from "../../../../lib/product-texts/product"
import { authOf, textRoute } from "../../../../lib/product-texts/http"
import { rightsOf } from "../../../../lib/product-texts/rights"
import { historyState } from "../../../../lib/product-texts/check"

/** «Нужно описание» (ТЗ, п. 9.12) + права сотрудника и состояние истории */
export const GET = textRoute(null, async (req) => ({ products: await textQueue(req.scope), rights: await rightsOf(req.scope, authOf(req)), history: await historyState(req.scope) }))
