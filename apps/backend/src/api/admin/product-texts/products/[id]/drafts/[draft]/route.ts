import { nameOf } from "../../../../../../../lib/access/guard"
import { authOf, textRoute } from "../../../../../../../lib/product-texts/http"
import { resolveDraft } from "../../../../../../../lib/product-texts/product"
import { rightsOf } from "../../../../../../../lib/product-texts/rights"

/** { action: "apply" | "drop", seen } — отложенный вариант: поставить на сайт (нужно право менять) или убрать (свой — всегда) */
export const POST = textRoute(null, async (req) => {
  const auth = authOf(req), id = auth?.actor_id ?? ""
  return resolveDraft(req.scope, {
    productId: req.params.id, draftId: req.params.draft, action: req.body?.action, seen: req.body?.seen,
    actor: { id, name: await nameOf(req.scope, id) }, edit: await rightsOf(req.scope, auth).then((r) => r.edit, () => false),
  })
})
