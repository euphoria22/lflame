import { textRoute } from "../../../../../../lib/product-texts/http"
import { restoreVersion } from "../../../../../../lib/product-texts/product"

/** { version_id, head, fields? } — head: последняя версия, которую видел сотрудник; без fields возвращается только описание */
export const POST = textRoute("edit", async (req, actor) =>
  restoreVersion(req.scope, { productId: req.params.id, versionId: String(req.body?.version_id ?? ""), head: String(req.body?.head ?? ""), fields: req.body?.fields, actor }))
