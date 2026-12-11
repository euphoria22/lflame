import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Container, Heading, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { stamp } from "../lib/home/ui"

/** История изменений записи из журнала действий (ТЗ, п. 9.3). Видит только владелец — остальным API отвечает 403, и блок не показывается */

type Entry = { id: string; user_name: string; action: string; status: number; created_at: string }

const AuditHistory = ({ data }: { data: { id: string } }) => {
  const [rows, setRows] = useState<Entry[] | null>(null)
  const [count, setCount] = useState(0)
  const [all, setAll] = useState(false)
  useEffect(() => {
    fetch(`/admin/access/log?entity=${encodeURIComponent(data.id)}`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) { setRows(d.rows); setCount(d.count) } })
      .catch(() => {})
  }, [data.id])
  if (!rows || !rows.length) return null
  const shown = all ? rows : rows.slice(0, 5)
  return (
    <Container className="p-0">
      <div className="border-b border-ui-border-base px-6 py-3">
        <Heading level="h2">История изменений</Heading>
        <Text size="xsmall" className="text-ui-fg-muted">Кто и что менял в админке · всего {count}</Text>
      </div>
      <div className="divide-y">
        {shown.map((e) => (
          <div key={e.id} className="px-6 py-2">
            <Text size="small">{e.action}{e.status >= 400 ? <span className="text-ui-fg-error"> — не прошло</span> : null}</Text>
            <Text size="xsmall" className="text-ui-fg-muted">{e.user_name} · {stamp(e.created_at)}</Text>
          </div>
        ))}
      </div>
      {rows.length > 5 && !all && <button type="button" className="w-full border-t border-ui-border-base px-6 py-2 text-left text-xs text-ui-fg-interactive" onClick={() => setAll(true)}>Показать все</button>}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: ["order.details.side.after", "product.details.side.after", "customer.details.after"] })

export default AuditHistory
