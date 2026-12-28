import { Logger, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { TbankConfig, tbankCall } from "./tbank-client"
import { YANDEX_PAY_PROD, YANDEX_PAY_SANDBOX, yandexOrder, yandexPayCall, YandexPayConfig } from "./yandex-pay-client"

/**
 * Прошлый платёж корзины (ТЗ, п. 4.3 «Один заказ — один платёж»): витрина спрашивает о нём перед новой попыткой.
 * open — форму оплаты ещё можно открыть; busy — банк обрабатывает или исход неизвестен; paid — деньги (или их часть) у магазина;
 * none — платить по нему нельзя (отклонён, истёк, отменён) или его не было.
 */
export type PaymentState = "none" | "open" | "busy" | "paid"

export function tbankPaymentState(status?: string): PaymentState {
  switch (status) {
    case "NEW":
    case "FORM_SHOWED":
    case "PREAUTHORIZING":
    case "3DS_CHECKING":
    // Попытка не удалась, но форма принимает следующую; после трёх неудач банк ставит REJECTED
    case "AUTH_FAIL":
      return "open"
    case "AUTHORIZED":
    case "CONFIRMED":
    // Вернули только часть — остальное у магазина
    case "PARTIAL_REVERSED":
    case "PARTIAL_REFUNDED":
      return "paid"
    case "REJECTED":
    case "DEADLINE_EXPIRED":
    case "ATTEMPTS_EXPIRED":
    case "CANCELED":
    case "REVERSED":
    case "REFUNDED":
      return "none"
    default:
      // AUTHORIZING, 3DS_CHECKED, CONFIRMING, REFUNDING и незнакомые: исход ещё не известен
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
    case "PARTIALLY_REFUNDED":
      return "paid"
    case "FAILED":
    case "VOIDED":
    case "REFUNDED":
      return "none"
    default:
      return "busy"
  }
}

/** Платёж в платёжной системе: узнать состояние и отменить */
export type BankPayment = { id: string; state: () => Promise<PaymentState>; cancel: () => Promise<unknown> }

export const tbankPayment = (cfg: TbankConfig, id: string): BankPayment => ({
  id,
  state: async () => tbankPaymentState((await tbankCall(cfg, "GetState", { PaymentId: id })).Status),
  cancel: () => tbankCall(cfg, "Cancel", { PaymentId: id }),
})

export const yandexPayment = (cfg: YandexPayConfig, id: string): BankPayment => ({
  id,
  state: async () => yandexPaymentState((await yandexOrder(cfg, id)).paymentStatus),
  cancel: () => yandexPayCall(cfg, "POST", `/v1/orders/${encodeURIComponent(id)}/rollback`, {}, `rollback-${id}`),
})

/** С этих слов начинается сообщение для покупателя: витрина показывает его как есть и предлагает повторить */
const PAST = "Прошлая оплата: "

/**
 * Закрыть платёж — после этого заплатить по старой ссылке нельзя. Верим только статусу самой платёжной системы:
 * ответ об отмене мог потеряться, хотя отмена прошла, и наоборот. Не подтвердила — ошибка, новый платёж создавать нельзя.
 */
export async function closePayment(p: BankPayment, logger?: Logger): Promise<void> {
  let state: PaymentState | null = null
  try {
    state = await p.state()
    if (state === "open") {
      await p.cancel().catch((e) => logger?.warn(`Платёж ${p.id}: отмена не прошла: ${(e as Error).message}`))
      state = await p.state()
    }
  } catch (e) {
    state = null
    logger?.warn(`Платёж ${p.id}: состояние неизвестно: ${(e as Error).message}`)
  }
  if (state === "none") return
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, PAST + (state === "paid" || state === "busy"
    ? "она уже прошла или ещё обрабатывается. Подождите минуту и попробуйте ещё раз — второй раз платить не нужно."
    : "банк пока не подтвердил её отмену. Корзина и ваши данные сохранены — попробуйте ещё раз через минуту."))
}

type Session = { provider_id: string; data?: { PaymentId?: string; yandex_order_id?: string } | null }

/** null — платежа в платёжной системе нет (предоплата по ссылке, при получении) */
function bankPayment(s: Session): BankPayment | null {
  if (s.provider_id === "pp_tbank_tbank" && s.data?.PaymentId) {
    return tbankPayment({ apiUrl: process.env.TBANK_API_URL || "https://securepay.tinkoff.ru/v2", terminalKey: process.env.TBANK_TERMINAL_KEY ?? "", password: process.env.TBANK_PASSWORD ?? "" }, String(s.data.PaymentId))
  }
  if (s.provider_id === "pp_yandex_split" && s.data?.yandex_order_id) {
    return yandexPayment({ apiUrl: process.env.YANDEX_PAY_SANDBOX === "true" ? YANDEX_PAY_SANDBOX : YANDEX_PAY_PROD, apiKey: process.env.YANDEX_PAY_API_KEY ?? "" }, s.data.yandex_order_id)
  }
  return null
}

async function cartPayments(c: MedusaContainer, cartId: string): Promise<BankPayment[]> {
  const { data } = await c.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: ["id", "payment_collection.payment_sessions.provider_id", "payment_collection.payment_sessions.data"],
    filters: { id: cartId },
  })
  const cart = data[0] as { payment_collection?: { payment_sessions?: Session[] | null } | null } | undefined
  return (cart?.payment_collection?.payment_sessions ?? []).map(bankPayment).filter((p) => p !== null)
}

const WEIGHT: Record<PaymentState, number> = { none: 0, open: 1, busy: 2, paid: 3 }

/** Платёжная система не ответила — ошибка, сколько бы времени ни прошло: считать платёж неоплаченным нельзя. */
export async function cartPaymentState(c: MedusaContainer, cartId: string): Promise<PaymentState> {
  const states = await Promise.all((await cartPayments(c, cartId)).map((p) => p.state()))
  return states.reduce<PaymentState>((a, b) => (WEIGHT[b] > WEIGHT[a] ? b : a), "none")
}

/** Перед изменением суммы корзины: по старой ссылке заплатили бы прежнюю сумму за новый состав. */
export async function closeCartPayments(c: MedusaContainer, cartId: string): Promise<void> {
  const logger = c.resolve(ContainerRegistrationKeys.LOGGER)
  for (const p of await cartPayments(c, cartId)) await closePayment(p, logger)
}
