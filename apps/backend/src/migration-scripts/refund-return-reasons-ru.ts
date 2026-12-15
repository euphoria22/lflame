import { MedusaContainer } from "@medusajs/framework"
import { Modules } from "@medusajs/framework/utils"

/**
 * Типовые причины на русском: возврат денег («Платежи» → «Возврат») и возврат товара («Создать возврат»).
 * Три английские причины Medusa переводятся, недостающие добавляются; свои, добавленные в настройках, не трогаем.
 * Выполняется один раз при `medusa db:migrate`. Менять список — «Настройки → Причины возврата».
 */
const REFUND: { code: string; label: string; description: string }[] = [
  { code: "customer_return", label: "Покупатель вернул товар", description: "Вещь вернули — деньги за неё" },
  { code: "order_canceled", label: "Отмена заказа", description: "Заказ отменён до отправки" },
  { code: "order_changed", label: "Заказ изменён, сумма уменьшилась", description: "Убрали вещь или поменяли на дешёвую" },
  { code: "out_of_stock", label: "Товара нет в наличии", description: "Не нашли вещь при сборке" },
  { code: "shipping_issue", label: "Проблема с доставкой", description: "Посылка потеряна, повреждена или не доставлена" },
  { code: "shipping_refund", label: "Возврат стоимости доставки", description: "Сменили доставку на более дешёвую или самовывоз" },
  { code: "defect", label: "Брак", description: "Вещь с дефектом" },
  { code: "pricing_error", label: "Ошибка в цене", description: "На сайте была неверная цена" },
  { code: "customer_care_adjustment", label: "Компенсация покупателю", description: "Жест доброй воли: задержка, неудобство" },
  { code: "duplicate_payment", label: "Двойная оплата", description: "Покупатель оплатил заказ дважды" },
]

const RETURN: { value: string; label: string; description: string }[] = [
  { value: "size", label: "Не подошёл размер", description: "Мал или велик" },
  { value: "fit", label: "Не подошёл фасон или посадка", description: "" },
  { value: "not_as_expected", label: "Не понравилось / не как на фото", description: "Цвет, материал, вид" },
  { value: "defect", label: "Брак", description: "Дефект, повреждение" },
  { value: "wrong_item", label: "Прислали не тот товар", description: "Ошибка при сборке" },
  { value: "changed_mind", label: "Передумал", description: "" },
  { value: "late", label: "Долгая доставка", description: "" },
  { value: "other", label: "Другое", description: "" },
]

type Svc = {
  listRefundReasons(f: Record<string, unknown>, c?: Record<string, unknown>): Promise<{ id: string; code: string }[]>
  createRefundReasons(d: { code: string; label: string; description?: string }[]): Promise<unknown>
  updateRefundReasons(d: { id: string; label: string; description?: string }[]): Promise<unknown>
}
type OrderSvc = {
  listReturnReasons(f: Record<string, unknown>, c?: Record<string, unknown>): Promise<{ id: string; value: string }[]>
  createReturnReasons(d: { value: string; label: string; description?: string }[]): Promise<unknown>
}

export default async function refundReturnReasonsRu({ container }: { container: MedusaContainer }) {
  const payments = container.resolve(Modules.PAYMENT) as unknown as Svc
  const existing = new Map((await payments.listRefundReasons({}, { take: 1000 })).map((r) => [r.code, r.id]))
  const update = REFUND.filter((r) => existing.has(r.code)).map((r) => ({ id: existing.get(r.code)!, label: r.label, description: r.description }))
  const create = REFUND.filter((r) => !existing.has(r.code))
  if (update.length) await payments.updateRefundReasons(update)
  if (create.length) await payments.createRefundReasons(create)

  const orders = container.resolve(Modules.ORDER) as unknown as OrderSvc
  const have = new Set((await orders.listReturnReasons({}, { take: 1000 })).map((r) => r.value))
  const add = RETURN.filter((r) => !have.has(r.value)).map((r) => ({ ...r, description: r.description || undefined }))
  if (add.length) await orders.createReturnReasons(add)
}
