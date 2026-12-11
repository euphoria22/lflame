"use client"

import { rub, type B2bMoneyPage, type B2bSettlementRow } from "@/lib/b2b-types"

const date = (s: string) => new Date(s).toLocaleDateString("ru-RU")
const KIND = { sale: "Распродажа", buyout: "Выкуп", adjust: "Правка" }

/** Почему по заказу кто-то кому-то должен — одной строкой */
function why(o: B2bSettlementRow, dep: boolean) {
  const ship = o.delivery ? ` + СДЭК ${rub(o.delivery)}` : ""
  if (o.sale_own) {
    const earn = o.commission > 0 ? `ваш заработок ${rub(o.commission)} (дороже цены сайта), депозита нет` : `комиссии нет${dep && o.deposit ? `, на депозит +${rub(o.deposit)}` : ""}`
    return o.deferred
      ? `Распродажа, своя цена ${rub(o.retail)}, деньги у вас: вы должны ${rub(o.drop)}${ship}; ${earn}`
      : `Распродажа, своя цена ${rub(o.retail)}, покупатель заплатил нам; ${earn}`
  }
  if (o.sale_pct !== null) {
    return o.deferred
      ? `Распродажа −${o.sale_pct}%, деньги у вас: вы должны ${rub(o.drop)}${ship}. Комиссии нет${dep && o.deposit ? `, на депозит +${rub(o.deposit)}` : ""}`
      : `Распродажа −${o.sale_pct}%, покупатель заплатил нам. Комиссии нет${dep && o.deposit ? `, на депозит +${rub(o.deposit)}` : ""}`
  }
  // Своя цена, заработок — на депозит: во взаимозачёте комиссии нет
  if (o.deposit > 0) {
    return o.deferred
      ? `Своя цена, деньги у вас: вы должны цену продажи ${rub(o.retail)}${ship}. Ваш заработок ${rub(o.deposit)} — на депозит`
      : `Своя цена, покупатель заплатил нам ${rub(o.retail)}${ship}. Ваш заработок ${rub(o.deposit)} — на депозит`
  }
  if (o.commission === 0 && o.retail > 0) {
    return o.deferred ? `Заказ с сайта без комиссии: вы должны полную цену ${rub(o.retail)}${ship}` : `Покупатель заплатил нам ${rub(o.retail)}${ship}, без комиссии`
  }
  return o.deferred
    ? `Заказ с сайта, деньги у вас: продали за ${rub(o.retail)}, вы должны свою цену ${rub(o.drop)}${ship}`
    : `Покупатель заплатил нам ${rub(o.retail)}${ship}: ваш заработок ${rub(o.commission)}`
}

