import { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { CabinetRefund, checkCabinetRefund, confirmCabinetRefund, tbankEnv } from "../../../../../lib/payments/cabinet-refund"

type Payment = { id: string; provider_id: string; amount: unknown; captured_at: string | null; canceled_at: string | null; data: Record<string, unknown> | null; refunds?: { amount: unknown }[] }

/**
 * Платежи Т-Кассы заказа для блока «Т-Касса» в карточке заказа.
 * ?check=1 — свежий статус из Т-Кассы (GetState).
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "payment_collections.payments.id", "payment_collections.payments.provider_id", "payment_collections.payments.amount",
      "payment_collections.payments.captured_at", "payment_collections.payments.canceled_at", "payment_collections.payments.data",
      "payment_collections.payments.refunds.amount"],
    filters: { id: req.params.order_id },
  })
  const order = data[0] as { payment_collections?: { payments?: Payment[] }[] } | undefined
  const payments = (order?.payment_collections ?? []).flatMap((c) => c.payments ?? []).filter((p) => p.provider_id === "pp_tbank_tbank")
  const check = (req.query as { check?: string }).check === "1"
  const cfg = tbankEnv()
  const rows = await Promise.all(payments.map(async (p) => {
    let live: string | null = null
    let error: string | null = null
    let cabinet: CabinetRefund | null = null
    if (check && p.data?.PaymentId && cfg.terminalKey) {
      try {
        const c = await checkCabinetRefund(req.scope, p.id)
        live = c?.status ?? null
        cabinet = c?.found ?? null
      } catch (e) {
        error = (e as Error).message
      }
    }
    return {
      id: p.id,
      payment_id: p.data?.PaymentId ?? null,
      amount: Number(p.amount),
      refunded: (p.refunds ?? []).reduce((s, r) => s + Number(r.amount), 0),
      captured_at: p.captured_at,
      status: live ?? (p.data?.Status as string | undefined) ?? null,
      error,
      cabinet,
    }
  }))
  res.json({ payments: rows })
}

/** Отметить в заказе возврат, уже сделанный в кабинете Т-Кассы: { payment_id, amount }. Деньги не отправляются. */
export async function POST(req: AuthenticatedMedusaRequest<{ payment_id?: string; amount?: number }>, res: MedusaResponse) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["payment_collections.payments.id"], filters: { id: req.params.order_id } })
  const ids = ((data[0] as { payment_collections?: { payments?: { id: string }[] }[] } | undefined)?.payment_collections ?? []).flatMap((c) => (c.payments ?? []).map((p) => p.id))
  const id = String(req.body?.payment_id ?? "")
  if (!ids.includes(id)) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Платёж не относится к этому заказу")
  await confirmCabinetRefund(req.scope, id, Number(req.body?.amount), req.auth_context?.actor_id)
  res.json({ ok: true })
}
