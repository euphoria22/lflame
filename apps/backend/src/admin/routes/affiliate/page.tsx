import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Users } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Input, Label, Text, Textarea, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"

/**
 * Партнёрская программа: блогеры и сайты приводят покупателей по ссылке laflamme.ru/r/<код> или промокоду
 * и получают процент с оплаченных заказов. Заявки, ставки, начисления, выплаты, статистика, настройки.
 */
type PStatus = "pending" | "approved" | "rejected" | "blocked"
type Partner = {
  id: string; email: string; name: string; phone: string | null; links: string | null; about: string | null; status: PStatus
  code: string; promo_code: string | null; rate: number | null; outlet_rate: number | null; payout_details: string | null; manager_note: string | null
  created_at: string; clicks30: number; orders30: number; sales30: number; earned: number; to_pay: number
}
type CStatus = "pending" | "confirmed" | "paid" | "canceled"
type Commission = {
  id: string; partner_id: string; partner_name: string; order_id: string; order_number: number; source: "link" | "promo"; sub: string | null
  goods: number; outlet_goods: number; rate: number; outlet_rate: number; amount: number; status: CStatus; delivered_at: string | null; created_at: string; note: string | null
}
type Payout = { id: string; partner_id: string; partner_name: string; amount: number; status: "requested" | "paid" | "canceled"; details: string | null; note: string | null; paid_at: string | null; created_at: string }
type Settings = { enabled: boolean; rate: number; outlet_rate: number; promo_pct: number; cookie_days: number; hold_days: number; tier_threshold: number; tier_rate: number; min_payout: number }
type Summary = { clicks: number; orders: number; sales: number; earned: number; pending: number; confirmed: number; paid: number; requested: number; days: { day: string; clicks: number; orders: number; earned: number }[]; subs: { sub: string; clicks: number; orders: number; earned: number }[] }

const PST: Record<PStatus, { label: string; color: "orange" | "green" | "grey" | "red" }> = {
  pending: { label: "Заявка", color: "orange" }, approved: { label: "Работает", color: "green" }, rejected: { label: "Отклонён", color: "grey" }, blocked: { label: "Закрыт", color: "red" },
}
const CST: Record<CStatus, { label: string; color: "orange" | "blue" | "green" | "grey" }> = {
  pending: { label: "Ожидает", color: "orange" }, confirmed: { label: "Подтверждено", color: "blue" }, paid: { label: "Выплачено", color: "green" }, canceled: { label: "Отменено", color: "grey" },
}
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const date = (s: string) => new Date(s).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })
const SITE = typeof window !== "undefined" ? window.location.origin.replace("://admin.", "://") : ""

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(path, { method: init?.method ?? "GET", credentials: "include", headers: { "content-type": "application/json" }, body: init?.body ? JSON.stringify(init.body) : undefined })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((d as { message?: string }).message ?? "Ошибка")
  return d as T
}

