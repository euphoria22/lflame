import { textRoute } from "../../../../lib/product-texts/http"
import { sourceTexts } from "../../../../lib/product-texts/product"

/** Исходные описания и данные товаров — основа для файла партии. Только владельцу, как и сами партии */
export const GET = textRoute("batch", async (req) => ({ at: new Date().toISOString(), items: await sourceTexts(req.scope) }))
