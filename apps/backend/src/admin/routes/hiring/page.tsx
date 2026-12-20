import { defineRouteConfig } from "@medusajs/admin-sdk"
import { UserGroup } from "@medusajs/icons"
import { Badge, Button, Container, Drawer, Heading, Select, Table, Text, Textarea, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useNavFilter } from "../../lib/tabbed"

/** Отклики на вакансии с сайта: анкеты, статус, заметка; получатель уведомлений в Telegram (ТЗ, п. 6.8) */

type Q = { key: string; label: string; type: string }
type App = {
  id: string; vacancy: string; name: string; age: number; phone: string; telegram: string; created_at: string
  status: string; status_at: string | null; note: string | null; handled_by: string | null; answers: Record<string, unknown>; resume_name: string | null
}
type Data = { applications: App[]; count: number; counts: Record<string, number>; statuses: Record<string, string>; questions: Q[]; vacancies: Record<string, string> }
type Settings = { notify: { chat_id: string; title: string } | null; chats: { id: string; title: string; seen_at: string }[]; bot: boolean }

const COLOR: Record<string, "blue" | "orange" | "purple" | "green" | "grey"> = { new: "blue", contacted: "orange", interview: "purple", hired: "green", rejected: "grey" }

const api = async <T,>(path: string, init?: { method?: string; body?: unknown }): Promise<T> => {
  const r = await fetch(`/admin/hiring${path}`, {
    method: init?.method ?? (init?.body === undefined ? "GET" : "POST"), credentials: "include",
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" }, body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка ${r.status}`)
  return d as T
}

const when = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Omsk" })
const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v === true ? "Да" : String(v ?? ""))
const tgLink = (t: string) => (/^@[A-Za-z0-9_]{4,32}$/.test(t) ? `https://t.me/${t.slice(1)}` : null)
const url = (s: string) => {
  const t = s.trim()
  if (/^https?:\/\//i.test(t)) return t
  if (/^(vk\.com|m\.vk\.com|vk\.ru|instagram\.com|www\.instagram\.com)\//i.test(t)) return `https://${t}`
  return null
}

function Recipient() {
  const [s, setS] = useState<Settings | null>(null)
  const [pick, setPick] = useState("")
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api<Settings>("/settings").then((d) => { setS(d); setPick(d.notify?.chat_id ?? "") }).catch((e: Error) => toast.error(e.message)), [])
  useEffect(() => { load() }, [load])
  if (!s) return null
  const save = async (id: string | null) => {
    setBusy(true)
    try { await api("/settings", { body: { chat_id: id } }); toast.success(id ? "Сохранено — в Telegram пришло проверочное сообщение" : "Уведомления выключены"); load() }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Container className="flex flex-col gap-3 p-6">
      <Heading level="h2">Уведомления в Telegram</Heading>
      {!s.bot && <Text size="small" className="text-ui-fg-error">Бот Telegram не настроен на сервере (нет TELEGRAM_BOT_TOKEN).</Text>}
      <Text size="small" className="text-ui-fg-subtle">
        {s.notify ? <>Новые отклики приходят в личку: <b>{s.notify.title}</b>.</> : "Получатель не выбран — отклики видны только здесь."}
      </Text>
      <Text size="small" className="text-ui-fg-subtle">
        Чтобы получать отклики себе: откройте бота магазина в Telegram, напишите ему любое сообщение (например, /start),
        подождите минуту, обновите эту страницу и выберите себя в списке.
      </Text>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-72">
          <Select value={pick} onValueChange={setPick}>
            <Select.Trigger><Select.Value placeholder={s.chats.length ? "Выберите себя" : "Пока никто не писал боту в личку"} /></Select.Trigger>
            <Select.Content>{s.chats.map((c) => <Select.Item key={c.id} value={c.id}>{c.title}</Select.Item>)}</Select.Content>
          </Select>
        </div>
        <Button size="small" disabled={busy || !pick || pick === s.notify?.chat_id} onClick={() => save(pick)}>Сохранить</Button>
        <Button size="small" variant="secondary" onClick={load}>Обновить список</Button>
        {s.notify && <Button size="small" variant="transparent" disabled={busy} onClick={() => save(null)}>Выключить</Button>}
      </div>
    </Container>
  )
}

function Card({ app, data, onClose, onSaved }: { app: App; data: Data; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState(app.status)
  const [note, setNote] = useState(app.note ?? "")
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { await api(`/applications/${app.id}`, { body: { status, note } }); toast.success("Сохранено"); onSaved() }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (!window.confirm(`Удалить анкету «${app.name}» насовсем? Вернуть её будет нельзя.`)) return
    try { await api(`/applications/${app.id}`, { method: "DELETE" }); toast.success("Анкета удалена"); onSaved(); onClose() }
    catch (e) { toast.error((e as Error).message) }
  }
  const tg = tgLink(app.telegram)
  return (
    <Drawer open onOpenChange={(o) => { if (!o) onClose() }}>
      <Drawer.Content>
        <Drawer.Header><Drawer.Title>{app.name}, {app.age}</Drawer.Title></Drawer.Header>
        <Drawer.Body className="flex flex-col gap-5 overflow-y-auto">
          <div className="flex flex-wrap gap-2">
            <Button size="small" variant="secondary" asChild><a href={`tel:${app.phone}`}>{app.phone}</a></Button>
            {tg && <Button size="small" variant="secondary" asChild><a href={tg} target="_blank" rel="noreferrer">Написать {app.telegram}</a></Button>}
          </div>
          {app.resume_name && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-ui-border-base px-3 py-2">
              <Text size="small" className="flex-1 truncate">📎 {app.resume_name}</Text>
              {/\.(pdf|jpe?g|png)$/i.test(app.resume_name) && (
                <Button size="small" variant="secondary" asChild><a href={`/admin/hiring/applications/${app.id}/resume?view=1`} target="_blank" rel="noreferrer">Открыть</a></Button>
              )}
              <Button size="small" variant="secondary" asChild><a href={`/admin/hiring/applications/${app.id}/resume`}>Скачать</a></Button>
            </div>
          )}
          <Text size="small" className="text-ui-fg-subtle">{data.vacancies[app.vacancy] ?? app.vacancy} · {when(app.created_at)}</Text>
          <dl className="flex flex-col gap-3">
            {data.questions.filter((q) => q.key !== "consent" && app.answers[q.key] !== undefined).map((q) => {
              const v = show(app.answers[q.key])
              const link = q.key === "social" ? url(v) : null
              return (
                <div key={q.key}>
                  <dt className="txt-compact-small text-ui-fg-subtle">{q.label}</dt>
                  <dd className="txt-small whitespace-pre-wrap break-words">{link ? <a className="text-ui-fg-interactive" href={link} target="_blank" rel="noreferrer">{v}</a> : v}</dd>
                </div>
              )
            })}
          </dl>
          <div className="flex flex-col gap-2 border-t border-ui-border-base pt-4">
            <Text size="small" weight="plus">Статус</Text>
            <Select value={status} onValueChange={setStatus}>
              <Select.Trigger><Select.Value /></Select.Trigger>
              <Select.Content>{Object.entries(data.statuses).map(([k, v]) => <Select.Item key={k} value={k}>{v}</Select.Item>)}</Select.Content>
            </Select>
            <Text size="small" weight="plus" className="mt-2">Заметка</Text>
            <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Например: позвонили 21.12, собеседование в пятницу в 15:00" />
            {app.handled_by && <Text size="xsmall" className="text-ui-fg-muted">Последним менял: {app.handled_by}</Text>}
            {status === "rejected" && <Text size="xsmall" className="text-ui-fg-muted">Анкеты с отказом удаляются автоматически через 180 дней.</Text>}
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Button variant="danger" size="small" onClick={remove}>Удалить</Button>
          <div className="flex-1" />
          <Button variant="secondary" size="small" onClick={onClose}>Закрыть</Button>
          <Button size="small" isLoading={busy} onClick={save}>Сохранить</Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

const HiringPage = () => {
  useNavFilter()
  const [params, setParams] = useSearchParams()
  const status = params.get("status") ?? ""
  const openId = params.get("id") ?? ""
  const [data, setData] = useState<Data | null>(null)
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState<App | null>(null)

  const load = useCallback(() => {
    api<Data>(`/applications?status=${status}&offset=${offset}`).then(setData).catch((e: Error) => toast.error(e.message))
  }, [status, offset])
  useEffect(() => { load() }, [load])

  // Ссылка из Telegram ведёт на /app/hiring?id=… — открываем анкету
  useEffect(() => {
    if (!openId || !data) return
    const a = data.applications.find((x) => x.id === openId)
    if (a) { setOpen(a); return }
    if (status) { setParams({ id: openId }); return }
  }, [openId, data, status, setParams])

  const setFilter = (s: string) => { setOffset(0); setParams(s ? { status: s } : {}) }
  const close = () => { setOpen(null); if (openId) { const p = new URLSearchParams(params); p.delete("id"); setParams(p) } }
  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0

  return (
    <div className="flex flex-col gap-4">
      <Container className="flex flex-col gap-4 p-6">
        <div>
          <Heading>Вакансии</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Анкеты с <a className="text-ui-fg-interactive" href="https://laflamme.ru/vacancies" target="_blank" rel="noreferrer">laflamme.ru/vacancies</a>.
            Ставьте статус, чтобы не потерять, кому уже звонили.
          </Text>
        </div>
        {data && (
          <div className="flex flex-wrap gap-2">
            <Button size="small" variant={status ? "secondary" : "primary"} onClick={() => setFilter("")}>Все · {total}</Button>
            {Object.entries(data.statuses).map(([k, v]) => (
              <Button key={k} size="small" variant={status === k ? "primary" : "secondary"} onClick={() => setFilter(k)}>{v} · {data.counts[k] ?? 0}</Button>
            ))}
          </div>
        )}
        {data && !data.applications.length && <Text size="small" className="text-ui-fg-subtle">Откликов пока нет.</Text>}
        {data && data.applications.length > 0 && (
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Дата</Table.HeaderCell><Table.HeaderCell>Кандидат</Table.HeaderCell><Table.HeaderCell>Телефон</Table.HeaderCell>
                <Table.HeaderCell>Опыт</Table.HeaderCell><Table.HeaderCell>График</Table.HeaderCell><Table.HeaderCell>Статус</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {data.applications.map((a) => (
                <Table.Row key={a.id} className="cursor-pointer" onClick={() => setOpen(a)}>
                  <Table.Cell className="whitespace-nowrap">{when(a.created_at)}</Table.Cell>
                  <Table.Cell><div className="font-medium">{a.name}, {a.age}{a.resume_name ? " 📎" : ""}</div><div className="text-ui-fg-subtle">{a.telegram}</div></Table.Cell>
                  <Table.Cell className="whitespace-nowrap">{a.phone}</Table.Cell>
                  <Table.Cell>{show(a.answers.experience)}</Table.Cell>
                  <Table.Cell>{show(a.answers.schedule)}</Table.Cell>
                  <Table.Cell>
                    <Badge size="2xsmall" color={COLOR[a.status] ?? "grey"}>{data.statuses[a.status] ?? a.status}</Badge>
                    {a.note && <div className="mt-1 max-w-[220px] truncate text-ui-fg-subtle">{a.note}</div>}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
        {data && data.count > 50 && (
          <div className="flex gap-2">
            <Button size="small" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Назад</Button>
            <Button size="small" variant="secondary" disabled={offset + 50 >= data.count} onClick={() => setOffset(offset + 50)}>Дальше</Button>
          </div>
        )}
      </Container>
      <Recipient />
      {open && data && <Card key={open.id} app={open} data={data} onClose={close} onSaved={load} />}
    </div>
  )
}

export const config = defineRouteConfig({ label: "Вакансии", icon: UserGroup, rank: 76 })

export default HiringPage