function Stats({ partnerId }: { partnerId?: string }) {
  const [s, setS] = useState<Summary | null>(null)
  useEffect(() => { api<Summary>(`/admin/affiliate/summary${partnerId ? `?partner_id=${partnerId}` : ""}`).then(setS).catch((e) => toast.error(e.message)) }, [partnerId])
  if (!s) return <Text size="small">Загрузка…</Text>
  const max = Math.max(1, ...s.days.map((d) => d.clicks))
  const tile = (label: string, value: string) => <div className="rounded-md border border-ui-border-base px-3 py-2"><Text size="xsmall" className="text-ui-fg-subtle">{label}</Text><Text size="large" weight="plus">{value}</Text></div>
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        {tile("Переходы, 30 дн.", String(s.clicks))}
        {tile("Заказы", String(s.orders))}
        {tile("Конверсия", s.clicks ? `${((s.orders / s.clicks) * 100).toFixed(1)}%` : "—")}
        {tile("Продажи", rub(s.sales))}
        {tile("Начислено", rub(s.earned))}
        {tile("К выплате / ждёт", `${rub(s.confirmed)} / ${rub(s.pending)}`)}
      </div>
      <div className="flex h-24 items-end gap-0.5">
        {s.days.map((d) => (
          <div key={d.day} title={`${d.day}: переходов ${d.clicks}, заказов ${d.orders}`} className="flex-1 rounded-t bg-ui-bg-component" style={{ height: `${Math.max(2, (d.clicks / max) * 100)}%` }}>
            {d.orders > 0 && <div className="h-1.5 rounded-t bg-ui-fg-interactive" />}
          </div>
        ))}
      </div>
      {s.subs.filter((x) => x.sub).length > 0 && (
        <div className="text-sm">
          <Text size="xsmall" className="text-ui-fg-subtle">По подписям ссылок</Text>
          {s.subs.filter((x) => x.sub).slice(0, 10).map((x) => <div key={x.sub} className="flex justify-between border-t border-ui-border-base py-1"><span>{x.sub}</span><span className="text-ui-fg-subtle">{x.clicks} перех. · {x.orders} зак. · {rub(x.earned)}</span></div>)}
        </div>
      )}
    </div>
  )
}

function PartnerView({ p, onChanged }: { p: Partner; onChanged: () => void }) {
  const [f, setF] = useState({ rate: p.rate?.toString() ?? "", outlet_rate: p.outlet_rate?.toString() ?? "", promo_code: p.promo_code ?? "", code: p.code, manager_note: p.manager_note ?? "" })
  const set = async (body: Record<string, unknown>, ok: string) => {
    try { await api(`/admin/affiliate/partners/${p.id}`, { method: "POST", body }); onChanged(); toast.success(ok) } catch (e) { toast.error((e as Error).message) }
  }
  const link = `${SITE}/r/${p.code}`
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h2">{p.name} <Badge size="2xsmall" color={PST[p.status].color} className="ml-2 align-middle">{PST[p.status].label}</Badge></Heading>
          <Text size="small" className="text-ui-fg-subtle">{p.email}{p.phone ? ` · ${p.phone}` : ""} · заявка от {date(p.created_at)}</Text>
          {p.links && <Text size="small" className="mt-1 whitespace-pre-line">Где рассказывает: {p.links}</Text>}
          {p.about && <Text size="small" className="mt-1">О себе: {p.about}</Text>}
          {p.payout_details && <Text size="small" className="mt-1">Реквизиты: {p.payout_details}</Text>}
        </div>
        <div className="flex flex-wrap gap-2">
          {p.status !== "approved" && <Button size="small" onClick={() => set({ status: "approved" }, "Одобрен, партнёру ушло письмо")}>Одобрить</Button>}
          {p.status === "pending" && <Button size="small" variant="secondary" onClick={() => set({ status: "rejected" }, "Отклонено")}>Отклонить</Button>}
          {p.status === "approved" && <Button size="small" variant="danger" onClick={() => confirm("Закрыть доступ? Ссылка и промокод перестанут работать.") && set({ status: "blocked" }, "Доступ закрыт")}>Закрыть</Button>}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 px-6 py-4 md:grid-cols-5">
        <div><Label size="small">Код ссылки</Label><Input className="mt-1" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /><Text size="xsmall" className="mt-1 break-all text-ui-fg-muted">{link}</Text></div>
        <div><Label size="small">Промокод</Label><Input className="mt-1" placeholder="создастся при одобрении" value={f.promo_code} onChange={(e) => setF({ ...f, promo_code: e.target.value.toUpperCase() })} /></div>
        <div><Label size="small">Своя ставка, %</Label><Input className="mt-1" placeholder="по настройкам" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></div>
        <div><Label size="small">Своя ставка аутлета, %</Label><Input className="mt-1" placeholder="по настройкам" value={f.outlet_rate} onChange={(e) => setF({ ...f, outlet_rate: e.target.value })} /></div>
        <div className="flex items-end"><Button variant="secondary" className="w-full" onClick={() => set({ code: f.code, promo_code: f.promo_code || null, rate: f.rate === "" ? null : Number(f.rate.replace(",", ".")), outlet_rate: f.outlet_rate === "" ? null : Number(f.outlet_rate.replace(",", ".")) }, "Сохранено")}>Сохранить</Button></div>
      </div>
      <div className="px-6 py-4">
        <Label size="small">Заметка (партнёр не видит)</Label>
        <div className="mt-1 flex gap-2"><Textarea rows={2} value={f.manager_note} onChange={(e) => setF({ ...f, manager_note: e.target.value })} /><Button variant="secondary" onClick={() => set({ manager_note: f.manager_note }, "Сохранено")}>Сохранить</Button></div>
      </div>
      <div className="px-6 py-4"><Heading level="h3">Статистика за 30 дней</Heading><div className="mt-3"><Stats partnerId={p.id} /></div></div>
    </Container>
  )
}

