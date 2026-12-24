import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { refundPaymentWorkflow } from "@medusajs/medusa/core-flows"
import { esc, sendTelegram } from "../notify/telegram"
import { CABINET_KEY, kopecks, tbankCall, TbankConfig } from "./tbank-client"

/**
 * Возвраты, сделанные прямо в кабинете Т-Кассы (ТЗ, п. 4.1): сайт о них сам не узнаёт, поэтому сверяет статус платежа.
 * Записывается только отметка в заказе — деньги второй раз не отправляются (см. CABINET_KEY в провайдере).
 */

/** missing — сколько ещё не отмечено на сайте, ₽ (null — сумма неизвестна); sure — сумма точная, можно записать самим. */
export type CabinetRefund = { missing: number | null; sure: boolean }

/**
 * Есть ли в Т-Кассе возврат, которого нет на сайте. Суммы в копейках.
 * Полный возврат — сумма известна точно. Частичный: Amount в ответе Т-Кассы — «текущая сумма» платежа, по документации
 * это не гарантированно остаток, поэтому сумму только предлагаем. Совпало с уже отмеченным в любом из прочтений — всё в порядке.
 */
export function detectCabinetRefund(status: string | undefined, paid: number, recorded: number, live?: number): CabinetRefund | null {
  if (recorded >= paid) return null
  if (status === "REFUNDED") return { missing: (paid - recorded) / 100, sure: true }
  if (status !== "PARTIAL_REFUNDED") return null
  const known = live !== undefined && live > 0 && live < paid
  if (recorded > 0) {
    if (!known || live === recorded || paid - live <= recorded) return null
    return { missing: (paid - live - recorded) / 100, sure: false }
  }
  return { missing: known ? (paid - live) / 100 : null, sure: false }
}

export const tbankEnv = (): TbankConfig => ({
  apiUrl: process.env.TBANK_API_URL || "https://securepay.tinkoff.ru/v2",
  terminalKey: process.env.TBANK_TERMINAL_KEY ?? "",
  password: process.env.TBANK_PASSWORD ?? "",
})

type Payment = {
  id: string; amount: unknown; data: Record<string, unknown> | null; metadata?: Record<string, unknown> | null
  payment_collection_id?: string; refunds?: { amount: unknown }[]
}

const FIELDS = ["id", "amount", "data", "metadata", "payment_collection_id", "refunds.amount"]

async function load(container: MedusaContainer, filters: Record<string, unknown>): Promise<Payment[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "payment", fields: FIELDS, filters: { provider_id: "pp_tbank_tbank", ...filters } })
  return data as unknown as Payment[]
}

const recordedOf = (p: Payment) => kopecks((p.refunds ?? []).reduce((s, r) => s + Number(r.amount), 0))

/** Статус в Т-Кассе и расхождение с сайтом. Возвраты сайта читаем после ответа Т-Кассы: возврат из админки уже записан. */
export async function checkCabinetRefund(container: MedusaContainer, paymentId: string) {
  const [p] = await load(container, { id: paymentId })
  if (!p?.data?.PaymentId) return null
  const s = await tbankCall(tbankEnv(), "GetState", { PaymentId: String(p.data.PaymentId) })
  const [fresh] = await load(container, { id: paymentId })
  return { payment: fresh, status: s.Status, found: detectCabinetRefund(s.Status, kopecks(Number(fresh.amount)), recordedOf(fresh), s.Amount === undefined ? undefined : Number(s.Amount)) }
}

/** Записать в заказ возврат, уже сделанный в кабинете Т-Кассы. */
export async function recordCabinetRefund(container: MedusaContainer, p: Payment, amount: number, by?: string) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: reasons } = await query.graph({ entity: "refund_reason", fields: ["id"], filters: { code: "customer_return" } })
  await refundPaymentWorkflow(container).run({
    input: {
      payment_id: p.id,
      amount,
      created_by: by,
      refund_reason_id: by ? (reasons[0] as { id: string } | undefined)?.id : undefined,
      note: "Возврат сделан в кабинете Т-Кассы",
      idempotency_key: `${CABINET_KEY}${p.id}:${recordedOf(p) + kopecks(amount)}`,
    },
  })
}

/** Сотрудник подтвердил сумму в заказе. */
export async function confirmCabinetRefund(container: MedusaContainer, paymentId: string, amount: number, by?: string) {
  const c = await checkCabinetRefund(container, paymentId)
  if (!c?.found) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "В Т-Кассе нет возврата, который не отмечен на сайте")
  const left = kopecks(Number(c.payment.amount)) - recordedOf(c.payment)
  if (!(amount > 0) || kopecks(amount) > left) throw new MedusaError(MedusaError.Types.INVALID_DATA, `Сумма — от 0,01 до ${left / 100} ₽`)
  if (c.found.sure && kopecks(amount) !== left) throw new MedusaError(MedusaError.Types.INVALID_DATA, `В Т-Кассе платёж возвращён полностью — укажите ${left / 100} ₽`)
  await recordCabinetRefund(container, c.payment, amount, by)
}

const DAYS = 60

/** Раз в час: полный возврат отмечаем сами, о частичном один раз напоминаем в Telegram. */
export async function scanCabinetRefunds(container: MedusaContainer): Promise<void> {
  const cfg = tbankEnv()
  if (!cfg.terminalKey || !cfg.password) return
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const payments = await load(container, { captured_at: { $gte: new Date(Date.now() - DAYS * 86400_000) } })
  for (const { id, amount, refunds } of payments) {
    if (recordedOf({ id, amount, refunds, data: null }) >= kopecks(Number(amount))) continue
    try {
      const c = await checkCabinetRefund(container, id)
      if (!c?.found) continue
      const { payment: p, found } = c
      const { data: links } = await query.graph({ entity: "order_payment_collection", fields: ["order.id", "order.display_id"], filters: { payment_collection_id: p.payment_collection_id } })
      const order = (links[0] as unknown as { order?: { id: string; display_id: number } } | undefined)?.order
      if (!order) continue // оплата без заказа — отдельная тревога в провайдере
      const link = `${process.env.MEDUSA_BACKEND_URL ?? ""}/app/orders/${order.id}`
      const ms = "Проверьте, что возврат проведён и в МойСкладе."
      const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`
      if (found.sure && found.missing) {
        await recordCabinetRefund(container, p, found.missing)
        log.info(`Т-Касса: возврат ${found.missing} ₽ из кабинета отмечен в заказе № ${order.display_id}`)
        await sendTelegram(`↩️ <b>Заказ № ${order.display_id}: возврат ${esc(rub(found.missing))} сделан в кабинете Т-Кассы</b>\nСайт отметил его в заказе сам. ${ms}\n${esc(link)}`, log)
        continue
      }
      // О том же возврате второй раз не пишем
      const seen = `${recordedOf(p)}:${found.missing ?? "?"}`
      if (p.metadata?.cabinet_refund_seen === seen) continue
      await container.resolve(Modules.PAYMENT).updatePayment({ id: p.id, metadata: { ...p.metadata, cabinet_refund_seen: seen } } as never)
      await sendTelegram(
        `↩️ <b>Заказ № ${order.display_id}: частичный возврат в кабинете Т-Кассы</b>\n` +
        `${found.missing ? `Похоже, вернули ${esc(rub(found.missing))}. ` : ""}Откройте заказ → блок «Т-Касса» и подтвердите сумму. ${ms}\n${esc(link)}`, log)
    } catch (e) {
      log.warn(`Т-Касса: сверка возвратов, платёж ${id}: ${(e as Error).message}`)
    }
  }
}
