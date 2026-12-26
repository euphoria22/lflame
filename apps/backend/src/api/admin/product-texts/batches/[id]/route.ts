import { getBatch } from "../../../../../lib/product-texts/batch"
import { textRoute } from "../../../../../lib/product-texts/http"

export const GET = textRoute(null, async (req) => ({ batch: await getBatch(req.scope, req.params.id) }))
