import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { variantStock } from "../../../../../lib/catalog/store-catalog"
import { StockLine as Line, stockAnswer } from "../../../../../lib/catalog/stock-answer"

/**
 * Хватает ли остатка на товары корзины — прямо перед отправкой на оплату.
 * Без этой проверки покупатель мог оплатить вещь, которую за это время продали в магазине:
 * Medusa проверяет остаток только при создании заказа (после оплаты) и тогда отменяет оформление.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "completed_at", "items.variant_id", "items.quantity", "items.product_title", "items.variant_title", "items.title"],
    filters: { id: req.params.id },
  })
  const cart = data[0] as { completed_at?: string | null; items?: Line[] | null } | undefined
  const items = cart?.items ?? []
  // Проверять нечего — это не «всё есть»: витрина не должна отправить такую корзину на оплату (ТЗ, п. 4.3)
  if (!cart || cart.completed_at || !items.length) { res.status(404).json({ message: "Корзина не найдена или пуста" }); return }
  const ids = items.flatMap((i) => (i.variant_id ? [i.variant_id] : []))
  res.json(stockAnswer(items, ids.length ? await variantStock(req.scope, ids) : new Map()))
}
