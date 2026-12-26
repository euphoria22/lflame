import { approveBatch } from "../../../../../../lib/product-texts/batch"
import { textRoute } from "../../../../../../lib/product-texts/http"

/** { revision } — согласовать именно ту редакцию, которую владелец видел */
export const POST = textRoute("batch", async (req, actor) => ({ batch: await approveBatch(req.scope, { batchId: req.params.id, revision: req.body?.revision, actor }) }))
