"use client"

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"

import type { PartnerCommission, PartnerMe, PartnerPayout, PartnerSummary } from "@/lib/partner-types"

const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const date = (s: string) => new Date(s).toLocaleDateString("ru-RU")
const field = "h-11 w-full rounded-xl border border-line bg-transparent px-3 text-[14px] outline-none focus:border-foreground"

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/partner/${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const d = (await r.json().catch(() => ({}))) as T & { error?: string }
  if (!r.ok) throw new Error(d.error ?? "Не получилось, попробуйте ещё раз")
  return d
}

/** Заявка в программу */
export function PartnerApply({ email, rejected }: { email: string; rejected: boolean }) {
  const router = useRouter()
  const [f, setF] = useState({ name: "", phone: "", links: "", about: "" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const send = async () => {
    setBusy(true); setError(null)
    try { await call("apply", f); router.refresh() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="mx-auto max-w-[760px] px-4 pb-24 pt-8 md:px-6">
      <h2 className="text-[20px] tracking-tight">Заявка</h2>
      {rejected && <p className="mt-2 text-[13px] text-sale">Прошлую заявку мы отклонили. Можно отправить новую — расскажите подробнее о площадке.</p>}
      <p className="mt-1 text-[13px] text-muted">Почта для входа и писем: {email}</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Имя или название блога" className={field} />
        <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="Телефон или Telegram" className={field} />
      </div>
      <textarea value={f.links} onChange={(e) => setF({ ...f, links: e.target.value })} rows={3} placeholder="Где будете рассказывать о нас: ссылки на блог, канал, сайт" className="mt-3 w-full rounded-xl border border-line p-3 text-[14px] outline-none focus:border-foreground" />
      <textarea value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} rows={3} placeholder="Пара слов о себе и аудитории — необязательно" className="mt-3 w-full rounded-xl border border-line p-3 text-[14px] outline-none focus:border-foreground" />
      {error && <p className="mt-2 text-[13px] text-sale">{error}</p>}
      <button type="button" disabled={busy || !f.name || !f.links} onClick={send} className="mt-4 h-12 rounded-full bg-foreground px-8 text-[14px] text-background disabled:opacity-40">{busy ? "Отправляем…" : "Отправить заявку"}</button>
    </div>
  )
}

function Copy({ text, label = "Скопировать" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" onClick={async () => { await navigator.clipboard.writeText(text).catch(() => null); setDone(true); setTimeout(() => setDone(false), 1500) }} className="shrink-0 text-[12px] text-muted underline underline-offset-4 hover:text-foreground">
      {done ? "Скопировано" : label}
    </button>
  )
}

function Overview({ s }: { s: PartnerSummary | null }) {
  if (!s) return <p className="text-[14px] text-muted">Загрузка…</p>
  const max = Math.max(1, ...s.days.map((d) => d.clicks))
  const tile = (label: string, value: string, hint?: string) => (
    <div className="rounded-2xl border border-line p-4"><p className="eyebrow text-muted">{label}</p><p className="mt-2 font-mono text-[22px]">{value}</p>{hint && <p className="mt-1 text-[12px] text-muted">{hint}</p>}</div>
  )
  return (
    <div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tile("Переходы", String(s.clicks), "за 30 дней")}
        {tile("Заказы", String(s.orders), s.clicks ? `конверсия ${((s.orders / s.clicks) * 100).toFixed(1)}%` : undefined)}
        {tile("Продажи", rub(s.sales), "за 30 дней")}
        {tile("Заработано", rub(s.earned), "за 30 дней")}
      </div>
      <div className="mt-6 rounded-2xl border border-line p-4">
        <div className="flex items-baseline justify-between"><p className="eyebrow text-muted">Переходы и заказы по дням</p><p className="text-[12px] text-muted">заказ — тёмная отметка</p></div>
        <div className="mt-4 flex h-28 items-end gap-[3px]">
          {s.days.map((d) => (
            <div key={d.day} title={`${date(d.day)}: переходов ${d.clicks}, заказов ${d.orders}, ${rub(d.earned)}`} className="relative flex-1 rounded-t bg-black/10" style={{ height: `${Math.max(3, (d.clicks / max) * 100)}%` }}>
              {d.orders > 0 && <span className="absolute inset-x-0 top-0 h-1.5 rounded-t bg-foreground" />}
            </div>
          ))}
        </div>
      </div>
      {s.subs.some((x) => x.sub) && (
        <div className="mt-6">
          <p className="eyebrow text-muted">По подписям ссылок</p>
          <div className="mt-2 divide-y divide-line border-y border-line text-[13px]">
            {s.subs.map((x) => (
              <div key={x.sub || "—"} className="flex justify-between gap-3 py-2"><span>{x.sub || "без подписи"}</span><span className="font-mono text-muted">{x.clicks} перех. · {x.orders} зак. · {rub(x.earned)}</span></div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function Links({ me, site }: { me: PartnerMe; site: string }) {
  const p = me.partner!
  const [page, setPage] = useState("")
  const [sub, setSub] = useState("")
  const base = `${site}/r/${p.code}`
  // Адрес любой страницы сайта → ссылка партнёра на неё
  let path = "/"
  try { path = page.trim() ? new URL(page.trim(), site).pathname + new URL(page.trim(), site).search : "/" } catch { path = "/" }
  const params = new URLSearchParams()
  if (path !== "/") params.set("to", path)
  if (sub.trim()) params.set("sub", sub.trim().slice(0, 40))
  const link = params.toString() ? `${base}?${params}` : base
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="rounded-2xl border border-line p-4">
        <p className="eyebrow text-muted">Ваша ссылка</p>
        <div className="mt-2 flex items-baseline justify-between gap-3"><span className="break-all font-mono text-[14px]">{base}</span><Copy text={base} /></div>
        <p className="mt-3 text-[12px] leading-relaxed text-muted">Ведёт на главную. Покупатель помнится {me.terms.cookie_days} дней после перехода.</p>
        <p className="eyebrow mt-6 text-muted">Промокод для покупателей</p>
        <div className="mt-2 flex items-baseline justify-between gap-3"><span className="font-mono text-[22px]">{p.promo_code ?? "—"}</span>{p.promo_code && <Copy text={p.promo_code} />}</div>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">Покупателю −{me.terms.promo_pct}% (кроме аутлета), вам — процент с заказа. Работает без ссылки: для сторис, видео, подкастов.</p>
      </section>
      <section className="rounded-2xl border border-line p-4">
        <p className="eyebrow text-muted">Ссылка на товар или раздел</p>
        <input value={page} onChange={(e) => setPage(e.target.value)} placeholder="Вставьте адрес страницы laflamme.ru" className={`${field} mt-3`} />
        <input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Подпись: insta, tg-пост, обзор — необязательно" className={`${field} mt-2`} />
        <div className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-black/[0.03] p-3"><span className="break-all font-mono text-[12px]">{link}</span><Copy text={link} /></div>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">Подпись помогает понять, какой пост или канал приносит продажи — она видна в сводке.</p>
      </section>
    </div>
  )
}

const CST = { pending: "ждёт получения", confirmed: "подтверждено", paid: "выплачено", canceled: "отменено" }

function Orders({ rows }: { rows: PartnerCommission[] | null }) {
  if (!rows) return <p className="text-[14px] text-muted">Загрузка…</p>
  if (!rows.length) return <p className="text-[14px] text-muted">Заказов пока нет. Поделитесь ссылкой или промокодом — первые продажи появятся здесь.</p>
  return (
    <div className="overflow-x-auto rounded-2xl border border-line">
      <table className="w-full text-[13px]">
        <thead className="bg-black/[0.03] text-left text-[11px] text-muted">
          <tr><th className="px-3 py-2 font-normal">Заказ</th><th className="px-3 py-2 font-normal">Откуда</th><th className="px-3 py-2 text-right font-normal">Сумма</th><th className="px-3 py-2 text-right font-normal">Начислено</th><th className="px-3 py-2 font-normal">Статус</th></tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id} className="border-t border-line">
              <td className="px-3 py-2">№ {m.order_number}<div className="text-[11px] text-muted">{date(m.created_at)}</div></td>
              <td className="px-3 py-2">{m.source === "promo" ? "промокод" : `ссылка${m.sub ? ` «${m.sub}»` : ""}`}</td>
              <td className="px-3 py-2 text-right font-mono">{rub(m.goods + m.outlet_goods)}<div className="text-[11px] text-muted">{m.rate}%{m.outlet_goods ? `, аутлет ${m.outlet_rate}%` : ""}</div></td>
              <td className="px-3 py-2 text-right font-mono">{rub(m.amount)}</td>
              <td className={`px-3 py-2 ${m.status === "canceled" ? "text-muted" : m.status === "pending" ? "" : "text-emerald-800"}`}>{CST[m.status]}{m.note ? <div className="text-[11px] text-muted">{m.note}</div> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Payouts({ me, s, onChanged }: { me: PartnerMe; s: PartnerSummary | null; onChanged: () => void }) {
  const p = me.partner!
  const [rows, setRows] = useState<PartnerPayout[] | null>(null)
  const [details, setDetails] = useState(p.payout_details ?? "")
  const [msg, setMsg] = useState<string | null>(null)
  const load = useCallback(() => { call<{ payouts: PartnerPayout[] }>("payouts").then((d) => setRows(d.payouts)).catch(() => setRows([])) }, [])
  useEffect(load, [load])
  const save = async () => { try { await call("details", { payout_details: details }); setMsg("Реквизиты сохранены") } catch (e) { setMsg((e as Error).message) } }
  const request = async () => { try { await call("payouts", {}); setMsg("Запрос отправлен — выплатим в течение нескольких дней"); load(); onChanged() } catch (e) { setMsg((e as Error).message) } }
  const ST = { requested: "запрошена", paid: "выплачено", canceled: "отклонена" }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="rounded-2xl border border-line p-4">
        <p className="eyebrow text-muted">Баланс</p>
        <dl className="mt-3 space-y-2 text-[14px]">
          <div className="flex justify-between"><dt className="text-muted">Можно вывести</dt><dd className="font-mono text-[20px]">{rub(s?.balance ?? 0)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Ждёт подтверждения</dt><dd className="font-mono">{rub(s?.pending ?? 0)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Запрошено</dt><dd className="font-mono">{rub(s?.requested ?? 0)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Выплачено всего</dt><dd className="font-mono">{rub(s?.paid ?? 0)}</dd></div>
        </dl>
        <button type="button" disabled={(s?.balance ?? 0) < me.terms.min_payout} onClick={request} className="mt-4 h-11 w-full rounded-full bg-foreground text-[14px] text-background disabled:opacity-40">Запросить выплату</button>
        <p className="mt-2 text-[12px] text-muted">От {rub(me.terms.min_payout)}. Начисление подтверждается через {me.terms.hold_days} дней после получения заказа покупателем.</p>
      </section>
      <section className="rounded-2xl border border-line p-4">
        <p className="eyebrow text-muted">Реквизиты для выплат</p>
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={4} placeholder="Самозанятый или ИП, ИНН, номер карты или счёта и банк" className="mt-3 w-full rounded-xl border border-line p-3 text-[14px] outline-none focus:border-foreground" />
        <button type="button" onClick={save} className="pill pill-sm mt-2">Сохранить</button>
        {msg && <p className="mt-2 text-[13px]">{msg}</p>}
        <p className="eyebrow mt-6 text-muted">История выплат</p>
        {!rows?.length ? <p className="mt-2 text-[13px] text-muted">Пока не было</p> : (
          <div className="mt-2 divide-y divide-line border-y border-line text-[13px]">
            {rows.map((x) => <div key={x.id} className="flex justify-between py-2"><span>{date(x.created_at)} · {ST[x.status]}</span><span className="font-mono">{rub(x.amount)}</span></div>)}
          </div>
        )}
      </section>
    </div>
  )
}

/** Кабинет партнёра: сводка, ссылки и промокод, заказы, выплаты */
export function PartnerCabinet({ me, site }: { me: PartnerMe; site: string }) {
  const [tab, setTab] = useState<"overview" | "links" | "orders" | "payouts">("overview")
  const [s, setS] = useState<PartnerSummary | null>(null)
  const [orders, setOrders] = useState<PartnerCommission[] | null>(null)
  const load = useCallback(() => {
    call<PartnerSummary>("summary").then(setS).catch(() => null)
    call<{ commissions: PartnerCommission[] }>("commissions").then((d) => setOrders(d.commissions)).catch(() => setOrders([]))
  }, [])
  useEffect(load, [load])
  const p = me.partner!
  const rate = p.rate ?? me.terms.rate
  const tabBtn = (k: typeof tab, label: string) => (
    <button type="button" onClick={() => setTab(k)} className={`rounded-full px-4 py-2 text-[13px] ${tab === k ? "bg-foreground text-background" : "hover:bg-black/5"}`}>{label}</button>
  )
  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-24 pt-8 md:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-muted">Партнёрская программа</p>
          <h1 className="mt-1 text-[26px] tracking-tight">{p.name}</h1>
          <p className="mt-1 text-[13px] text-muted">Ваша ставка {rate}% · аутлет {p.outlet_rate ?? me.terms.outlet_rate}% · промокод {p.promo_code ?? "—"}</p>
        </div>
        <div className="text-right"><p className="text-[12px] text-muted">Можно вывести</p><p className="font-mono text-[22px]">{rub(s?.balance ?? 0)}</p></div>
      </div>
      <div className="mt-6 flex flex-wrap gap-1 border-b border-line pb-3">{tabBtn("overview", "Сводка")}{tabBtn("links", "Ссылки и промокод")}{tabBtn("orders", "Заказы")}{tabBtn("payouts", "Выплаты")}</div>
      <div className="mt-6">
        {tab === "overview" && <Overview s={s} />}
        {tab === "links" && <Links me={me} site={site} />}
        {tab === "orders" && <Orders rows={orders} />}
        {tab === "payouts" && <Payouts me={me} s={s} onChanged={load} />}
      </div>
    </div>
  )
}