function Partners() {
  const [list, setList] = useState<Partner[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(() => { api<{ partners: Partner[] }>("/admin/affiliate/partners").then((d) => setList(d.partners)).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  const cur = list.find((p) => p.id === open)
  return (
    <div className="flex flex-col gap-3">
      <Container className="p-0">
        {!list.length && <div className="px-6 py-6"><Text size="small" className="text-ui-fg-subtle">Заявок пока нет. Партнёры подают заявку на странице laflamme.ru/partner</Text></div>}
        {list.map((p) => (
          <button key={p.id} type="button" onClick={() => setOpen(open === p.id ? null : p.id)} className={`flex w-full items-center gap-4 border-b border-ui-border-base px-6 py-3 text-left text-sm last:border-0 hover:bg-ui-bg-base-hover ${open === p.id ? "bg-ui-bg-base-hover" : ""}`}>
            <Badge size="2xsmall" color={PST[p.status].color}>{PST[p.status].label}</Badge>
            <span className="flex-1 truncate font-medium">{p.name} <span className="font-normal text-ui-fg-subtle">· {p.promo_code ?? p.code}</span></span>
            <span className="w-28 text-right text-ui-fg-subtle">{p.clicks30} перех.</span>
            <span className="w-24 text-right text-ui-fg-subtle">{p.orders30} зак.</span>
            <span className="w-28 text-right">{rub(p.sales30)}</span>
            <span className="w-32 text-right text-ui-fg-subtle">к выплате {rub(p.to_pay)}</span>
          </button>
        ))}
      </Container>
      {cur && <PartnerView key={cur.id} p={cur} onChanged={load} />}
    </div>
  )
}

function Commissions() {
  const [rows, setRows] = useState<Commission[]>([])
  const [status, setStatus] = useState<"" | CStatus>("")
  const load = useCallback(() => { api<{ commissions: Commission[] }>(`/admin/affiliate/commissions${status ? `?status=${status}` : ""}`).then((d) => setRows(d.commissions)).catch((e) => toast.error(e.message)) }, [status])
  useEffect(load, [load])
  const set = async (id: string, s: CStatus, ok: string) => { try { await api(`/admin/affiliate/commissions/${id}`, { method: "POST", body: { status: s } }); load(); toast.success(ok) } catch (e) { toast.error((e as Error).message) } }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button size="small" variant={!status ? "primary" : "secondary"} onClick={() => setStatus("")}>Все</Button>
        {(Object.keys(CST) as CStatus[]).map((s) => <Button key={s} size="small" variant={status === s ? "primary" : "secondary"} onClick={() => setStatus(s)}>{CST[s].label}</Button>)}
      </div>
      <Container className="p-0">
        {!rows.length && <div className="px-6 py-6"><Text size="small" className="text-ui-fg-subtle">Начислений нет</Text></div>}
        {rows.map((m) => (
          <div key={m.id} className="flex flex-wrap items-center gap-3 border-b border-ui-border-base px-6 py-3 text-sm last:border-0">
            <span className="w-20">№ {m.order_number}</span>
            <Badge size="2xsmall" color={CST[m.status].color}>{CST[m.status].label}</Badge>
            <span className="flex-1 truncate">{m.partner_name} <span className="text-ui-fg-subtle">· {m.source === "promo" ? "промокод" : `ссылка${m.sub ? ` «${m.sub}»` : ""}`} · {date(m.created_at)}{m.delivered_at ? ` · получен ${date(m.delivered_at)}` : ""}{m.note ? ` · ${m.note}` : ""}</span></span>
            <span className="text-ui-fg-subtle">{rub(m.goods + m.outlet_goods)} × {m.rate}%{m.outlet_goods ? ` (аутлет ${m.outlet_rate}%)` : ""}</span>
            <span className="w-24 text-right font-medium">{rub(m.amount)}</span>
            {m.status === "pending" && <Button size="small" variant="secondary" onClick={() => set(m.id, "confirmed", "Подтверждено")}>Подтвердить</Button>}
            {(m.status === "pending" || m.status === "confirmed") && <Button size="small" variant="transparent" onClick={() => confirm("Отменить начисление?") && set(m.id, "canceled", "Отменено")}>Отменить</Button>}
            {m.status === "canceled" && <Button size="small" variant="transparent" onClick={() => set(m.id, "pending", "Возвращено в ожидание")}>Вернуть</Button>}
          </div>
        ))}
      </Container>
    </div>
  )
}

function Payouts() {
  const [rows, setRows] = useState<Payout[]>([])
  const load = useCallback(() => { api<{ payouts: Payout[] }>("/admin/affiliate/payouts").then((d) => setRows(d.payouts)).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  const act = async (id: string, action: "paid" | "cancel") => { try { await api(`/admin/affiliate/payouts/${id}`, { method: "POST", body: { action } }); load(); toast.success(action === "paid" ? "Выплата проведена" : "Отклонено") } catch (e) { toast.error((e as Error).message) } }
  const ST = { requested: { label: "Запрошена", color: "orange" as const }, paid: { label: "Выплачено", color: "green" as const }, canceled: { label: "Отклонена", color: "grey" as const } }
  return (
    <Container className="p-0">
      {!rows.length && <div className="px-6 py-6"><Text size="small" className="text-ui-fg-subtle">Запросов на выплату пока нет</Text></div>}
      {rows.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3 border-b border-ui-border-base px-6 py-3 text-sm last:border-0">
          <Badge size="2xsmall" color={ST[p.status].color}>{ST[p.status].label}</Badge>
          <span className="w-56 truncate font-medium">{p.partner_name}</span>
          <span className="flex-1 truncate text-ui-fg-subtle">{date(p.created_at)} · {p.details ?? "реквизитов нет"}{p.paid_at ? ` · выплачено ${date(p.paid_at)}` : ""}</span>
          <span className="w-28 text-right font-medium">{rub(p.amount)}</span>
          {p.status === "requested" && <>
            <Button size="small" onClick={() => confirm(`Отметить выплату ${rub(p.amount)} проведённой?`) && act(p.id, "paid")}>Выплачено</Button>
            <Button size="small" variant="transparent" onClick={() => act(p.id, "cancel")}>Отклонить</Button>
          </>}
        </div>
      ))}
    </Container>
  )
}

function SettingsTab() {
  const [s, setS] = useState<Settings | null>(null)
  useEffect(() => { api<{ settings: Settings }>("/admin/affiliate/settings").then((d) => setS(d.settings)).catch((e) => toast.error(e.message)) }, [])
  if (!s) return null
  const save = async () => { try { setS((await api<{ settings: Settings }>("/admin/affiliate/settings", { method: "POST", body: { ...s, enabled: undefined } })).settings); toast.success("Сохранено") } catch (e) { toast.error((e as Error).message) } }
  const field = (k: Exclude<keyof Settings, "enabled">, label: string, hint?: string) => (
    <div><Label size="small">{label}</Label><Input className="mt-1" value={s[k]} onChange={(e) => setS({ ...s, [k]: Number(e.target.value.replace(",", ".").replace(/[^\d.]/g, "")) || 0 })} />{hint && <Text size="xsmall" className="mt-1 text-ui-fg-muted">{hint}</Text>}</div>
  )
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4"><Heading level="h2">Условия программы</Heading><Text size="small" className="text-ui-fg-subtle">Для всех партнёров, у кого нет своей ставки. Изменения — для новых заказов.</Text></div>
      <div className="grid grid-cols-1 gap-4 px-6 py-4 md:grid-cols-4">
        {field("rate", "Ставка партнёра, %", "С суммы товаров после скидок, без доставки")}
        {field("outlet_rate", "Ставка на аутлет, %")}
        {field("promo_pct", "Скидка по промокоду, %", "Не суммируется с Club, на аутлет не действует")}
        {field("cookie_days", "Ссылка помнится, дней", "Засчитывается последний переход")}
        {field("hold_days", "Подтверждение через, дней", "После получения заказа — срок возврата")}
        {field("tier_threshold", "Порог повышенной ставки, ₽", "Продажи партнёра за 30 дней")}
        {field("tier_rate", "Повышенная ставка, %")}
        {field("min_payout", "Минимальная выплата, ₽")}
      </div>
      <div className="flex justify-end px-6 py-3"><Button onClick={save}>Сохранить</Button></div>
    </Container>
  )
}

/** Программа на сайте: включена или нет. Выключена — нет страницы и ссылки в подвале, ссылки и промокоды партнёров не действуют */
function EnabledSwitch() {
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api<{ settings: Settings }>("/admin/affiliate/settings").then((d) => setOn(d.settings.enabled)).catch((e) => toast.error(e.message)) }, [])
  if (on === null) return null
  const set = async (v: boolean) => {
    if (!v && !confirm("Выключить партнёрскую программу? Страница пропадёт с сайта, ссылки и промокоды партнёров перестанут действовать. Начисленное сохранится.")) return
    setBusy(true)
    try { setOn((await api<{ settings: Settings }>("/admin/affiliate/settings", { method: "POST", body: { enabled: v } })).settings.enabled); toast.success(v ? "Программа включена" : "Программа выключена") }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="flex items-center gap-3 rounded-md border border-ui-border-base px-3 py-2">
      <Badge size="2xsmall" color={on ? "green" : "grey"}>{on ? "Включена на сайте" : "Выключена"}</Badge>
      <Button size="small" variant={on ? "secondary" : "primary"} isLoading={busy} onClick={() => set(!on)}>{on ? "Выключить" : "Включить"}</Button>
    </div>
  )
}

