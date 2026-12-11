import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Plus, Trash } from "@medusajs/icons"
import { Badge, Button, Container, Heading, IconButton, Input, Select, Text, toast } from "@medusajs/ui"
import { Fragment, useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { Segmented, stamp, store } from "../../lib/home/ui"

/**
 * Сотрудники и права (ТЗ, п. 9.3): роли с доступом к разделам (нет / смотреть / менять), кому какая,
 * журнал действий — кто, когда и что изменил. Только владелец.
 */

type Level = "none" | "view" | "edit"
type Role = { id: string; name: string; sections: Record<string, Level> }
type Data = {
  sections: { id: string; label: string; hint: string }[]
  roles: Role[]; presets: Role[]
  users: { id: string; email: string; name: string; owner: boolean; role: string | null; employee: string | null }[]
  owners_set: boolean
}
type Entry = { id: string; user_id: string; user_name: string; method: string; path: string; section: string | null; action: string; entity_id: string | null; status: number; body: unknown; created_at: string }

const api = async <T,>(path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`/admin/access${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка (ответ сервера ${r.status})`)
  return d as T
}

const LEVEL: [Level, string][] = [["none", "нет"], ["view", "смотреть"], ["edit", "менять"]]
const levelCls = (l: Level) => (l === "edit" ? "bg-ui-tag-green-bg text-ui-tag-green-text" : l === "view" ? "bg-ui-tag-blue-bg text-ui-tag-blue-text" : "bg-ui-bg-component text-ui-fg-muted")

