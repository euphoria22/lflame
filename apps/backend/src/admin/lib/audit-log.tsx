import { Badge, Button, Container, Input, Select, Text, toast } from "@medusajs/ui"
import { Fragment, useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { stamp } from "./home/ui"

type Entry = { id: string; user_id: string; user_name: string; method: string; path: string; section: string | null; action: string; entity_id: string | null; status: number; body: unknown; created_at: string }

const SECTION_LABEL: Record<string, string> = { home: "Главная", salary: "Зарплаты" }

const api = async <T,>(path: string): Promise<T> => {
  const r = await fetch(`/admin/access${path}`, { credentials: "include" })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка (ответ сервера ${r.status})`)
  return d as T
}

/** Журнал действий (ТЗ, п. 9.3): владельцу — во вкладке «Права и журнал», ролям с доступом — вкладкой «Журнал действий» в «Команде» */
export function AuditLog() {
  const [meta, setMeta] = useState<{ users: { id: string; name: string }[]; sections: { id: string; label: string }[] }>({ users: [], sections: [] })
  const [rows, setRows] = useState<Entry[]>([])
  const [count, setCount] = useState(0)
  const [f, setF] = useState({ user: "", section: "", q: "", from: "", to: "" })
  const [offset, setOffset] = useState(0)
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback((off: number) => {
    const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), offset: String(off) })
    api<{ rows: Entry[]; count: number; users?: { id: string; name: string }[]; sections?: { id: string; label: string }[] }>(`/log?${qs}`).then((r) => {
      setRows(off ? (x) => [...x, ...r.rows] : r.rows); setCount(r.count); setOffset(off)
      if (r.users && r.sections) setMeta({ users: r.users, sections: r.sections })
    }).catch((e) => toast.error(e.message))
  }, [f])
  useEffect(() => { load(0) }, [load])
  const labels: Record<string, string> = { ...SECTION_LABEL, ...Object.fromEntries(meta.sections.map((s) => [s.id, s.label])) }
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
              {meta.users.map((u) => <Select.Item key={u.id} value={u.id}>{u.name}</Select.Item>)}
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
