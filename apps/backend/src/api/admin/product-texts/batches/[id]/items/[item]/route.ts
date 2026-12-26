import { editItem } from "../../../../../../../lib/product-texts/batch"
import { textRoute } from "../../../../../../../lib/product-texts/http"

/** { next, seen, seen_facts } — правка или повторная проверка строки; согласование снимается */
export const POST = textRoute("batch", async (req) => ({ batch: await editItem(req.scope, { batchId: req.params.id, itemId: req.params.item, next: req.body?.next, seen: req.body?.seen, seenFacts: req.body?.seen_facts }) }))