/** Расчёты партнёра: кто кому должен и почему, история взаимозачётов, депозит на выкуп */
export function B2bMoneyView({ data }: { data: B2bMoneyPage }) {
  const c = data.current
  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-24 pt-6 md:px-6">
      <h1 className="text-[24px] tracking-tight">Расчёты</h1>
      <p className="mt-1 max-w-[720px] text-[13px] leading-relaxed text-muted">
        Раз в месяц делаем взаимозачёт по отправленным дроп-заказам: заказы с сайта (деньги у вас) минус ваш заработок по обычным заказам (деньги у нас).
        {data.deposit_enabled ? " Заказы «Распродажа в депозит» без заработка пополняют депозит на выкуп." : null}
      </p>

      <div className={`mt-6 grid gap-4 ${data.deposit_enabled ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
        <div className="rounded-2xl border border-line p-4">
          <p className="eyebrow text-muted">Сейчас к взаимозачёту</p>
          <p className="mt-2 font-mono text-[24px]">{rub(Math.abs(c.net))}</p>
          <p className="mt-1 text-[13px]">{c.net > 0 ? "вы переводите нам" : c.net < 0 ? "мы переводим вам" : "никто никому не должен"}</p>
          <p className="mt-2 text-[12px] text-muted">С сайта {rub(c.site_owed)} − ваш заработок {rub(c.commission)} · {c.orders.length} заказ.</p>
        </div>
        {data.deposit_enabled && <div className="rounded-2xl border border-line p-4">
          <p className="eyebrow text-muted">Депозит на выкуп</p>
          <p className="mt-2 font-mono text-[24px]">{rub(data.deposit.balance)}</p>
          <p className="mt-1 text-[13px]">{data.sale ? `с распродаж: сумма заказа × ${data.plan?.k ?? data.deposit_k}` : "пополняется с заказов по распродаже"}</p>
          {data.plan && (
            <div className="mt-2">
              <div className="h-1.5 overflow-hidden rounded-full bg-black/5"><div className="h-full bg-foreground" style={{ width: `${Math.min(100, (data.plan.total / data.plan.from) * 100)}%` }} /></div>
              <p className="mt-1 text-[12px] text-muted">{data.plan.total >= data.plan.from
                ? `План месяца выполнен: ${rub(data.plan.total)} — × ${data.plan.k_high} за весь месяц`
                : `Распродажа за месяц: ${rub(data.plan.total)} из ${rub(data.plan.from)}. Наберёте план — × ${data.plan.k_high} за весь месяц`}</p>
            </div>
          )}
          <p className="mt-2 text-[12px] text-muted">Тратится на выкуп партий для вашего магазина</p>
        </div>}
        <div className="rounded-2xl border border-line p-4">
          <p className="eyebrow text-muted">Последний взаимозачёт</p>
          {data.history[0] ? (
            <>
              <p className="mt-2 font-mono text-[24px]">{rub(Math.abs(data.history[0].net))}</p>
              <p className="mt-1 text-[13px]">{data.history[0].net >= 0 ? "вы перевели нам" : "мы перевели вам"}</p>
              <p className="mt-2 text-[12px] text-muted">{date(data.history[0].created_at)} · {data.history[0].orders} заказ.</p>
            </>
          ) : <p className="mt-2 text-[13px] text-muted">Ещё не было</p>}
        </div>
      </div>

      <h2 className="mt-10 text-[18px] tracking-tight">Заказы к взаимозачёту</h2>
      {!c.orders.length ? <p className="mt-3 text-[14px] text-muted">Отправленных незакрытых заказов нет.</p> : (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-line">
          <table className="w-full text-[13px]">
            <thead className="bg-black/[0.03] text-left text-[11px] text-muted">
              <tr>
                <th className="px-3 py-2 font-normal">Заказ</th>
                <th className="px-3 py-2 font-normal">Почему</th>
                <th className="px-3 py-2 text-right font-normal">Вы должны</th>
                <th className="px-3 py-2 text-right font-normal">Мы должны</th>
                {data.deposit_enabled && <th className="px-3 py-2 text-right font-normal">Депозит</th>}
              </tr>
            </thead>
            <tbody>
              {c.orders.map((o) => (
                <tr key={o.id} className="border-t border-line align-top">
                  <td className="whitespace-nowrap px-3 py-2">№ {o.number}{o.partner_ref && <span className="text-muted"> · {o.partner_ref}</span>}<div className="text-[11px] text-muted">{o.shipped_at ? `отправлен ${date(o.shipped_at)}` : ""}</div></td>
                  <td className="px-3 py-2">{why(o, data.deposit_enabled)}</td>
                  <td className="px-3 py-2 text-right font-mono">{o.deferred ? rub(o.due) : "—"}</td>
                  <td className="px-3 py-2 text-right font-mono">{!o.deferred && o.commission > 0 ? rub(o.commission) : "—"}</td>
                  {data.deposit_enabled && <td className="px-3 py-2 text-right font-mono">{o.deposit ? `+${rub(o.deposit)}` : "—"}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line font-medium">
                <td className="px-3 py-2" colSpan={2}>Итого</td>
                <td className="px-3 py-2 text-right font-mono">{rub(c.site_owed)}</td>
                <td className="px-3 py-2 text-right font-mono">{rub(c.commission)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <div className="mt-10 grid gap-8 md:grid-cols-2">
        <section>
          <h2 className="text-[18px] tracking-tight">Взаимозачёты</h2>
          {!data.history.length ? <p className="mt-3 text-[14px] text-muted">Пока не было.</p> : (
            <div className="mt-3 divide-y divide-line border-y border-line text-[13px]">
              {data.history.map((h) => (
                <div key={h.id} className="py-2.5">
                  <div className="flex justify-between gap-3"><span>{date(h.created_at)} · по {h.period_to.split("-").reverse().join(".")}</span><span className="font-mono">{h.net >= 0 ? `вы → нам ${rub(h.net)}` : `мы → вам ${rub(-h.net)}`}</span></div>
                  <p className="mt-0.5 text-[12px] text-muted">С сайта {rub(h.site_owed)} − ваш заработок {rub(h.commission)} · заказы {(h.order_ids ?? []).map((n) => `№ ${n}`).join(", ")}</p>
                </div>
              ))}
            </div>
          )}
        </section>
        {data.deposit_enabled && (
        <section>
          <h2 className="text-[18px] tracking-tight">Депозит: история</h2>
          {!data.deposit.entries.length ? <p className="mt-3 text-[14px] text-muted">Движений пока нет.</p> : (
            <div className="mt-3 divide-y divide-line border-y border-line text-[13px]">
              {data.deposit.entries.map((e) => (
                <div key={e.id} className="flex justify-between gap-3 py-2.5">
                  <span>{date(e.created_at)} · {KIND[e.kind]}{e.order_number ? `, заказ № ${e.order_number}` : ""}{e.note ? <span className="block text-[12px] text-muted">{e.note}</span> : null}</span>
                  <span className={`shrink-0 font-mono ${e.amount < 0 ? "text-sale" : ""}`}>{e.amount > 0 ? "+" : ""}{rub(e.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
        )}
      </div>
    </div>
  )
}
