import { model } from "@medusajs/framework/utils"

/** Настройки опта (одна строка id = "default") */
const WholesaleConfig = model.define("wholesale_config", {
  id: model.text().primaryKey(),
  /** Наценка за оплату переводом на счёт юрлица, % */
  transfer_pct: model.float().default(10),
  /** Если закупка не заполнена в МС: скидка от розницы, % */
  no_cost_discount_pct: model.float().default(30),
  /** Минимальная сумма заявки, ₽ (0 — без ограничения) */
  min_order: model.float().default(0),
  /** Округление оптовой цены вверх до, ₽ */
  rounding: model.number().default(10),
})

export default WholesaleConfig