const AffiliatePage = () => {
  const [tab, setTab] = useState<"stats" | "partners" | "commissions" | "payouts" | "settings">("partners")
  const btn = (k: typeof tab, label: string) => <Button size="small" variant={tab === k ? "primary" : "secondary"} onClick={() => setTab(k)}>{label}</Button>
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h1">Партнёрская программа</Heading>
          <Text size="small" className="text-ui-fg-subtle">Блогеры и сайты приводят покупателей по ссылке или промокоду и получают процент с заказов. Кабинет партнёра — laflamme.ru/partner.</Text>
        </div>
        <EnabledSwitch />
        <div className="flex w-full flex-wrap gap-2">{btn("stats", "Сводка")}{btn("partners", "Партнёры")}{btn("commissions", "Начисления")}{btn("payouts", "Выплаты")}{btn("settings", "Условия")}</div>
      </Container>
      {tab === "stats" && <Container className="p-6"><Stats /></Container>}
      {tab === "partners" && <Partners />}
      {tab === "commissions" && <Commissions />}
      {tab === "payouts" && <Payouts />}
      {tab === "settings" && <SettingsTab />}
    </div>
  )
}

export const config = defineRouteConfig({ label: "Партнёрская программа", nested: "/promotions", rank: 10, icon: Users })

export default AffiliatePage
