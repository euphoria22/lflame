import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { TbankConfig, tbankCall } from "./tbank-client"
import { YANDEX_PAY_PROD, YANDEX_PAY_SANDBOX, yandexPayCall, YandexOrder } from "./yandex-pay-client"

/**
 * Прошлый платёж корзины (ТЗ, п. 4.3 «Один заказ — один платёж»): витрина спрашивает о нём перед новой попыткой.
 * open — форму оплаты ещё можно открыть; busy — банк обрабатывает; paid — деньги уже списаны или удержаны;
 * none — платить по нему нельзя (отклонён, истёк, отменён) или его не было.
 */
export type PaymentState = "none" | "open" | "busy" | "paid"

export function tbankPaymentState(status?: string): PaymentState {
  switch (status) {
    case "NEW":
    case "FORM_SHOWED":
    case "PREAUTHORIZING":
    case "3DS_CHECKING":
      return "open"
    case "AUTHORIZED":
    case "CONFIRMED":
      return "paid"
    case "REJECTED":
    case "AUTH_FAIL":
    case "DEADLINE_EXPIRED":
    case "ATTEMPTS_EXPIRED":
    case "CANCELED":
    case "REVERSED":
    case "PARTIAL_REVERSED":
    case "REFUNDED":
    case "PARTIAL_REFUNDED":
      return "none"
    default:
      // AUTHORIZING, 3DS_CHECKED, CONFIRMING и незнакомые: исход ещё не известен
      return "busy"
  }
}

export function yandexPaymentState(status?: string): PaymentState {
  switch (status) {
    case "PENDING":
      return "open"
    case "AUTHORIZED":
    case "CAPTURED":
    case "CONFIRMED":
      return "paid"
    case "FAILED":
    case "VOIDED":
    case "REFUNDED":
    case "PARTIALLY_REFUNDED":
      return "none"
    default:
      return "busy"
  }
}

type Session = { provider_id: string; created_at?: string | Date; data?: { PaymentId?: string; yandex_order_id?: string } | null }

/** Статус платежа у самой платёжной системы. Не ответила — ошибка: считать платёж неоплаченным нельзя. */
export async function sessionPaymentState(s: Session): Promise<PaymentState> {
  if (s.provider_id === "pp_tbank_tbank" && s.data?.PaymentId) {
    const cfg: TbankConfig = { apiUrl: process.env.TBANK_API_URL || "https://securepay.tinkoff.ru/v2", terminalKey: process.env.TBANK_TERMINAL_KEY ?? "", password: process.env.TBANK_PASSWORD ?? "" }
    return tbankPaymentState((await tbankCall(cfg, "GetState", { PaymentId: String(s.data.PaymentId) })).Status)
  }
  if (s.provider_id === "pp_yandex_split" && s.data?.yandex_order_id) {
    const cfg = { apiUrl: process.env.YANDEX_PAY_SANDBOX === "true" ? YANDEX_PAY_SANDBOX : YANDEX_PAY_PROD, apiKey: process.env.YANDEX_PAY_API_KEY ?? "" }
    const r = await yandexPayCall<{ order: YandexOrder }>(cfg, "GET", `/v1/orders/${encodeURIComponent(s.data.yandex_order_id)}`)
    return yandexPaymentState(r.order.paymentStatus)
  }
  return "none"
}

const OLD_SESSION = 2 * 86_400_000
const WEIGHT: Record<PaymentState, number> = { none: 0, open: 1, busy: 2, paid: 3 }

export async function cartPaymentState(c: MedusaContainer, cartId: string): Promise<PaymentState> {
  const { data } = await c.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "payment_collection.payment_sessions.provider_id", "payment_collection.payment_sessions.created_at", "payment_collection.payment_sessions.data"],
    filters: { id: cartId },
  })
  const sessions = ((data[0] as { payment_collection?: { payment_sessions?: Session[] | null } | null } | undefined)?.payment_collection?.payment_sessions ?? [])
  const states = await Promise.all(sessions.map((s) => sessionPaymentState(s).catch((e) => {
    // Форма оплаты живёт не дольше суток. Старый платёж, о котором платёжная система не отвечает
    // (сменили терминал), не должен навсегда закрыть покупателю оформление
    if (s.created_at && Date.now() - new Date(s.created_at).getTime() > OLD_SESSION) return "none" as const
    throw e
  })))
  return states.reduce<PaymentState>((a, b) => (WEIGHT[b] > WEIGHT[a] ? b : a), "none")
}
