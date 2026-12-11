import { ArrowUpRightMini, PencilSquare, SquareTwoStack, XMark } from "@medusajs/icons"
import { Badge, Button, Checkbox, IconButton, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { ReactNode, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { ReconHomeBlock } from "../recon"
import { Home, HomeOrder, Person, Plan, StockData, Task } from "./types"
import { ago, api, Block, BlockError, dayMonth, isErr, num, plural, rub, stamp, store } from "./ui"

/** Вкладка «Сегодня» «Главной» (ТЗ, п. 9.2) */

type Reload = () => void

// ── Задачи ──

export function TaskForm({ people, initial, onDone, onCancel, today }: {
  people: Person[]; today: string; onDone: Reload; onCancel: () => void
  initial?: Task
}) {
  const [title, setTitle] = useState(initial?.title ?? "")
  const [note, setNote] = useState(initial?.note ?? "")
  const [date, setDate] = useState(initial?.date ?? today)
  const [who, setWho] = useState(initial?.assignee ?? "")
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const body = { title, note, date, assignee: who || null }
      if (initial) await api(`/tasks/${initial.id}`, { edit: body })
      else await api("/tasks", body)
      toast.success(initial ? "Задача изменена" : "Задача поставлена")
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const editable = !initial || initial.kind === "manual" || initial.kind === "recurring"
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-ui-border-base bg-ui-bg-subtle p-4">
      {editable && (
        <div><Label size="small">Что сделать</Label><Input className="mt-1" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: протереть пыль на полках" autoFocus /></div>
      )}
      <div><Label size="small">Подробности (если нужно)</Label><Textarea className="mt-1" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="flex flex-wrap gap-3">
        {editable && <div><Label size="small">Когда</Label><Input className="mt-1" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>}
        <div className="min-w-[200px]">
          <Label size="small">Кому</Label>
          <Select value={who || "crew"} onValueChange={(v) => setWho(v === "crew" ? "" : v)}>
            <Select.Trigger className="mt-1"><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="crew">Кто на смене</Select.Item>
              {people.map((p) => <Select.Item key={p.id} value={p.id}>{p.name}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="small" isLoading={busy} onClick={save}>{initial ? "Сохранить" : "Поставить задачу"}</Button>
        <Button size="small" variant="secondary" onClick={onCancel}>Отмена</Button>
      </div>
    </div>
  )
}

async function cancelTask(t: Task, reload: Reload) {
  if (!confirm(`Снять задачу «${t.title}»? Она пропадёт у сотрудников.`)) return
  try {
    await api(`/tasks/${t.id}`, { edit: { cancel: true } })
    reload()
  } catch (e) {
    toast.error((e as Error).message)
  }
}

async function mark(t: Task, done: boolean, reload: Reload, check_id?: string) {
  try {
    await api(`/tasks/${t.id}`, { done, check_id })
    reload()
  } catch (e) {
    toast.error((e as Error).message)
  }
}

function TaskItem({ t, owner, today, people, reload, showDate }: { t: Task; owner: boolean; today: string; people: Person[]; reload: Reload; showDate?: boolean }) {
  const [edit, setEdit] = useState(false)
  const done = t.status === "done"
  if (edit) return <div className="px-5 py-3"><TaskForm people={people} today={today} initial={t} onDone={() => { setEdit(false); reload() }} onCancel={() => setEdit(false)} /></div>
  return (
    <div className="group flex items-start gap-3 px-5 py-3">
      <Checkbox className="mt-0.5" checked={done} onCheckedChange={(v) => mark(t, v === true, reload)} />
      <div className="min-w-0 flex-1">
        <Text size="small" weight="plus" className={done ? "text-ui-fg-muted line-through" : ""}>{t.title}</Text>
        {t.note && <Text size="small" className="whitespace-pre-line text-ui-fg-subtle">{t.note}</Text>}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {showDate && <Badge size="2xsmall" color="red">{ago(t.date, today)}</Badge>}
          <Badge size="2xsmall" color="grey">{t.assignee_name ?? "Кто на смене"}</Badge>
          {t.kind === "recurring" && <Badge size="2xsmall" color="blue">по графику</Badge>}
          {done && t.done_by && <Text size="xsmall" className="text-ui-fg-muted">Сделал(а) {t.done_by}, {stamp(t.done_at)}</Text>}
        </div>
      </div>
      {owner && !done && (
        <div className="flex gap-1 opacity-60 group-hover:opacity-100">
          <IconButton size="small" variant="transparent" onClick={() => setEdit(true)} title="Изменить"><PencilSquare /></IconButton>
          <IconButton size="small" variant="transparent" onClick={() => cancelTask(t, reload)} title="Снять задачу"><XMark /></IconButton>
        </div>
      )}
    </div>
  )
}

export function TaskList({ list, ...p }: { list: Task[]; owner: boolean; today: string; people: Person[]; reload: Reload; showDate?: boolean }) {
  return <div className="divide-y">{list.map((t) => <TaskItem key={t.id} t={t} {...p} />)}</div>
}

// ── Витрины: закончился / снова в наличии ──

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    toast.success("Сообщение скопировано — вставьте его в чат партнёра")
  } catch {
    prompt("Скопируйте сообщение:", text)
  }
}

function StockItem({ t, owner, site, reload }: { t: Task; owner: boolean; site: string; reload: Reload }) {
  const d = (t.data ?? {}) as unknown as StockData
  const out = t.kind === "stock_out"
  return (
    <div className="flex gap-3 px-5 py-3">
      {d.thumbnail ? <img src={d.thumbnail} alt="" className="h-16 w-12 shrink-0 rounded object-cover" /> : <div className="h-16 w-12 shrink-0 rounded bg-ui-bg-component" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge size="2xsmall" color={out ? "red" : "green"}>{out ? (d.whole ? "Закончился полностью" : "Закончился") : "Снова в наличии"}</Badge>
          <Text size="small" weight="plus" className="min-w-0">{d.product_title}</Text>
        </div>
        <Text size="small" className="text-ui-fg-subtle">
          {plural(d.sizes?.length ?? 0, "Размер", "Размеры", "Размеры")} {d.sizes?.join(", ")}
          {" · "}{d.left?.length ? `в наличии: ${d.left.join(", ")}` : "в наличии ничего"}
          {" · "}<a href={`${site}/product/${d.handle}`} target="_blank" rel="noreferrer" className="text-ui-fg-interactive hover:underline">на сайте</a>
          {" · "}<Link to={`/products/${d.product_id}`} className="text-ui-fg-interactive hover:underline">в админке</Link>
          {" · "}{dayMonth(t.date)}
        </Text>
        <div className="mt-2 flex flex-col gap-1.5">
          {t.checks.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2">
              <Checkbox checked={!!c.done_at} onCheckedChange={(v) => mark(t, v === true, reload, c.id)} />
              <Text size="small" weight="plus" className={c.done_at ? "text-ui-fg-muted line-through" : ""}>{c.label}</Text>
              <Text size="small" className="text-ui-fg-subtle">— {c.hint}</Text>
              {c.done_at && <Text size="xsmall" className="text-ui-fg-muted">{c.done_by}, {stamp(c.done_at)}</Text>}
              {c.message && !c.done_at && <Button size="small" variant="transparent" onClick={() => copy(d.text)}><SquareTwoStack />Скопировать сообщение</Button>}
            </div>
          ))}
        </div>
      </div>
      {owner && <IconButton size="small" variant="transparent" onClick={() => cancelTask(t, reload)} title="Снять — делать не нужно"><XMark /></IconButton>}
    </div>
  )
}

