import { sectionOf } from "./sections"

/**
 * Человеческое описание действия для журнала (ТЗ, п. 9.3): «Заказ: создано отправление».
 * Правила сверху вниз — первое подходящее. Нет правила — «Раздел: изменение (адрес)».
 */

type Rule = [RegExp, string, ("DELETE" | "POST")?]
const ID = "([^/?]+)"

const RULES: Rule[] = [
  [new RegExp(`^/admin/orders/${ID}/fulfillments/${ID}/shipments`), "Заказ: отмечено «отправлено»"],
  [new RegExp(`^/admin/orders/${ID}/fulfillments/${ID}/mark-as-delivered`), "Заказ: отмечено «доставлено»"],
  [new RegExp(`^/admin/orders/${ID}/fulfillments/${ID}/cancel`), "Заказ: отменено отправление"],
  [new RegExp(`^/admin/orders/${ID}/fulfillments`), "Заказ: создано отправление"],
  [new RegExp(`^/admin/orders/${ID}/cancel`), "Заказ: отменён"],
  [new RegExp(`^/admin/orders/${ID}/complete`), "Заказ: завершён"],
  [new RegExp(`^/admin/orders/${ID}/archive`), "Заказ: в архив"],
  [new RegExp(`^/admin/orders/${ID}/transfer`), "Заказ: передан другому покупателю"],
  [new RegExp(`^/admin/orders/${ID}/credit-lines`), "Заказ: начисление или списание"],
  [new RegExp(`^/admin/orders/${ID}$`), "Заказ: изменены данные"],
  [/^\/admin\/returns/, "Возврат: изменение"],
  [/^\/admin\/exchanges/, "Обмен: изменение"],
  [/^\/admin\/claims/, "Претензия: изменение"],
  [/^\/admin\/order-edits/, "Заказ: правка состава"],
  [/^\/admin\/payments\/[^/]+\/capture/, "Оплата: списана"],
  [/^\/admin\/payments\/[^/]+\/refund/, "Оплата: возврат денег"],
  [/^\/admin\/payment-collections/, "Оплата: ссылка на оплату"],
  [/^\/admin\/order-delivery/, "Заказ: изменён способ доставки"],
  [/^\/admin\/cdek/, "СДЭК: отправка"],
  [/^\/admin\/tbank/, "Т-Банк: оплата"],
  [/^\/admin\/product-reviews$/, "Отзыв: добавлен вручную", "POST"],
  [new RegExp(`^/admin/product-reviews/${ID}`), "Отзыв: удалён", "DELETE"],
  [new RegExp(`^/admin/product-reviews/${ID}`), "Отзыв: проверен / исправлен / ответ магазина"],
  [new RegExp(`^/admin/products/${ID}/variants/${ID}/inventory-items`), "Товар: остаток размера"],
  [new RegExp(`^/admin/products/${ID}/variants/batch`), "Товар: размеры (пакетно)"],
  [new RegExp(`^/admin/products/${ID}/variants/${ID}`), "Товар: изменён размер (цена, артикул…)", "POST"],
  [new RegExp(`^/admin/products/${ID}/variants/${ID}`), "Товар: удалён размер", "DELETE"],
  [new RegExp(`^/admin/products/${ID}/variants`), "Товар: добавлен размер"],
  [/^\/admin\/products\/batch/, "Товары: пакетное изменение"],
  [new RegExp(`^/admin/products/${ID}$`), "Товар: изменён", "POST"],
  [new RegExp(`^/admin/products/${ID}$`), "Товар: удалён", "DELETE"],
  [/^\/admin\/products$/, "Товар: создан"],
  [/^\/admin\/product-flags/, "Товар: флажки (предзаказ, новинка, аутлет…)"],
  [/^\/admin\/bulk/, "Товары: массовое редактирование"],
  [/^\/admin\/product-texts\/batches\/[^/]+\/publish/, "Описания: партия опубликована"],
  [/^\/admin\/product-texts\/batches\/[^/]+\/rollback/, "Описания: откат партии"],
  [/^\/admin\/product-texts\/batches\/[^/]+\/approve/, "Описания: партия согласована"],
  [/^\/admin\/product-texts\/batches/, "Описания: партия, черновик"],
  [/^\/admin\/product-texts\/products\/[^/]+\/restore/, "Описания: возвращена прежняя версия"],
  [/^\/admin\/product-texts\/products\/[^/]+\/drafts/, "Описания: отложенный вариант"],
  [/^\/admin\/product-texts\/products\/[^/]+\/publish/, "Описания: опубликовано проверенное"],
  [/^\/admin\/site-products/, "Товар: продажа на сайте"],
  [/^\/admin\/site-brands/, "Бренд: изменение"],
  [/^\/admin\/photo-bg/, "Фото: замена фона"],
  [/^\/admin\/sort/, "Сортировка каталога"],
  [/^\/admin\/inventory-items/, "Остатки: изменение"],
  [/^\/admin\/product-categories/, "Категория: изменение"],
  [/^\/admin\/customers\/[^/]+$/, "Клиент: изменён", "POST"],
  [/^\/admin\/customers\/[^/]+$/, "Клиент: удалён", "DELETE"],
  [/^\/admin\/customers$/, "Клиент: создан"],
  [/^\/admin\/customer-card/, "Клиент: заметка или теги"],
  [/^\/admin\/customers/, "Клиент: изменение"],
  [/^\/admin\/customer-groups/, "Группа клиентов: изменение"],
  [/^\/admin\/segments/, "Сегмент клиентов: изменение"],
  [/^\/admin\/loyalty/, "Лояльность: изменение"],
  [/^\/admin\/gift-cards/, "Подарочные карты: изменение"],
  [/^\/admin\/newsletter/, "Рассылка: изменение"],
  [/^\/admin\/promotions\/[^/]+$/, "Промокод: изменён", "POST"],
  [/^\/admin\/promotions\/[^/]+$/, "Промокод: удалён", "DELETE"],
  [/^\/admin\/promotions/, "Промокод: создан или изменён"],
  [/^\/admin\/campaigns/, "Кампания скидок: изменение"],
  [/^\/admin\/price-lists/, "Прайс-лист: изменение"],
  [/^\/admin\/sale-campaigns/, "Акция: изменение"],
  [/^\/admin\/affiliate/, "Партнёрская программа: изменение"],
  [/^\/admin\/wholesale\/orders\/[^/]+\/status/, "Опт: статус заявки"],
  [/^\/admin\/wholesale\/orders\/[^/]+\/recipient/, "Дроп: изменён получатель или адрес"],
  [/^\/admin\/wholesale\/orders/, "Опт: заявка"],
  [/^\/admin\/wholesale\/partners/, "Опт: партнёр"],
  [/^\/admin\/wholesale/, "Опт: изменение"],
  [/^\/admin\/merch/, "Мерчендайзинг: изменение"],
  [/^\/admin\/shifts/, "Смены: изменение графика"],
  [/^\/admin\/home\/tasks\/[^/]+$/, "Главная: отметка задачи"],
  [/^\/admin\/home\/tasks$/, "Главная: поставлена задача"],
  [/^\/admin\/home\/notes/, "Главная: заметка смене"],
  [/^\/admin\/home\/settings/, "Главная: настройки"],
  [/^\/admin\/salary/, "Зарплаты: изменение"],
  [/^\/admin\/telegram/, "Соцсети: Telegram"],
  [/^\/admin\/vk/, "Соцсети: ВКонтакте"],
  [/^\/admin\/moysklad/, "МойСклад: синхронизация"],
  [/^\/admin\/access/, "Права сотрудников: изменение"],
  [/^\/admin\/invites/, "Сотрудники: приглашение"],
  [/^\/admin\/users\/[^/]+$/, "Сотрудник: удалён", "DELETE"],
  [/^\/admin\/users/, "Сотрудник: изменён"],
  [/^\/admin\/site-settings|^\/admin\/shop-settings/, "Настройки сайта: изменение"],
  [/^\/admin\/shipping-options|^\/admin\/shipping-profiles|^\/admin\/fulfillment-sets|^\/admin\/stock-locations/, "Доставка: настройки"],
  [/^\/admin\/stores|^\/admin\/regions|^\/admin\/tax-|^\/admin\/sales-channels|^\/admin\/api-keys/, "Магазин: настройки"],
]