function Roles({ d, onSaved }: { d: Data; onSaved: (d: Data) => void }) {
  const [roles, setRoles] = useState<Role[]>(d.roles)
  const [users, setUsers] = useState<Record<string, string>>(Object.fromEntries(d.users.filter((u) => u.role).map((u) => [u.id, u.role!])))
  const [busy, setBusy] = useState(false)
  useEffect(() => { setRoles(d.roles); setUsers(Object.fromEntries(d.users.filter((u) => u.role).map((u) => [u.id, u.role!]))) }, [d])
  const save = async () => {
    setBusy(true)
    try {
      onSaved(await api<Data>("", { roles, users }))
      toast.success("Права сохранены — действуют сразу")
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const setLevel = (ri: number, sid: string, l: Level) => setRoles(roles.map((r, i) => (i === ri ? { ...r, sections: { ...r.sections, [sid]: l } } : r)))
  const noRole = d.users.filter((u) => !u.owner && !users[u.id])
  return (
    <div className="flex flex-col gap-3">
      {!d.owners_set && <Container className="px-5 py-3"><Text size="small" className="text-ui-fg-error">Владелец не назначен — права пока не проверяются. Назначьте себя в «Зарплатах».</Text></Container>}
      <Container className="p-0">
        <div className="border-b border-ui-border-base px-5 py-3">
          <Heading level="h2">Сотрудники</Heading>
          <Text size="small" className="text-ui-fg-subtle">У каждой учётной записи админки — роль. Владелец может всё. Без роли — полный доступ, как раньше.</Text>
        </div>
        <div className="divide-y">
          {d.users.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5">
              <div className="min-w-0">
                <Text size="small" weight="plus">{u.name || u.email}{u.employee && u.employee !== u.name ? <span className="font-normal text-ui-fg-subtle"> · {u.employee}</span> : null}</Text>
                <Text size="xsmall" className="text-ui-fg-muted">{u.email}</Text>
              </div>
              {u.owner ? <Badge size="small" color="purple">Владелец — всё</Badge> : (
                <div className="w-56">
                  <Select value={users[u.id] ?? "full"} onValueChange={(v) => setUsers({ ...users, [u.id]: v === "full" ? "" : v })}>
                    <Select.Trigger><Select.Value /></Select.Trigger>
                    <Select.Content>
                      <Select.Item value="full">Без роли — полный доступ</Select.Item>
                      {roles.map((r) => <Select.Item key={r.id} value={r.id}>{r.name || "Новая роль"}</Select.Item>)}
                    </Select.Content>
                  </Select>
                </div>
              )}
            </div>
          ))}
        </div>
        {noRole.length > 0 && <Text size="small" className="border-t border-ui-border-base px-5 py-2 text-ui-fg-error">Без роли (полный доступ): {noRole.map((u) => u.name || u.email).join(", ")}</Text>}
      </Container>

      <Container className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border-base px-5 py-3">
          <div>
            <Heading level="h2">Роли</Heading>
            <Text size="small" className="text-ui-fg-subtle">Нажмите на клетку, чтобы сменить: нет → смотреть → менять. «Главная», «Зарплаты» (там свои права) и свой профиль доступны всем.</Text>
          </div>
          <Button size="small" variant="secondary" onClick={() => setRoles([...roles, { id: `role${Date.now().toString(36)}`, name: "Новая роль", sections: {} }])}><Plus />Роль</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm sm:min-w-[640px]">
            <thead>
              <tr className="border-b border-ui-border-base text-left text-ui-fg-subtle">
                <th className="sticky left-0 z-[1] bg-ui-bg-base px-5 py-2 font-normal">Раздел</th>
                {roles.map((r, i) => (
                  <th key={i} className="px-2 py-2 font-normal">
                    <div className="flex items-center gap-1">
                      <Input size="small" className="w-28 sm:w-32" value={r.name} onChange={(e) => setRoles(roles.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      <IconButton size="small" variant="transparent" title="Удалить роль" onClick={() => { if (confirm(`Удалить роль «${r.name}»? У людей с ней будет полный доступ.`)) setRoles(roles.filter((_, j) => j !== i)) }}><Trash /></IconButton>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {d.sections.map((s) => (
                <tr key={s.id}>
                  <td className="sticky left-0 z-[1] max-w-[150px] bg-ui-bg-base px-5 py-2 sm:max-w-none"><Text size="small" weight="plus">{s.label}</Text><Text size="xsmall" className="hidden text-ui-fg-muted sm:block">{s.hint}</Text></td>
                  {roles.map((r, i) => {
                    const l = r.sections[s.id] ?? "none"
                    const nextL = LEVEL[(LEVEL.findIndex(([k]) => k === l) + 1) % LEVEL.length][0]
                    return (
                      <td key={i} className="px-2 py-2">
                        <button type="button" onClick={() => setLevel(i, s.id, nextL)} className={`rounded-full px-2.5 py-0.5 text-xs ${levelCls(l)}`}>{LEVEL.find(([k]) => k === l)![1]}</button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-ui-border-base px-5 py-3">
          <Button size="small" isLoading={busy} onClick={save}>Сохранить права</Button>
          <Button size="small" variant="transparent" onClick={() => { if (confirm("Вернуть роли «Продавец», «Бэк-офис», «Фотограф» как были?")) setRoles(d.presets) }}>Вернуть готовые роли</Button>
        </div>
      </Container>
    </div>
  )
}

const SECTION_LABEL: Record<string, string> = { home: "Главная", salary: "Зарплаты" }

function Log({ d }: { d: Data }) {
  const [rows, setRows] = useState<Entry[]>([])
  const [count, setCount] = useState(0)
  const [f, setF] = useState({ user: "", section: "", q: "", from: "", to: "" })
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback((off: number) => {
    const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), offset: String(off) })
    api<{ rows: Entry[]; count: number }>(`/log?${qs}`).then((r) => { setRows(off ? (x) => [...x, ...r.rows] : r.rows); setCount(r.count); setOffset(off) }).catch((e) => toast.error(e.message))
  }, [f])
  useEffect(() => { load(0) }, [load])
  const labels: Record<string, string> = { ...SECTION_LABEL, ...Object.fromEntries(d.sections.map((s) => [s.id, s.label])) }
  const link = (e: Entry) => {
    if (!e.entity_id) return null
    const to = e.entity_id.startsWith("order_") ? `/orders/${e.entity_id}` : e.entity_id.startsWith("prod_") ? `/products/${e.entity_id}` : e.entity_id.startsWith("cus_") ? `/customers/${e.entity_id}` : e.entity_id.startsWith("promo_") ? `/promotions/${e.entity_id}` : null
    return to ? <Link to={to} className="text-ui-fg-interactive hover:underline" onClick={(ev) => ev.stopPropagation()}>открыть</Link> : null
  }
  return (
    <Container className="p-0">
      <div className="flex flex-wrap items-end gap-2 border-b border-ui-border-base px-5 py-3">
        <div className="w-48">
          <Select value={f.user || "all"} onValueChange={(v) => setF({ ...f, user: v === "all" ? "" : v })}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="all">Все сотрудники</Select.Item>
              {d.users.map((u) => <Select.Item key={u.id} value={u.id}>{u.name || u.email}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <div className="w-48">
          <Select value={f.section || "all"} onValueChange={(v) => setF({ ...f, section: v === "all" ? "" : v })}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="all">Все разделы</Select.Item>
              {Object.entries(labels).map(([k, l]) => <Select.Item key={k} value={k}>{l}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <Input className="w-56" placeholder="Поиск: «цена», «отмен»…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <Input className="w-40" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <Input className="w-40" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        <Text size="small" className="pb-1.5 text-ui-fg-muted">записей: {count}</Text>
      </div>
      {rows.length ? (
        <div className="divide-y">
          {rows.map((e) => (
            <Fragment key={e.id}>
              <button type="button" onClick={() => setOpen(open === e.id ? null : e.id)} className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 px-5 py-2 text-left hover:bg-ui-bg-base-hover">
                <Text size="xsmall" className="w-28 shrink-0 text-ui-fg-muted">{stamp(e.created_at)}</Text>
                <Text size="small" weight="plus" className="w-40 shrink-0 truncate">{e.user_name}</Text>
                <Text size="small" className="min-w-0 flex-1">{e.action}</Text>
                {e.status >= 400 && <Badge size="2xsmall" color="red">не прошло ({e.status})</Badge>}
                <Text size="xsmall">{link(e)}</Text>
              </button>
              {open === e.id && (
                <div className="bg-ui-bg-subtle px-5 py-2">
                  <Text size="xsmall" className="font-mono text-ui-fg-subtle">{e.method} {e.path}</Text>
                  {e.body ? <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-all text-xs text-ui-fg-subtle">{JSON.stringify(e.body, null, 2)}</pre> : null}
                </div>
              )}
            </Fragment>
          ))}
        </div>
      ) : <Text size="small" className="px-5 py-4 text-ui-fg-subtle">Записей нет.</Text>}
      {rows.length < count && <div className="border-t border-ui-border-base px-5 py-3"><Button size="small" variant="secondary" onClick={() => load(offset + 100)}>Показать ещё</Button></div>}
    </Container>
  )
}

type Tab = "roles" | "log"

const AccessPage = () => {
  const [d, setD] = useState<Data | null>(null)
  const [err, setErr] = useState("")
  const [tab, setTabState] = useState<Tab>(() => (store.get("access-tab") as Tab) || "roles")
  const setTab = (t: Tab) => { setTabState(t); store.set("access-tab", t) }
  useEffect(() => { api<Data>("").then(setD).catch((e) => setErr(e.message)) }, [])
  if (err) return <Container className="px-6 py-4"><Heading>Сотрудники и права</Heading><Text className="mt-2 text-ui-fg-subtle">{err}</Text></Container>
  if (!d) return <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Загружаю…</Text></Container>
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <Heading level="h1">Сотрудники и права</Heading>
          <Text size="small" className="text-ui-fg-subtle">Кто что видит и меняет в админке, и кто что изменил</Text>
        </div>
        <Segmented value={tab} onChange={setTab} items={[["roles", "Права"], ["log", "Журнал действий"]]} />
      </div>
      {tab === "roles" ? <Roles d={d} onSaved={setD} /> : <Log d={d} />}
    </div>
  )
}

// В меню — вкладка «Права и журнал» раздела «Команда»
export const config = defineRouteConfig({})

export default AccessPage
