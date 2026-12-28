import { createHash } from "node:crypto"

/**
 * Клиент API Т-Кассы v2 (интернет-эквайринг Т-Банка).
 * Подпись Token: значения корневых параметров (без вложенных объектов) + Password,
 * отсортированные по имени ключа, склеиваются в строку и хешируются SHA-256.
 */
export type TbankConfig = { apiUrl: string; terminalKey: string; password: string; taxation?: string }

export function tbankToken(params: Record<string, unknown>, password: string): string {
  const flat: Record<string, string> = { Password: password }
  for (const [k, v] of Object.entries(params)) {
    if (k === "Token" || v === undefined || v === null || typeof v === "object") continue
    flat[k] = String(v)
  }
  const joined = Object.keys(flat).sort().map((k) => flat[k]).join("")
  return createHash("sha256").update(joined, "utf8").digest("hex")
}

export type TbankResponse = {
  Success: boolean
  ErrorCode: string
  Message?: string
  Details?: string
  Status?: string
  PaymentId?: string | number
  OrderId?: string
  Amount?: number
  PaymentURL?: string
}

export class TbankError extends Error {
  constructor(public code: string, message: string) {
    super(message)
  }
}

export async function tbankCall(cfg: TbankConfig, method: string, params: Record<string, unknown>): Promise<TbankResponse> {
  const body = { TerminalKey: cfg.terminalKey, ...params }
  const res = await fetch(`${cfg.apiUrl.replace(/\/+$/, "")}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, Token: tbankToken(body, cfg.password) }),
    signal: AbortSignal.timeout(15_000),
  })
  const data = (await res.json().catch(() => ({ Success: false, ErrorCode: String(res.status) }))) as TbankResponse
  if (!data.Success) throw new TbankError(data.ErrorCode, `Т-Касса ${method}: ${data.Message ?? "ошибка"}${data.Details ? ` (${data.Details})` : ""}`)
  return data
}

/** Проверка подписи уведомления от Т-Кассы. */
export function tbankVerify(payload: Record<string, unknown>, password: string): boolean {
  return typeof payload.Token === "string" && payload.Token === tbankToken(payload, password)
}

/** Рубли -> копейки. */
export const kopecks = (rub: number) => Math.round(rub * 100)

/** Префикс ключа возврата: провайдер видит его и не обращается в Т-Кассу — деньги уже вернули. */
export const CABINET_KEY = "tkassa-cabinet:"

export type ReceiptLine = { name: string; price: number; quantity: number; kind?: "commodity" | "service"; id?: string }

/**
 * Чек 54-ФЗ (если касса подключена в Т-Кассе). НДС — «без НДС» (УСН).
 * advance — часть заказа, оплаченная подарочной картой: в чеке это зачёт ранее внесённого аванса
 * (позиции — на всю сумму, «Электронными» — только то, что платят сейчас).
 */
export function buildReceipt(lines: ReceiptLine[], contact: { email?: string | null; phone?: string | null }, taxation: string, advance = 0) {
  const total = lines.reduce((s, l) => s + kopecks(l.price * l.quantity), 0)
  return {
    ...(advance > 0 ? { Payments: { Electronic: total - kopecks(advance), AdvancePayment: kopecks(advance) } } : {}),
    Email: contact.email || undefined,
    Phone: contact.email ? undefined : contact.phone || undefined,
    Taxation: taxation,
    Items: lines.map((l) => ({
      Name: l.name.slice(0, 128),
      Price: kopecks(l.price),
      Quantity: l.quantity,
      Amount: kopecks(l.price * l.quantity),
      Tax: "none",
      PaymentMethod: "full_prepayment",
      PaymentObject: l.kind ?? "commodity",
    })),
  }
}

/** Позиция заказа для чека возврата: цена за штуку уже со скидкой. */
export type RefundSource = { name: string; price: number; quantity: number; kind?: "commodity" | "service" }

const cents = (rub: number) => Math.round(rub * 100)

/**
 * Позиции чека возврата на сумму amount (ТЗ, п. 4.1): Т-Касса принимает частичный возврат только с чеком,
 * где позиции дают ровно эту сумму. Сначала — возвращённые товары (оформленный возврат, с доставкой и без),
 * иначе — подходящий набор штук заказа. Не нашли — null: сотрудник оформит возврат товара или вернёт деньги в кабинете Т-Кассы.
 */
export function refundLines(amount: number, order: RefundSource[], returned: RefundSource[][]): RefundSource[] | null {
  const want = cents(amount)
  const total = (ls: RefundSource[]) => ls.reduce((s, l) => s + cents(l.price) * l.quantity, 0)
  const delivery = order.filter((l) => l.kind === "service")
  for (const r of returned) {
    if (!r.length) continue
    if (total(r) === want) return r
    if (delivery.length && total(r) + total(delivery) === want) return [...r, ...delivery]
  }
  // Подбор по штукам: заказы в магазине небольшие, перебор ограничен 16 штуками
  const units: RefundSource[] = order.flatMap((l) => Array.from({ length: l.quantity }, () => ({ ...l, quantity: 1 })))
  if (units.length > 16) return null
  for (let mask = 1; mask < 1 << units.length; mask++) {
    let s = 0
    for (let i = 0; i < units.length; i++) if (mask & (1 << i)) s += cents(units[i].price)
    if (s !== want) continue
    const picked = units.filter((_, i) => mask & (1 << i))
    const merged: RefundSource[] = []
    for (const u of picked) {
      const same = merged.find((m) => m.name === u.name && m.price === u.price && m.kind === u.kind)
      if (same) same.quantity++
      else merged.push({ ...u })
    }
    return merged
  }
  return null
}

/** Чек возврата: те же правила, что у чека оплаты (без НДС, полная предоплата). */
export function buildRefundReceipt(lines: RefundSource[], contact: { email?: string | null; phone?: string | null }, taxation: string) {
  return buildReceipt(lines.map((l) => ({ name: l.name, price: l.price, quantity: l.quantity, kind: l.kind })), contact, taxation)
}
