import { model } from "@medusajs/framework/utils"

/**
 * Оптовая заявка. Статусы: new — пришла, approved — одобрена и зарезервирована в МС, confirmed — состав и цены согласованы,
 * paid — оплачена, shipped — отгружена, canceled — отменена.
 * payment: cash — физлицо (цена без наценки), transfer — юрлицо, перевод на счёт (+ наценка из настроек).
 */
export const WholesaleOrder = model.define("wholesale_order", {
  id: model.id({ prefix: "wo" }).primaryKey(),
  number: model.number().unique(),
  partner_id: model.text().index(),
  status: model.enum(["new", "approved", "confirmed", "paid", "shipped", "canceled"]).default("new"),
  payment: model.enum(["cash", "transfer"]),
  comment: model.text().nullable(),
  manager_note: model.text().nullable(),
  total: model.float().default(0),
  units: model.number().default(0),
  ms_order_id: model.text().nullable(),
  /** Когда заказ в МС менялся в последний раз (по данным МС): чтобы не перезаписывать свежие правки */
  ms_updated: model.text().nullable(),
  ms_error: model.text().nullable(),
  /** Когда резерв в МС поставлен или изменён (выгрузка заказа): до следующей сверки остатков эти штуки вычитаются из остатка сайта */
  ms_reserved_at: model.dateTime().nullable(),
  /** История: [{ at, who, text }] */
  history: model.json().nullable(),
  /** wholesale — оптовая заявка, dropship — заказ покупателя партнёра, отправляем мы */
  kind: model.enum(["wholesale", "dropship"]).default("wholesale"),
  /** Дроп: получатель { name, phone, email, city, city_code, pvz_code, pvz_address, address, delivery: pvz|door } */
  recipient: model.json().nullable(),
  /** Дроп: own — накладная партнёра, cdek — отправка СДЭК от магазина */
  shipping: model.enum(["own", "cdek"]).nullable(),
  /** Номер заказа у партнёра */
  partner_ref: model.text().nullable(),
  /** Стоимость доставки СДЭК, которую оплачивает партнёр, ₽ */
  delivery_cost: model.float().default(0),
  /** Отправляем сами другой службой (Почта России и т. п.) — название; цена доставки задаётся вручную */
  carrier: model.text().nullable(),
  track_number: model.text().nullable(),
  cdek_uuid: model.text().nullable(),
  /** Когда партнёр оплатил; до какого числа оплатить (отсрочка) */
  paid_at: model.dateTime().nullable(),
  due_at: model.dateTime().nullable(),
  /** Дроп: оплата после отправки (отсрочка); иначе предоплата. Ставится при заказе по условиям партнёра */
  deferred: model.boolean().default(false),
  /** Дроп: партнёр отметил «Заказ с сайта» */
  from_site: model.boolean().default(false),
  /** Когда отправили (для взаиморасчёта за период) и когда заказ вошёл во взаимозачёт с партнёром */
  shipped_at: model.dateTime().nullable(),
  /** Распродажа: скидка покупателю от розницы, %; множитель депозита на момент заказа */
  /** Без комиссии партнёру: он должен полную цену (ставится по условиям партнёра, можно поменять в заказе) */
  no_commission: model.boolean().default(false),
  /** Загружен из МойСклад (старый заказ): сайт его в МС не меняет и правки оттуда не забирает */
  imported: model.boolean().default(false),
  sale_pct: model.float().nullable(),
  deposit_k: model.float().nullable(),
  /** Распродажа со своей ценой (см. partner.sale_own_enabled): price — нам, retail_price — цена продажи партнёра */
  sale_own: model.boolean().default(false),
  settled_at: model.dateTime().nullable(),
  /** Возвраты: сумма возвращённого товара, ₽; когда партнёру вернули деньги (если заказ был оплачен) */
  returned_total: model.float().default(0),
  refunded_at: model.dateTime().nullable(),
  /** Своя цена партнёра: процент и как он считается (см. partner.custom_price_mode); заработок партнёра — в депозит, а не во взаимозачёт */
  custom_pct: model.float().nullable(),
  custom_mode: model.enum(["commission", "discount"]).nullable(),
  custom_deposit: model.boolean().default(false),
  /** Фейк: партнёр прислал поддельный чек — заказ отменён (или, если уже отправлен, оплата снята) */
  fake: model.boolean().default(false),
})

/** Файлы к заказу партнёра: накладная (дроп) и чеки об оплате (опт и дроп), PDF или картинка. Отдельно от заказа: файлы не публикуются */
export const WholesaleLabel = model.define("wholesale_label", {
  id: model.id({ prefix: "wl" }).primaryKey(),
  order_id: model.text().index(),
  /** label — накладная партнёра (одна, заменяется), receipt — чек об оплате (можно несколько) */
  kind: model.enum(["label", "receipt"]).default("label"),
  /** Кто приложил: партнёр или магазин (чек из админки — партнёр видит и скачивает) */
  by: model.enum(["partner", "shop"]).default("partner"),
  name: model.text(),
  mime: model.text(),
  data: model.text(),
})

export const WholesaleOrderItem = model.define("wholesale_order_item", {
  id: model.id({ prefix: "woi" }).primaryKey(),
  order_id: model.text().index(),
  variant_id: model.text().nullable(),
  product_id: model.text().nullable(),
  handle: model.text().nullable(),
  title: model.text(),
  brand: model.text().nullable(),
  size: model.text().nullable(),
  sku: model.text().nullable(),
  image: model.text().nullable(),
  qty: model.number(),
  /** Цена за штуку для выбранного способа оплаты, ₽ */
  price: model.float(),
  retail_price: model.float().nullable(),
  /** Позиция в МС (модификация или товар): для сопоставления при синхронизации */
  ms_assortment: model.text().nullable(),
  /** Сколько штук вернули (частичный или полный возврат) */
  returned_qty: model.number().default(0),
  /** Распродажа в депозит (ТЗ, п. 9.10): товар идёт в депозит (нам — не больше цены на сайте). false — обычная продажа с заработком */
  deposit: model.boolean().default(false),
})
