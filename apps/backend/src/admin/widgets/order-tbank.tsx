import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { DetailWidgetProps, AdminOrder } from "@medusajs/framework/types"
import { Badge, Button, Container, Heading, Input, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"

type P = { id: string; payment_id: string | null; amount: number; refunded: number; captured_at: string | null; status: string | null; error: string | null; cabinet: { missing: number | null; sure: boolean } | null }

const STATUS: Record<string, { label: string; color: "green" | "orange" | "red" | "grey" | "blue" }> = {
  CONFIRMED: { label: "Оплачен", color: "green" },
  AUTHORIZED: { label: "Деньги заморожены", color: "blue" },
  PARTIAL_REFUNDED: { label: "Частичный возврат", color: "orange" },
  REFUNDED: { label: "Возвращён", color: "grey" },
  REVERSED: { label: "Отменён", color: "grey" },
  CANCELED: { label: "Отменён", color: "grey" },
  REJECTED: { label: "Отклонён банком", color: "red" },
  NEW: { label: "Не оплачен", color: "orange" },
  FORM_SHOWED: { label: "Не оплачен", color: "orange" },
}

const rub = (n: number) => `${n.toLocaleString("ru-RU")} ₽`

/** Возврат сделали в кабинете Т-Кассы, а в заказе его нет: подтвердить сумму. Деньги второй раз не отправляются. */
const CabinetRefund = ({ orderId, p }: { orderId: string; p: P }) => {
  const [sum, setSum] = useState(p.cabinet?.missing ? String(p.cabinet.missing) : "")
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch(`/admin/tbank/payments/${orderId}`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payment_id: p.id, amount: Number(sum.replace(/\s/g, "").replace(",", ".")) }),
      })
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message ?? `Ошибка ${r.status}`)
      toast.success("Возврат отмечен в заказе")
      // Суммы и платежи заказа рисует сама Medusa — перечитываем страницу
      window.location.reload()
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-y-2 rounded-lg p-3">
      <Text size="small" weight="plus">Возврат сделан в кабинете Т-Кассы, в заказе он не отмечен</Text>
      <Text size="small" className="text-ui-fg-subtle">Сверьте сумму с кабинетом и подтвердите. Деньги второй раз не отправятся.</Text>
      <div className="flex items-center gap-2">
        <Input size="small" inputMode="decimal" placeholder="Сумма, ₽" value={sum} onChange={(e) => setSum(e.target.value)} />
        <Button size="small" className="shrink-0" isLoading={busy} disabled={!sum.trim()} onClick={save}>Отметить возврат</Button>
      </div>
    </div>
  )
}

/** Блок «Т-Касса» в заказе: номер платежа в Т-Кассе, статус, возвраты. */
const OrderTbankWidget = ({ data: order }: DetailWidgetProps<AdminOrder>) => {
  const [rows, setRows] = useState<P[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [checkedAt, setCheckedAt] = useState<string | null>(null)

  const load = useCallback(async (check = false) => {
    const r = await fetch(`/admin/tbank/payments/${order.id}${check ? "?check=1" : ""}`, { credentials: "include" })
    if (!r.ok) throw new Error(`Т-Касса не ответила (${r.status})`)
    const list = ((await r.json()) as { payments: P[] }).payments
    setRows(list)
    return list
  }, [order.id])

  // Кнопка «Проверить» раньше молча обновляла статус — если он не менялся, казалось, что она не работает
  const check = async () => {
    setBusy(true)
    try {
      const list = await load(true)
      const err = list.find((p) => p.error)?.error
      if (err) toast.error(`Т-Касса: ${err}`)
      else toast.success(`Статус в Т-Кассе: ${list.map((p) => STATUS[p.status ?? ""]?.label ?? p.status ?? "—").join(", ")}`)
      setCheckedAt(new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  // Сразу — из базы, затем сверка с Т-Кассой: возврат из кабинета виден при открытии заказа
  useEffect(() => { load().then((l) => (l.length ? load(true) : l)).catch(() => setRows((r) => r ?? [])) }, [load])

  if (!rows?.length) return null

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4"><Heading level="h2">Т-Касса</Heading></div>
      {rows.map((p) => {
        const s = STATUS[p.status ?? ""] ?? { label: p.status ?? "—", color: "grey" as const }
        return (
          <div key={p.id} className="flex flex-col gap-y-2 px-6 py-4">
            <div className="flex items-center justify-between">
              <Text size="small" weight="plus">Платёж {p.payment_id ?? "—"}</Text>
              <Badge color={s.color}>{s.label}</Badge>
            </div>
            <Text size="small" className="text-ui-fg-subtle">
              Сумма {rub(p.amount)}{p.refunded ? ` · возвращено ${rub(p.refunded)}` : ""}
            </Text>
            {p.error && <Text size="small" className="text-ui-fg-error">{p.error}</Text>}
            {p.cabinet && <CabinetRefund key={String(p.cabinet.missing)} orderId={order.id} p={p} />}
            <Text size="small" className="text-ui-fg-subtle">Возврат: блок «Платежи» → ⋯ → «Возврат». Деньги вернутся на карту покупателя.</Text>
            <div className="flex items-center gap-2">
              <Button size="small" variant="secondary" isLoading={busy} onClick={check}>Проверить в Т-Кассе</Button>
              {checkedAt && <Text size="xsmall" className="text-ui-fg-muted">проверено в {checkedAt}</Text>}
            </div>
          </div>
        )
      })}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.side.after" })

export default OrderTbankWidget
