import { ChevronLeft, ChevronRight } from "@medusajs/icons"
import { Badge, Container, IconButton, Select, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { CalendarResp, Home } from "./types"
import { api, fullDay, MONTHS, stamp, WD, wdOf } from "./ui"

/** Календарь «Главной» (ТЗ, п. 9.2): свои смены и задачи на месяц; владелец видит всех или одного человека */

const shiftMonth = (m: string, n: number) => {
  const [y, mm] = m.split("-").map(Number)
  return new Date(Date.UTC(y, mm - 1 + n, 1)).toISOString().slice(0, 7)
}
const SHIFT: Record<string, { label: string; cls: string }> = {
  w: { label: "смена", cls: "bg-ui-tag-green-bg text-ui-tag-green-text" },
  o: { label: "выходной", cls: "bg-ui-tag-red-bg text-ui-tag-red-text" },
  "?": { label: "под вопросом", cls: "bg-ui-tag-orange-bg text-ui-tag-orange-text" },
}

export function CalendarView({ h }: { h: Home }) {
  const [month, setMonth] = useState(h.today.slice(0, 7))
  const [person, setPerson] = useState(h.me.owner ? "" : h.me.person_id ?? "")
  const [data, setData] = useState<CalendarResp | null>(null)
  const [err, setErr] = useState("")
  const [day, setDay] = useState(h.today)
  useEffect(() => {
    setErr("")
    api<CalendarResp>(`/calendar?month=${month}${h.me.owner && person ? `&person=${person}` : ""}`).then(setData).catch((e) => setErr(e.message))
  }, [month, person, h.me.owner])

  const lead = wdOf(`${month}-01`)
  const sel = data?.days.find((d) => d.date === day) ?? null
  return (
    <div className="flex flex-col gap-3">
      <Container className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ui-border-base px-5 py-3">
          <div className="flex items-center gap-2">
            <IconButton size="small" variant="transparent" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></IconButton>
            <Text weight="plus" className="w-36 text-center">{MONTHS[Number(month.slice(5)) - 1]} {month.slice(0, 4)}</Text>
            <IconButton size="small" variant="transparent" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight /></IconButton>
          </div>
          {h.me.owner && (
            <div className="w-56">
              <Select value={person || "all"} onValueChange={(v) => setPerson(v === "all" ? "" : v)}>
                <Select.Trigger><Select.Value /></Select.Trigger>
                <Select.Content>
                  <Select.Item value="all">Все сотрудники</Select.Item>
                  {h.people.map((p) => <Select.Item key={p.id} value={p.id}>Как видит {p.name}</Select.Item>)}
                </Select.Content>
              </Select>
            </div>
          )}
        </div>
        {err && <Text size="small" className="px-5 py-3 text-ui-fg-error">{err}</Text>}
        {!h.me.owner && !h.me.person_id && (
          <Text size="small" className="px-5 pt-3 text-ui-fg-subtle">Ваша учётная запись не связана с графиком смен — видны только общие задачи. Попросите владельца связать её в «Зарплатах».</Text>
        )}
        <div className="grid grid-cols-7 gap-px bg-ui-border-base p-px">
          {WD.map((w) => <div key={w} className="bg-ui-bg-subtle px-2 py-1 text-center text-xs text-ui-fg-subtle">{w}</div>)}
          {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} className="bg-ui-bg-subtle" />)}
          {data?.days.map((d) => {
            const s = d.shift ? SHIFT[d.shift] : null
            const open = d.tasks.filter((t) => t.status !== "done")
            return (
              <button key={d.date} type="button" onClick={() => setDay(d.date)}
                className={`flex min-h-[92px] flex-col gap-1 bg-ui-bg-base p-1.5 text-left hover:bg-ui-bg-base-hover ${d.date === day ? "ring-2 ring-inset ring-ui-fg-interactive" : ""}`}>
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-sm ${d.date === data.today ? "rounded-full bg-ui-fg-base px-1.5 font-medium text-ui-bg-base" : d.date < data.today ? "text-ui-fg-muted" : ""}`}>{Number(d.date.slice(8))}</span>
                  {s && <span className={`rounded px-1 text-[10px] ${s.cls}`}>{s.label}</span>}
                </div>
                {!d.shift && d.crew.length > 0 && <span className="truncate text-[11px] text-ui-fg-subtle">{d.crew.join(", ")}</span>}
                {d.tasks.slice(0, 3).map((t) => (
                  <span key={t.id} className={`truncate rounded px-1 text-[11px] ${t.status === "done" ? "text-ui-fg-muted line-through" : d.date < data.today ? "bg-ui-tag-red-bg text-ui-tag-red-text" : "bg-ui-tag-blue-bg text-ui-tag-blue-text"}`}>{t.title}</span>
                ))}
                {d.tasks.length > 3 && <span className="text-[11px] text-ui-fg-muted">ещё {d.tasks.length - 3}</span>}
                {open.length === 0 && d.tasks.length > 0 && <span className="text-[11px] text-ui-tag-green-text">всё сделано</span>}
              </button>
            )
          })}
        </div>
      </Container>

      {sel && (
        <Container className="p-0">
          <div className="border-b border-ui-border-base px-5 py-3">
            <Text weight="plus">{fullDay(sel.date)}</Text>
            <Text size="small" className="text-ui-fg-subtle">
              {sel.shift ? `У вас: ${SHIFT[sel.shift]?.label ?? "не отмечено"}. ` : ""}На смене: {sel.crew.length ? sel.crew.join(", ") : "никого в графике"}
            </Text>
          </div>
          {sel.tasks.length ? (
            <div className="divide-y">
              {sel.tasks.map((t) => (
                <div key={t.id} className="flex flex-wrap items-center gap-2 px-5 py-2">
                  <Text size="small" weight="plus" className={t.status === "done" ? "text-ui-fg-muted line-through" : ""}>{t.title}</Text>
                  <Badge size="2xsmall" color="grey">{t.assignee_name ?? "Кто на смене"}</Badge>
                  {t.kind === "recurring" && <Badge size="2xsmall" color="blue">по графику</Badge>}
                  {t.status === "done" && t.done_by && <Text size="xsmall" className="text-ui-fg-muted">{t.done_by}, {stamp(t.done_at)}</Text>}
                  {t.note && <Text size="small" className="basis-full whitespace-pre-line text-ui-fg-subtle">{t.note}</Text>}
                </div>
              ))}
            </div>
          ) : <Text size="small" className="px-5 py-3 text-ui-fg-subtle">Задач нет.</Text>}
        </Container>
      )}
    </div>
  )
}
