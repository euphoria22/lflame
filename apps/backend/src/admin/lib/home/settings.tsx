import { Plus, Trash } from "@medusajs/icons"
import { Button, Checkbox, Container, Heading, IconButton, Input, Label, Select, Switch, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { Channel, Home, Rule, Settings } from "./types"
import { api, dayMonth, WD } from "./ui"

/** Настройки «Главной» (только владелец, ТЗ, п. 9.2): повторяющиеся задачи, витрины, объявление */

const REPEAT: [Rule["repeat"], string][] = [["daily", "Каждый день"], ["weekly", "По дням недели"], ["monthly", "Раз в месяц"], ["once", "Один раз"]]
const newRule = (today: string): Rule => ({ id: "", title: "", note: "", assignee: null, repeat: "weekly", weekdays: [0], month_day: 1, date: today, enabled: true })

export const describe = (r: Rule) => {
  if (r.repeat === "daily") return "каждый день"
  if (r.repeat === "weekly") return r.weekdays.length === 7 ? "каждый день" : r.weekdays.map((d) => WD[d]).join(", ")
  if (r.repeat === "monthly") return `${r.month_day}-го числа`
  return dayMonth(r.date)
}

function RuleRow({ r, people, onChange, onDelete }: { r: Rule; people: Home["people"]; onChange: (r: Rule) => void; onDelete: () => void }) {
  const set = (p: Partial<Rule>) => onChange({ ...r, ...p })
  return (
    <div className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[240px] flex-1"><Label size="small">Что сделать</Label><Input className="mt-1" value={r.title} onChange={(e) => set({ title: e.target.value })} placeholder="Помыть полы" /></div>
        <div className="w-52">
          <Label size="small">Кому</Label>
          <Select value={r.assignee ?? "crew"} onValueChange={(v) => set({ assignee: v === "crew" ? null : v })}>
            <Select.Trigger className="mt-1"><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="crew">Кто на смене</Select.Item>
              {people.map((p) => <Select.Item key={p.id} value={p.id}>{p.name}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <div className="w-48">
          <Label size="small">Как часто</Label>
          <Select value={r.repeat} onValueChange={(v) => set({ repeat: v as Rule["repeat"] })}>
            <Select.Trigger className="mt-1"><Select.Value /></Select.Trigger>
            <Select.Content>{REPEAT.map(([k, l]) => <Select.Item key={k} value={k}>{l}</Select.Item>)}</Select.Content>
          </Select>
        </div>
        <div className="flex items-center gap-2 pb-1.5"><Switch checked={r.enabled} onCheckedChange={(v) => set({ enabled: v })} /><Text size="small">{r.enabled ? "Включена" : "Выключена"}</Text></div>
        <IconButton variant="transparent" onClick={onDelete} title="Удалить"><Trash /></IconButton>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {r.repeat === "weekly" && (
          <div>
            <Label size="small">Дни</Label>
            <div className="mt-1 flex gap-1">
              {WD.map((w, i) => {
                const on = r.weekdays.includes(i)
                return <button key={w} type="button" onClick={() => set({ weekdays: on ? r.weekdays.filter((d) => d !== i) : [...r.weekdays, i].sort() })}
                  className={`h-8 w-9 rounded-md border text-sm ${on ? "border-ui-fg-interactive bg-ui-bg-interactive text-ui-fg-on-color" : "border-ui-border-base text-ui-fg-subtle"}`}>{w}</button>
              })}
            </div>
          </div>
        )}
        {r.repeat === "monthly" && <div className="w-28"><Label size="small">Число</Label><Input className="mt-1" type="number" min={1} max={31} value={r.month_day} onChange={(e) => set({ month_day: Number(e.target.value) })} /></div>}
        <div><Label size="small">{r.repeat === "once" ? "Дата" : "Начиная с"}</Label><Input className="mt-1" type="date" value={r.date} onChange={(e) => set({ date: e.target.value })} /></div>
        <div className="min-w-[240px] flex-1"><Label size="small">Подробности</Label><Input className="mt-1" value={r.note} onChange={(e) => set({ note: e.target.value })} placeholder="Например: под стеллажами тоже" /></div>
      </div>
    </div>
  )
}

function ChannelRow({ c, onChange, onDelete }: { c: Channel; onChange: (c: Channel) => void; onDelete: () => void }) {
  const set = (p: Partial<Channel>) => onChange({ ...c, ...p })
  return (
    <div className="flex flex-wrap items-end gap-3 px-5 py-3">
      <div className="w-48"><Label size="small">Витрина</Label><Input className="mt-1" value={c.label} onChange={(e) => set({ label: e.target.value })} /></div>
      <div className="min-w-[200px] flex-1"><Label size="small">Когда закончился</Label><Input className="mt-1" value={c.out} onChange={(e) => set({ out: e.target.value })} /></div>
      <div className="min-w-[200px] flex-1"><Label size="small">Когда снова есть</Label><Input className="mt-1" value={c.back} onChange={(e) => set({ back: e.target.value })} /></div>
      <label className="flex items-center gap-2 pb-2"><Checkbox checked={c.message} onCheckedChange={(v) => set({ message: v === true })} /><Text size="small">Кнопка «Скопировать сообщение»</Text></label>
      <IconButton variant="transparent" onClick={onDelete} title="Удалить"><Trash /></IconButton>
    </div>
  )
}

export function SettingsView({ h, onSaved }: { h: Home; onSaved: () => void }) {
  const [s, setS] = useState<Settings | null>(null)
  const [busy, setBusy] = useState("")
  const [annText, setAnnText] = useState("")
  const [annUntil, setAnnUntil] = useState("")
  useEffect(() => {
    api<{ settings: Settings }>("/settings").then((r) => {
      setS(r.settings)
      setAnnText(r.settings.announcement?.text ?? "")
      setAnnUntil(r.settings.announcement?.until ?? "")
    }).catch((e) => toast.error(e.message))
  }, [])
  if (!s) return <Text size="small" className="text-ui-fg-muted">Загружаю…</Text>
  const save = async (what: string, body: Partial<Settings>) => {
    setBusy(what)
    try {
      const r = await api<{ settings: Settings }>("/settings", body)
      setS(r.settings)
      toast.success("Сохранено")
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy("")
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <Container className="p-0">
        <div className="border-b border-ui-border-base px-5 py-3">
          <Heading level="h2">Объявление</Heading>
          <Text size="small" className="text-ui-fg-subtle">Плашка вверху «Главной» у всех сотрудников: «В субботу привоз, все к 11:00».</Text>
        </div>
        <div className="flex flex-col gap-3 px-5 py-4">
          <Textarea rows={2} value={annText} onChange={(e) => setAnnText(e.target.value)} placeholder="Текст объявления" />
          <div className="flex flex-wrap items-end gap-3">
            <div><Label size="small">Показывать до (включительно)</Label><Input className="mt-1" type="date" value={annUntil} onChange={(e) => setAnnUntil(e.target.value)} /></div>
            <Button size="small" isLoading={busy === "ann"} onClick={() => save("ann", { announcement: annText.trim() ? { text: annText, until: annUntil || null, by: "", at: "" } : null })}>Сохранить объявление</Button>
            {s.announcement && <Button size="small" variant="secondary" isLoading={busy === "annx"} onClick={() => { setAnnText(""); setAnnUntil(""); save("annx", { announcement: null }) }}>Убрать</Button>}
          </div>
        </div>
      </Container>

      <Container className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border-base px-5 py-3">
          <div>
            <Heading level="h2">Повторяющиеся задачи</Heading>
            <Text size="small" className="text-ui-fg-subtle">Уборка, инвентаризация, проверки. В свой день задача появляется на «Главной»; если её не сделали — переходит в «Просрочено».</Text>
          </div>
          <Button size="small" variant="secondary" onClick={() => setS({ ...s, rules: [...s.rules, newRule(h.today)] })}><Plus />Добавить</Button>
        </div>
        {s.rules.length ? (
          <div className="divide-y">
            {s.rules.map((r, i) => (
              <RuleRow key={r.id || `new${i}`} r={r} people={h.people}
                onChange={(x) => setS({ ...s, rules: s.rules.map((y, j) => (j === i ? x : y)) })}
                onDelete={() => setS({ ...s, rules: s.rules.filter((_, j) => j !== i) })} />
            ))}
          </div>
        ) : <Text size="small" className="px-5 py-4 text-ui-fg-subtle">Пока нет. Нажмите «Добавить», например: «Помыть полы — кто на смене — каждый день».</Text>}
        <div className="border-t border-ui-border-base px-5 py-3">
          <Button size="small" isLoading={busy === "rules"} onClick={() => save("rules", { rules: s.rules })}>Сохранить задачи</Button>
        </div>
      </Container>

      <Container className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border-base px-5 py-3">
          <div>
            <Heading level="h2">Витрины без синхронизации</Heading>
            <Text size="small" className="text-ui-fg-subtle">Где остатки правят руками. Когда размер закончился или снова появился, у задачи будет отметка для каждой витрины. Изменения — для новых задач.</Text>
          </div>
          <Button size="small" variant="secondary" onClick={() => setS({ ...s, channels: [...s.channels, { id: "", label: "", out: "Убрать размер", back: "Вернуть размер", message: false }] })}><Plus />Добавить</Button>
        </div>
        <div className="divide-y">
          {s.channels.map((c, i) => (
            <ChannelRow key={c.id || `new${i}`} c={c}
              onChange={(x) => setS({ ...s, channels: s.channels.map((y, j) => (j === i ? x : y)) })}
              onDelete={() => setS({ ...s, channels: s.channels.filter((_, j) => j !== i) })} />
          ))}
        </div>
        <div className="border-t border-ui-border-base px-5 py-3">
          <Button size="small" isLoading={busy === "ch"} onClick={() => save("ch", { channels: s.channels })}>Сохранить витрины</Button>
        </div>
      </Container>
    </div>
  )
}
