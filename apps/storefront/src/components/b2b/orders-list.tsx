"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"

import { rub, type B2bOrder } from "@/lib/b2b-types"
import { ReceiptList, UploadDrop } from "./file-drop"
import { B2bImg } from "./b2b-img"

const TONE: Record<string, string> = {
  new: "bg-amber-100 text-amber-900", approved: "bg-sky-100 text-sky-900", confirmed: "bg-indigo-100 text-indigo-900",
  paid: "bg-emerald-100 text-emerald-900", shipped: "bg-black/5 text-foreground", canceled: "bg-black/5 text-muted",
}
const STEPS = ["new", "approved", "confirmed", "paid", "shipped"]
const STEP_LABEL = ["Заявка", "Резерв", "Согласовано", "Оплачено", "Отгружено"]

/** Заявки партнёра: статус по шагам, состав, сумма; новую можно отменить */
export function B2bOrdersList({ orders, sent }: { orders: B2bOrder[]; sent: string | null }) {
  const router = useRouter()
  const [open, setOpen] = useState<string | null>(orders[0]?.id ?? null)
  const [busy, setBusy] = useState<string | null>(null)
  const cancel = async (id: string) => {
    if (!confirm("Отменить заявку?")) return
    setBusy(id)
    await fetch(`/api/b2b/orders/${id}/cancel`, { method: "POST" }).catch(() => null)
    setBusy(null)
    router.refresh()
  }
  return (
    <div className="mx-auto max-w-[1000px] px-4 pb-24 pt-6 md:px-6">
      <h1 className="text-[24px] tracking-tight">Заявки</h1>
      {sent && <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-[14px] text-emerald-900">Заявка № {sent} отправлена. Менеджер проверит наличие и свяжется с вами.</p>}
      {!orders.length && <p className="mt-6 text-[14px] text-muted">Заявок пока нет. <Link href="/" className="underline underline-offset-4">Перейти в каталог</Link></p>}
      <div className="mt-4 space-y-3">
        {orders.map((o) => {
          const step = STEPS.indexOf(o.status)
          return (
            <div key={o.id} className="rounded-2xl border border-line">
              <button type="button" onClick={() => setOpen(open === o.id ? null : o.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left">
                <span className="text-[15px]">№ {o.number}</span>
                <span className="text-[12px] text-muted">{new Date(o.created_at).toLocaleDateString("ru-RU")}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[12px] ${o.fake ? "bg-red-100 text-red-900" : (TONE[o.status] ?? "")}`}>{o.status_label}</span>
                {o.returned_total > 0 && <span className="rounded-full bg-black/5 px-2.5 py-0.5 text-[12px]">возврат {rub(o.returned_total)}</span>}
                <span className="ml-auto font-mono text-[14px]">{rub(o.total - o.returned_total)}</span>
                <span className="font-mono text-[12px] text-muted">{o.units} шт · {o.payment_label.toLowerCase()}</span>
              </button>
              {open === o.id && (
                <div className="border-t border-line px-4 py-3">
                  {o.status !== "canceled" && (
                    <ol className="mb-4 grid grid-cols-5 gap-1 text-[11px]">
                      {STEP_LABEL.map((l, i) => (
                        <li key={l} className={i <= step ? "text-foreground" : "text-muted"}>
                          <span className={`mb-1 block h-1 rounded-full ${i <= step ? "bg-foreground" : "bg-black/10"}`} />{l}
                        </li>
                      ))}
                    </ol>
                  )}
                  <div className="divide-y divide-line">
                    {o.items.map((i, k) => (
                      <div key={k} className="flex items-center gap-3 py-2 text-[13px]">
                        <div className="h-12 w-9 shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{i.image && <B2bImg src={i.image} sizes="36px" />}</div>
                        <div className="min-w-0 flex-1">
                          <span className="font-mono text-[11px] uppercase text-muted">{i.brand} </span>
                          {i.handle ? <Link href={`/product/${i.handle}`} className="hover:underline">{i.title}</Link> : i.title}
                          {i.size && <span className="text-muted"> · {i.size}</span>}
                          {i.returned_qty > 0 && <span className="text-sale"> · возврат {i.returned_qty} шт</span>}
                        </div>
                        <span className="font-mono">{i.retail_price && i.retail_price > i.price && <s className="mr-2 text-[11px] text-muted">{rub(i.retail_price)}</s>}{i.qty} × {rub(i.price)}</span>
                      </div>
                    ))}
                  </div>
                  {o.returned_total > 0 && <p className="mt-2 text-[12px] text-muted">Возврат на {rub(o.returned_total)}{o.refunded_at ? `, деньги вернули ${new Date(o.refunded_at).toLocaleDateString("ru-RU")}` : ""}</p>}
                  {o.comment && <p className="mt-2 text-[12px] text-muted">Комментарий: {o.comment}</p>}
                  {o.status !== "canceled" && (
                    <div className="mt-3 max-w-[420px]">
                      <ReceiptList orderId={o.id} files={o.files ?? []} editable={o.receipts_editable} />
                      <UploadDrop url={`/api/b2b/orders/${o.id}/receipt`} title={o.receipts ? "Добавить ещё чек" : "Чек об оплате"} done={o.receipts ? `приложено: ${o.receipts}` : null} multiple />
                    </div>
                  )}
                  {o.status === "new" && <button type="button" disabled={busy === o.id} onClick={() => cancel(o.id)} className="pill pill-sm mt-3">Отменить заявку</button>}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
