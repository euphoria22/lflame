import { createBatch, listBatches } from "../../../../lib/product-texts/batch"
import { authOf, textRoute } from "../../../../lib/product-texts/http"
import { rightsOf } from "../../../../lib/product-texts/rights"

export const GET = textRoute(null, async (req) => ({ batches: await listBatches(req.scope), rights: await rightsOf(req.scope, authOf(req)) }))

/** { name, items: [{ handle | id, next, old? }] } — черновик, на сайт не попадает */
export const POST = textRoute("batch", async (req, actor) => ({ batch: await createBatch(req.scope, { name: req.body?.name, items: req.body?.items, actor }) }))
