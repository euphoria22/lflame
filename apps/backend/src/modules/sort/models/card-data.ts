import { model } from "@medusajs/framework/utils"

/**
 * Данные карточки из МоегоСклада только для сортировки: себестоимость (из остатков), коллекция (FW26, SS26) и утеплённость.
 * Отдельная таблица, а не metadata товара: metadata видно через публичный API магазина, закупку показывать нельзя.
 */
const SortCardCost = model.define("sort_card_data", {
  id: model.id({ prefix: "scd" }).primaryKey(),
  product_id: model.text().index(),
  /** ₽ */
  cost_price: model.float().nullable(),
  /** Себестоимость по размерам: { id варианта: ₽ | null }. У размера без себестоимости (например, предзаказ в пути) — null */
  variant_costs: model.json().nullable(),
  collection: model.text().nullable(),
  /** Утеплённость из доп. поля МС: warm, demi, light */
  warmth: model.text().nullable(),
})

export default SortCardCost
