import { rub, type B2bOrder } from "@/lib/b2b-types"

/**
 * Подытог сразу после оформления дроп-заказа: всё по заказу на одном экране —
 * партнёры скриншотят его и пересылают менеджеру в Telegram.
 */
export function DropSummary({ order, prepay }: { order: B2bOrder; prepay: boolean }) {
  const d = order.drop
  if (!d) return null
  const m = d.money
  const r = d.recipient
  const at = new Date(order.created_at).toLocaleString("ru-RU", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })
  const units = order.items.reduce((a, i) => a + i.qty, 0)
  // Цена, которую платит покупатель: при распродаже — цена со скидкой, иначе — розница или своя цена партнёра
  const paid = (i: B2bOrder["items"][number]) => (m.sale_pct !== null ? i.price : Math.max(i.retail_price ?? 0, i.price))
  const row = (k: string, v: React.ReactNode, strong = false) => (
    <div className={`flex justify-between gap-4 ${strong ? "border-t border-line pt-2 text-[16px]" : "text-[14px]"}`}><dt className={strong ? "" : "text-muted"}>{k}</dt><dd className="text-right font-mono">{v}</dd></div>
  )
  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-emerald-200 bg-white">
      <div className="bg-emerald-50 px-5 py-4 text-emerald-900">
        <p className="text-[18px] tracking-tight">Заказ № {order.number} оформлен ✓</p>
        <p className="mt-0.5 text-[13px]">{at}{d.partner_ref ? ` · у вас № ${d.partner_ref}` : ""} · {d.from_site ? "заказ с вашего сайта" : "обычный заказ"}</p>
      </div>
      <div className="grid gap-5 px-5 py-4 md:grid-cols-2">
        <div>
          <p className="eyebrow text-muted">Товары · {units} шт</p>
          <ul className="mt-2 space-y-1.5 text-[14px]">
            {order.items.map((i, k) => (
              <li key={k} className="flex justify-between gap-3">
                <span className="min-w-0">{i.brand ? <span className="font-mono text-[11px] uppercase text-muted">{i.brand} </span> : null}{i.title}{i.size ? <span className="text-muted"> · {i.size}</span> : null}{i.qty > 1 ? <span className="text-muted"> × {i.qty}</span> : null}</span>
                <span className="shrink-0 font-mono">{rub(i.qty * paid(i))}</span>
              </li>
            ))}
          </ul>
          <p className="eyebrow mt-4 text-muted">Получатель и отправка</p>
          <p className="mt-2 text-[14px] leading-relaxed">
            {[r?.name, r?.phone].filter(Boolean).join(", ") || "—"}
            {r?.city && <><br />{r.city}{r.pvz_address ? `, ПВЗ: ${r.pvz_address}` : r.address ? `, ${r.address}` : ""}</>}
            <br /><span className="text-muted">{d.shipping === "cdek" ? `СДЭК от магазина${d.delivery_cost ? ` · ${rub(d.delivery_cost)}` : ""}` : d.carrier ? `${d.carrier} от магазина${d.delivery_cost ? ` · ${rub(d.delivery_cost)}` : ""}` : d.has_label ? "Ваша накладная — приложена" : "Ваша накладная — нужно приложить"}</span>
            <br /><span className="text-muted">{order.receipts > 1 ? `Чеки об оплате — приложено ${order.receipts}` : `Чек об оплате — ${order.receipts ? "приложен" : "нет"}`}</span>
          </p>
        </div>
        <div>
          <p className="eyebrow text-muted">Деньги</p>
          <dl className="mt-2 space-y-2">
            {m.sale_pct !== null && row("Распродажа", `−${m.sale_pct}%`)}
            {m.sale_own && row("Распродажа", "в депозит")}
            {row(m.sale_pct !== null ? "Сумма со скидкой" : "Цена продажи", rub(m.retail))}
            {m.delivery > 0 && row("Доставка", rub(m.delivery))}
            {row(d.deferred ? "Во взаимозачёт" : "Покупатель платит", rub(m.due), true)}
            {m.sale_own && m.commission > 0 && row("Ваш заработок", rub(m.commission))}
            {m.sale_own ? m.deposit > 0 && row("На депозит после отправки", `+${rub(m.deposit)}`) : m.deposit > 0
              ? row(m.sale_pct !== null || m.sale_own ? "На депозит после отправки" : "Ваш заработок — на депозит", `+${rub(m.deposit)}`)
              : m.commission > 0 && row("Ваш заработок", rub(m.commission))}
          </dl>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">
            {d.deferred ? "Отправим после подтверждения менеджером." : `Менеджер подтвердит наличие${prepay ? " и пришлёт реквизиты для оплаты покупателем" : ""}, после оплаты отправим.`}
          </p>
        </div>
      </div>
    </section>
  )
}
