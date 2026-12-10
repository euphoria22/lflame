import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { fail, ownerOnly } from "../../../../../../lib/salary/http"
import { productReceipts } from "../../../../../../lib/salary/ms-receipts"

/** Оприходования и приёмки МС с товаром и его ценой в них — чтобы найти, где себестоимость 0 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  if (!(await ownerOnly(req, res))) return
  try {
    res.json({ receipts: await productReceipts(req.scope, req.params.product) })
  } catch (e) {
    fail(res, e)
  }
}
