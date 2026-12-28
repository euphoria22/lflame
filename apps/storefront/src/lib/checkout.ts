/** Проверка данных оформления: используется и в форме, и на сервере. */
export type CheckoutInput = {
  first_name: string
  last_name: string
  phone: string
  email: string
  comment?: string
  consent: boolean
  marketing?: boolean
}

/** Телефон РФ к виду +7XXXXXXXXXX; null — неверный номер. */
/**
 * Маска при вводе: «+7 (913) 144-64-82». Принимает 8…, 7…, +7… и 9… — приводит к +7.
 * Пустая строка остаётся пустой, чтобы поле можно было очистить.
 */
export function formatPhoneInput(raw: string, prev = ""): string {
  let d = raw.replace(/\D/g, "")
  // Стёрли скобку, пробел или дефис — маска вернула бы их обратно, и дальше не стереть. Убираем цифру перед ними
  if (prev && raw.length < prev.length && raw.replace(/\D/g, "") === prev.replace(/\D/g, "")) d = d.slice(0, -1)
  if (!d) return ""
  if (d.startsWith("8") || d.startsWith("7")) d = d.slice(1)
  d = d.slice(0, 10)
  let out = "+7"
  if (d.length) out += ` (${d.slice(0, 3)}`
  if (d.length >= 3) out += ")"
  if (d.length > 3) out += ` ${d.slice(3, 6)}`
  if (d.length > 6) out += `-${d.slice(6, 8)}`
  if (d.length > 8) out += `-${d.slice(8, 10)}`
  return out
}

export function normalizePhone(raw: string): string | null {
  let d = raw.replace(/\D/g, "")
  if (d.length === 11 && (d.startsWith("8") || d.startsWith("7"))) d = d.slice(1)
  return d.length === 10 && d.startsWith("9") ? `+7${d}` : null
}

export function validateCheckout(v: Partial<CheckoutInput>): Record<string, string> {
  const e: Record<string, string> = {}
  if (!v.first_name?.trim()) e.first_name = "Укажите имя"
  if (!v.last_name?.trim()) e.last_name = "Укажите фамилию"
  if (!v.phone || !normalizePhone(v.phone)) e.phone = v.phone?.trim() ? "Проверьте номер: после +7 нужно 10 цифр, первая — 9" : "Укажите мобильный номер: +7 9XX XXX-XX-XX"
  if (!v.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) e.email = v.email?.trim() ? "Проверьте email: нужен адрес вида name@mail.ru" : "Укажите email: на него придёт подтверждение"
  if (!v.consent) e.consent = "Отметьте согласие на обработку персональных данных — без него заказ не оформить"
  return e
}

/** Способ оплаты: онлайн (Т-Касса), предоплата по ссылке от менеджера, при получении. */
/** gift — заказ целиком оплачивается подарочной картой */
export type PaymentMethod = "tbank" | "split" | "manual" | "cod" | "gift"

/** Какая оплата включена в магазине (админка «Доставка и оплата»); null — настройки не загрузились */
export type PaymentSettings = { online_payment: boolean; split_payment?: boolean; manual_payment: boolean; cod_methods: string[] }

/**
 * Способы оплаты для выбранной доставки — одни и те же правила в форме и на сервере (ТЗ, п. 6.4).
 * Настройки неизвестны — не доступен ни один: включать что-то «на всякий случай» нельзя.
 */
export function availablePayments(o: PaymentSettings | null, delivery: string): PaymentMethod[] {
  if (!o) return []
  return [
    ...(o.online_payment === true ? ["tbank" as const] : []),
    ...(o.split_payment === true ? ["split" as const] : []),
    ...(o.manual_payment === true ? ["manual" as const] : []),
    // Оплата при получении — не везде
    ...(o.cod_methods?.includes(delivery) ? ["cod" as const] : []),
  ]
}

/**
 * Сумма из ответа сервера; null — её нет или это не число. Number(null) — ноль, и заказ без суммы
 * сошёл бы за полностью оплаченный подарочной картой (ТЗ, п. 4.3).
 */
export function amountOf(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** Прошлый платёж корзины — ответ Medusa /payment-state */
export type PastPayment = "none" | "open" | "busy" | "paid"
export const isPastPayment = (v: unknown): v is PastPayment => v === "none" || v === "open" || v === "busy" || v === "paid"

/** Medusa не смогла закрыть прошлый платёж: сообщение уже понятное, повторить можно сразу */
export const PAST_PAYMENT = "Прошлая оплата: "
export const isPastPaymentError = (message: string) => message.startsWith(PAST_PAYMENT)

export type StockShort = { title: string; size: string; available: number }
export type StockAnswer = { ok?: boolean; checked?: string[]; short?: StockShort[] } | null | undefined

/**
 * Можно ли вести покупателя к оплате (ТЗ, п. 4.3). «ok» — только если проверены все размеры корзины и всех хватает.
 * Нет ответа, ответ пустой или неполный — «unknown»: это сбой проверки, а не «всё есть».
 */
export function stockVerdict(answer: StockAnswer, variantIds: string[]): "ok" | "short" | "unknown" {
  if (!answer || typeof answer !== "object" || !Array.isArray(answer.short)) return "unknown"
  if (answer.short.length) return "short"
  const checked = new Set(Array.isArray(answer.checked) ? answer.checked : [])
  return answer.ok === true && variantIds.length > 0 && variantIds.every((id) => checked.has(id)) ? "ok" : "unknown"
}
