import { model } from "@medusajs/framework/utils"

/**
 * Оптовый партнёр. Вход — тем же кодом на почту, что и у покупателей; доступ к оптовому разделу — после одобрения в админке.
 * status: pending — заявка на проверке, approved — работает, rejected — отказ, blocked — доступ закрыт.
 */
const WholesalePartner = model.define("wholesale_partner", {
  id: model.id({ prefix: "wp" }).primaryKey(),
  email: model.text().unique(),
  company: model.text(),
  inn: model.text().nullable(),
  contact_name: model.text(),
  phone: model.text(),
  city: model.text(),
  links: model.text().nullable(),
  about: model.text().nullable(),
  status: model.enum(["pending", "approved", "rejected", "blocked"]).default("pending"),
  manager_note: model.text().nullable(),
  approved_at: model.dateTime().nullable(),
  /** Контрагент в МойСклад (создаётся при первой одобренной заявке) */
  ms_counterparty_id: model.text().nullable(),
  /** Дропшиппинг: партнёр продаёт у себя, мы отправляем его покупателям */
  dropship: model.boolean().default(false),
  /** Оплата дроп-заказов: prepay — до отправки, deferred — после отправки, в течение drop_days дней */
  drop_payment: model.enum(["prepay", "deferred"]).default("prepay"),
  drop_days: model.number().default(7),
  /** Лимит неоплаченных дроп-заказов при отсрочке, ₽ (пусто — без лимита) */
  drop_limit: model.float().nullable(),
  /** Дроп-заказы сразу принимаются и уходят в МойСклад с резервом, без ручной проверки */
  drop_auto: model.boolean().default(false),
  /** В заказе есть галочка «Заказ с сайта»: такие заказы — с отсрочкой (drop_days), остальные — по предоплате */
  drop_site_deferred: model.boolean().default(false),
  /** Заказы с сайта без комиссии: партнёр должен полную цену, которую заплатил покупатель (а не свою цену дропа) */
  site_no_commission: model.boolean().default(false),
  /** Заказы по распродаже (скидка покупателю 10–30% или своя): без комиссии партнёру, но с пополнением депозита на выкуп */
  sale_enabled: model.boolean().default(false),
  /**
   * Своя цена в дроп-заказе: партнёр продал дороже/дешевле нашей розницы и сам указывает цену продажи и процент.
   * commission — процент = его комиссия от цены продажи; discount — процент = скидка от нашей розницы, всё сверху — его
   */
  custom_price_enabled: model.boolean().default(false),
  custom_price_mode: model.enum(["commission", "discount"]).default("commission"),
  /** Депозит на выкуп включён: пополняется с распродаж, партнёр видит его в кабинете. Выключен — не начисляется и не показывается */
  deposit_enabled: model.boolean().default(false),
  /** Пополнение депозита с заказа по распродаже: сумма заказа × этот множитель */
  deposit_k: model.float().default(2),
  /** План распродажи за месяц, ₽: набрал — множитель депозита за весь месяц deposit_k_high (задним числом). null — без плана */
  deposit_high_from: model.float().nullable(),
  deposit_k_high: model.float().nullable(),
  /**
   * Распродажа со своей ценой: партнёр указывает цену продажи у каждого товара. Нам — не больше текущей цены на сайте,
   * всё сверху — заработок партнёра во взаимозачёт. Заказ без заработка пополняет депозит (сумма × множитель), с заработком — нет
   */
  sale_own_enabled: model.boolean().default(false),
  /** Распродажа в депозит: «цена на сайте» — с этим промокодом (код акции Medusa). null — без промокода */
  sale_own_promo: model.boolean().default(true),
  /** Можно заказать отправку СДЭК от магазина (без упоминания LAFLAMME) */
  drop_cdek: model.boolean().default(false),
  /** Отправитель в накладной СДЭК (по умолчанию — название партнёра) */
  drop_sender: model.text().nullable(),
  /** Канал продаж в МойСклад для дроп-заказов (по умолчанию — название партнёра) */
  ms_channel: model.text().nullable(),
  /** Условия заказа по брендам: пусто — шаблон по умолчанию, "none" — без условий, иначе id шаблона */
  terms_template_id: model.text().nullable(),
  /** Секрет ссылки на фид товаров */
  feed_token: model.text().nullable(),
})

export default WholesalePartner