// ── Заказы ──

function OrderRow({ o, extra }: { o: HomeOrder; extra?: ReactNode }) {
  const items = o.items.filter((i) => i.qty > 0)
  return (
    <Link to={`/orders/${o.id}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-2 hover:bg-ui-bg-base-hover">
      <Text size="small" weight="plus">№ {o.number}</Text>
      <Text size="small" className="text-ui-fg-subtle">{[o.customer, o.city, o.delivery].filter(Boolean).join(" · ")}</Text>
      <Text size="small" className="text-ui-fg-subtle">{items.reduce((a, i) => a + i.qty, 0)} шт.</Text>
      {extra}
      <Text size="xsmall" className="basis-full text-ui-fg-muted">
        {items.map((i) => `${i.title}${i.size ? ` (${i.size})` : ""}${i.qty > 1 ? ` × ${i.qty}` : ""}${i.preorder ? " — предзаказ" : ""}`).join("; ")}
      </Text>
    </Link>
  )
}

function Group({ title, list, hint, extra }: { title: string; list: HomeOrder[]; hint?: string; extra?: (o: HomeOrder) => ReactNode }) {
  if (!list.length) return null
  return (
    <div>
      <div className="flex items-baseline gap-2 bg-ui-bg-subtle px-5 py-1.5">
        <Text size="small" weight="plus">{title}</Text><Badge size="2xsmall">{list.length}</Badge>
        {hint && <Text size="xsmall" className="text-ui-fg-muted">{hint}</Text>}
      </div>
      <div className="divide-y">{list.map((o) => <OrderRow key={`${title}${o.id}${o.status ?? ""}`} o={o} extra={extra?.(o)} />)}</div>
    </div>
  )
}

function Orders({ o }: { o: Exclude<Home["orders"], { error: string }> }) {
  const [showPre, setShowPre] = useState(false)
  const total = o.pack.length + o.ship.length + o.pickup.length + o.problems.length
  if (!total && !o.preorder.length) return null
  const age = (x: HomeOrder) => x.days > 0 ? <Badge size="2xsmall" color={x.days >= 2 ? "red" : "orange"}>{x.days} {plural(x.days, "день", "дня", "дней")}</Badge> : null
  return (
    <Block title="Заказы сайта" count={total} tone="orange" to="/orders" toLabel="Все заказы" help="Заказы сайта за 60 дней. «Собрать» — ещё не собраны (создайте отправление в заказе); «Отправить» — собраны, но не переданы в доставку; предзаказы собирать не нужно, пока товар не приехал.">
      <div className="divide-y">
        <Group title="Проблемы с доставкой" list={o.problems} extra={(x) => <Badge size="2xsmall" color="red">{x.status}</Badge>} />
        <Group title="Собрать и упаковать" list={o.pack} extra={age} />
        <Group title="Отправить" list={o.ship} hint="собраны — передать в СДЭК или Почту" extra={age} />
        <Group title="Ждут самовывоза" list={o.pickup} hint={`дольше ${o.pickup_shop_days} дней — позвонить покупателю`} extra={(x) => x.days >= o.pickup_shop_days ? <Badge size="2xsmall" color="red">лежит {x.days} {plural(x.days, "день", "дня", "дней")}</Badge> : null} />
        {o.preorder.length > 0 && (
          <div>
            <button type="button" onClick={() => setShowPre(!showPre)} className="w-full px-5 py-2 text-left">
              <Text size="small" className="text-ui-fg-subtle">Предзаказы ждут поступления: {o.preorder.length} — {showPre ? "скрыть" : "показать"}</Text>
            </button>
            {showPre && <div className="divide-y">{o.preorder.map((x) => <OrderRow key={x.id} o={x} />)}</div>}
          </div>
        )}
      </div>
    </Block>
  )
}

// ── Боковые блоки ──

function Shift({ h }: { h: Home }) {
  const line = (list: Home["shift"]["today"]) => list.length ? list.map((p) => `${p.name}${p.partial ? ` (${p.from}–${p.to})` : ""}`).join(", ") : "никого нет в графике"
  return (
    <Block title="Смена" to="/team?tab=shifts" toLabel="График">
      <div className="flex flex-col gap-1 px-5 py-3">
        <Text size="small"><span className="text-ui-fg-subtle">Сегодня:</span> {line(h.shift.today)}{h.shift.today[0] ? <span className="text-ui-fg-muted"> · {h.shift.today[0].from}–{h.shift.today[0].to}</span> : null}</Text>
        <Text size="small"><span className="text-ui-fg-subtle">Завтра:</span> {line(h.shift.tomorrow)}</Text>
      </div>
    </Block>
  )
}

function Notes({ h, reload }: { h: Home; reload: Reload }) {
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const send = async (body: { text?: string; close?: string }) => {
    setBusy(true)
    try {
      await api("/notes", body)
      setText("")
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Block title="Заметки смене" count={h.notes.length} tone="blue" help="Что передать следующей смене: «клиентка придёт за курткой в 18:00, отложена на кассе». Заметка видна 3 дня или пока её не отметят.">
      <div className="divide-y">
        {h.notes.map((n) => (
          <div key={n.id} className="flex items-start gap-3 px-5 py-2">
            <div className="min-w-0 flex-1">
              <Text size="small" className="whitespace-pre-line">{n.text}</Text>
              <Text size="xsmall" className="text-ui-fg-muted">{n.by}, {stamp(n.at)}</Text>
            </div>
            <Button size="small" variant="transparent" disabled={busy} onClick={() => send({ close: n.id })}>Сделано</Button>
          </div>
        ))}
        <div className="flex gap-2 px-5 py-3">
          <Input size="small" value={text} onChange={(e) => setText(e.target.value)} placeholder="Написать следующей смене…" onKeyDown={(e) => { if (e.key === "Enter" && text.trim()) send({ text }) }} />
          <Button size="small" variant="secondary" disabled={!text.trim()} isLoading={busy} onClick={() => send({ text })}>Добавить</Button>
        </div>
      </div>
    </Block>
  )
}

function PlanBlock({ owner }: { owner: boolean }) {
  const [p, setP] = useState<Plan | null | "loading">("loading")
  const [err, setErr] = useState("")
  useEffect(() => {
    api<{ plan: Plan | null; error?: string }>("/plan").then((r) => { setP(r.plan); setErr(r.error ?? "") }).catch((e) => { setP(null); setErr(e.message) })
  }, [])
  if (p === "loading") return <Block title="План месяца"><Text size="small" className="px-5 py-3 text-ui-fg-muted">Считаю продажи…</Text></Block>
  if (!p) return err ? <BlockError title="План месяца" error={err} /> : null
  const pct = p.plan.amount ? Math.min(100, Math.round((p.plan.actual / p.plan.amount) * 100)) : 0
  return (
    <Block title="План месяца" to="/team?tab=salary" toLabel={owner ? "Зарплаты" : "Моя зарплата"} help="Свои продажи (магазин и сайт) с начала месяца — как в «Зарплатах». «В день» — сколько продавать каждый день до конца месяца, чтобы выполнить план.">
      <div className="flex flex-col gap-2 px-5 py-3">
        {p.plan.amount > 0 ? (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <Text size="small" weight="plus">{rub(p.plan.actual)} из {rub(p.plan.amount)}</Text>
              <Text size="small" className="text-ui-fg-subtle">{pct} %</Text>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-ui-bg-component"><div className={`h-full rounded-full ${p.plan.done ? "bg-ui-tag-green-icon" : "bg-ui-fg-interactive"}`} style={{ width: `${pct}%` }} /></div>
            <Text size="small" className="text-ui-fg-subtle">
              {p.plan.done ? "План выполнен 🎉" : `Осталось ${rub(p.left)} · ${p.days_left} ${plural(p.days_left, "день", "дня", "дней")} · ${rub(p.per_day)} в день`}
            </Text>
          </>
        ) : <Text size="small" className="text-ui-fg-subtle">План на месяц не задан.</Text>}
        <Text size="small"><span className="text-ui-fg-subtle">В котле:</span> {rub(p.total)}</Text>
      </div>
    </Block>
  )
}

function Wholesale({ w }: { w: Exclude<Home["wholesale"], { error: string }> }) {
  const n = w.orders.length + w.partners.length
  if (!n) return null
  return (
    <Block title="Опт ждёт ответа" count={n} tone="orange" to="/wholesale" toLabel="Опт">
      <div className="divide-y">
        {w.orders.map((o) => <div key={o.id} className="px-5 py-2"><Text size="small"><b>№ {o.number}</b> · {o.partner} · {o.units} шт. <span className="text-ui-fg-muted">· {o.kind === "dropship" ? "дроп" : "опт"} · {stamp(o.created_at)}</span></Text></div>)}
        {w.partners.map((p) => <div key={p.id} className="px-5 py-2"><Text size="small">Новый партнёр: <b>{p.company}</b>{p.city ? `, ${p.city}` : ""}</Text></div>)}
      </div>
    </Block>
  )
}

function Restock({ r, site }: { r: Exclude<Home["restock"], { error: string }>; site: string }) {
  if (!r.total) return null
  return (
    <Block title="Ждут поступления" count={r.total} help="Покупатели нажали «Сообщить о поступлении». Когда размер придёт и появится на сайте, письмо уйдёт само — при приёмке видно, кого он порадует.">
      <div className="divide-y">
        {r.rows.map((x) => (
          <div key={x.variant_id} className="flex items-baseline justify-between gap-2 px-5 py-1.5">
            <a href={`${site}/product/${x.handle}`} target="_blank" rel="noreferrer" className="min-w-0 truncate text-sm hover:underline">{x.title} <span className="text-ui-fg-subtle">({x.size})</span></a>
            <Text size="small" className="shrink-0 text-ui-fg-subtle">{x.count} {plural(x.count, "человек", "человека", "человек")}</Text>
          </div>
        ))}
      </div>
    </Block>
  )
}

function Reviews({ r }: { r: Exclude<Home["reviews"], { error: string }> }) {
  if (!r.items.length) return null
  return (
    <Block title="Отзывы ВК за неделю" count={r.items.length} tone="blue" extra={<a href={r.url} target="_blank" rel="noreferrer" className="flex items-center gap-0.5 text-sm text-ui-fg-subtle hover:text-ui-fg-base">Обсуждение<ArrowUpRightMini /></a>} help="Новые отзывы в обсуждении сообщества ВКонтакте. Ответьте покупателю в ВК — это видят все.">
      <div className="divide-y">
        {r.items.map((x) => (
          <div key={x.id} className="px-5 py-2">
            <Text size="small" className="line-clamp-3">{x.text}</Text>
            <Text size="xsmall" className="text-ui-fg-muted">{x.name}, {stamp(x.date)}</Text>
          </div>
        ))}
      </div>
    </Block>
  )
}

// ── Вкладка целиком ──

export function TodayView({ h, reload }: { h: Home; reload: Reload }) {
  const [adding, setAdding] = useState(false)
  const [showDone, setShowDone] = useState(() => store.get("home-done") === "1")
  const t = isErr(h.tasks) ? null : h.tasks
  const o = isErr(h.orders) ? null : h.orders
  const common = { owner: h.me.owner, today: h.today, people: h.people, reload }
  const chips: [string, number, string][] = [
    ["Собрать", o?.pack.length ?? 0, "orange"], ["Отправить", o?.ship.length ?? 0, "orange"], ["Самовывоз", o?.pickup.length ?? 0, "grey"],
    ["Витрины", t?.stock.length ?? 0, "red"], ["Задачи", (t?.tasks.filter((x) => x.status === "open").length ?? 0), "blue"], ["Просрочено", t?.overdue.length ?? 0, "red"],
  ]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {chips.filter(([, n]) => n > 0).map(([l, n, c]) => (
          <span key={l} className="flex items-center gap-1.5 rounded-full border border-ui-border-base bg-ui-bg-base px-3 py-1 text-sm">
            <span className={`h-2 w-2 rounded-full ${c === "red" ? "bg-ui-tag-red-icon" : c === "orange" ? "bg-ui-tag-orange-icon" : c === "blue" ? "bg-ui-tag-blue-icon" : "bg-ui-tag-neutral-icon"}`} />
            {l}: <b>{num(n)}</b>
          </span>
        ))}
        {chips.every(([, n]) => !n) && <Text size="small" className="text-ui-fg-subtle">На сегодня всё сделано — новых заказов и задач нет.</Text>}
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-3">
          {!t ? <BlockError title="Задачи" error={(h.tasks as { error: string }).error} /> : (
            <>
              {t.overdue.length > 0 && (
                <Block title="Просрочено" count={t.overdue.length} tone="red" sub="Не сделали в свой день — сделайте сегодня">
                  <TaskList list={t.overdue} {...common} showDate />
                </Block>
              )}
              {t.stock.length > 0 && (
                <Block title="Витрины: поправить остатки" count={t.stock.length} tone="red" help="ВКонтакте, Oskelly и партнёр не связаны с МойСклад. Когда размер закончился или снова появился, отметьте каждую витрину, когда поправите. Задача закроется, когда отмечены все.">
                  <div className="divide-y">{t.stock.map((x) => <StockItem key={x.id} t={x} owner={h.me.owner} site={h.site_url} reload={reload} />)}</div>
                </Block>
              )}
              <Block title="Задачи на сегодня" count={t.tasks.filter((x) => x.status === "open").length} tone="blue"
                extra={h.me.owner && !adding ? <Button size="small" variant="secondary" onClick={() => setAdding(true)}>Поставить задачу</Button> : null}>
                {adding && <div className="px-5 py-3"><TaskForm people={h.people} today={h.today} onDone={() => { setAdding(false); reload() }} onCancel={() => setAdding(false)} /></div>}
                {t.tasks.length ? <TaskList list={t.tasks} {...common} /> : <Text size="small" className="px-5 py-3 text-ui-fg-subtle">На сегодня задач нет.{h.me.owner ? " Повторяющиеся задачи (уборка, инвентаризация) — во вкладке «Настройки»." : ""}</Text>}
              </Block>
            </>
          )}
          {!o ? <BlockError title="Заказы сайта" error={(h.orders as { error: string }).error} /> : <Orders o={o} />}
          {t && t.done.length > 0 && (
            <Block title="Сделано сегодня" count={t.done.length} tone="green"
              extra={<Button size="small" variant="transparent" onClick={() => { setShowDone(!showDone); store.set("home-done", showDone ? "0" : "1") }}>{showDone ? "Скрыть" : "Показать"}</Button>}>
              {showDone && (
                <div className="divide-y">
                  {t.done.map((x) => x.checks.length
                    ? <div key={x.id} className="px-5 py-2"><Text size="small" className="text-ui-fg-muted line-through">{x.title}</Text><Text size="xsmall" className="text-ui-fg-muted">{x.checks.map((c) => `${c.label}: ${c.done_by}`).join(" · ")}</Text></div>
                    : <TaskItem key={x.id} t={x} {...common} />)}
                </div>
              )}
            </Block>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <Shift h={h} />
          <Notes h={h} reload={reload} />
          <PlanBlock owner={h.me.owner} />
          {isErr(h.wholesale) ? <BlockError title="Опт" error={h.wholesale.error} /> : <Wholesale w={h.wholesale} />}
          {isErr(h.restock) ? <BlockError title="Ждут поступления" error={h.restock.error} /> : <Restock r={h.restock} site={h.site_url} />}
          {isErr(h.reviews) ? null : <Reviews r={h.reviews} />}
          <ReconHomeBlock Block={Block} />
        </div>
      </div>
    </div>
  )
}
