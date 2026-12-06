import { model } from "@medusajs/framework/utils"

/**
 * Акция (распродажа): цены из таблицы ставятся товарам на сайте на время акции.
 * Исходные цены запоминаются в позициях — по окончании (или кнопкой) всё возвращается как было.
 */
export const SaleCampaign = model.define("sale_campaign", {
  id: model.id({ prefix: "cmp" }).primaryKey(),
  name: model.text(),
  /** scheduled — ждёт даты начала; active — цены акции на сайте; ended — цены возвращены */
  status: model.enum(["scheduled", "active", "ended"]).default("active"),
  /** Когда поставить цены (для запланированной акции) */
  starts_at: model.dateTime().nullable(),
  /** Настройки: наценка, округление, мин. скидка, исключённые бренды, Club, промокоды, цены b2b (см. lib/campaign) */
  settings: model.json().nullable(),
  /** Когда вернуть цены автоматически (проверяется раз в час) */
  ends_at: model.dateTime().nullable(),
  ended_at: model.dateTime().nullable(),
  /** Итог запуска: сколько моделей/размеров, что не нашлось */
  stats: model.json().nullable(),
  /** Загруженная таблица: имя файла и строки (модель, цена до, цена акции) — чтобы запустить акцию ещё раз */
  source: model.json().nullable(),
})

/** Размер в акции: цена до акции (её вернём), цена акции, «старая цена» для зачёркивания */
export const SaleCampaignItem = model.define("sale_campaign_item", {
  id: model.id({ prefix: "cmpi" }).primaryKey(),
  campaign_id: model.text().index(),
  variant_id: model.text().index(),
  product_id: model.text(),
  title: model.text(),
  old_price: model.float(),
  old_compare_at: model.float().nullable(),
  new_price: model.float(),
  new_compare_at: model.float().nullable(),
  /** Цена по промокоду акции (секретная, из таблицы); null — по промокоду не дешевле */
  promo_price: model.float().nullable(),
})
