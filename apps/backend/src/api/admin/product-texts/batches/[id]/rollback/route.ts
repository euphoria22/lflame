import { rollbackBatch } from "../../../../../../lib/product-texts/batch"
import { textRoute } from "../../../../../../lib/product-texts/http"

/** { item_ids? } — без списка откатывается вся партия */
export const POST = textRoute("batch", async (req, actor) => rollbackBatch(req.scope, { batchId: req.params.id, itemIds: req.body?.item_ids, actor }))