export function describe(method: string, path: string): string {
  for (const [re, text, m] of RULES) {
    if (m && m !== method) continue
    if (re.test(path)) return text
  }
  const s = sectionOf(path)
  return `${s ? s.label : "Прочее"}: ${method === "DELETE" ? "удаление" : "изменение"}`
}

/** id сущности для ссылки: заказ, товар, клиент, промокод */
export function entityOf(path: string): string | null {
  const m = path.match(/^\/admin\/(?:orders|products|product-texts\/products|customers|promotions|price-lists|customer-card)\/((?:order|prod|cus|promo|plist)_[0-9A-Z]+)/i)
  return m ? m[1] : null
}

const SECRET = /pass|token|secret|key|auth|card_number|cvc/i

/** Тело запроса для журнала: без паролей и ключей, длинные строки обрезаны, не больше ~4 КБ */
export function cleanBody(body: unknown, depth = 0): unknown {
  if (body == null || depth > 5) return null
  if (typeof body === "string") return body.length > 300 ? `${body.slice(0, 300)}…` : body
  if (typeof body !== "object") return body
  if (Array.isArray(body)) return body.slice(0, 30).map((x) => cleanBody(x, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) out[k] = SECRET.test(k) ? "•••" : cleanBody(v, depth + 1)
  return out
}

export function limitBody(body: unknown): unknown {
  const b = cleanBody(body)
  if (b == null) return null
  const s = JSON.stringify(b)
  return s.length > 4000 ? { _cut: true, text: `${s.slice(0, 4000)}…` } : b
}
