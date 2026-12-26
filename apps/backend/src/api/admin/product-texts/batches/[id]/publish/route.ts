import { publishBatch } from "../../../../../../lib/product-texts/batch"
import { textRoute } from "../../../../../../lib/product-texts/http"

/** { revision } → отчёт: записано, пропущено, ошибки, уже было */
export const POST = textRoute("batch", async (req, actor) => publishBatch(req.scope, { batchId: req.params.id, revision: req.body?.revision, actor }))
