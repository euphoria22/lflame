import { Text } from "@medusajs/ui"
import type { ReactNode } from "react"

/** Общее для раздела «Зарплаты»: запросы, форматирование, мелкие элементы */

export const api = async <T = any>(path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`/admin/salary${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка (ответ сервера ${r.status})`)
  return d as T
}

export const rub = (n: number | null | undefined) => `${Math.round(n ?? 0).toLocaleString("ru-RU")} ₽`
export const num = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",")

const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
export const monthTitle = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`
export const shiftMonth = (m: string, d: number) => {
  const [y, mm] = m.split("-").map(Number)
  const t = new Date(Date.UTC(y, mm - 1 + d, 1))
  return t.toISOString().slice(0, 7)
}

export type SaleType = "own" | "partner" | "wholesale"
export const SALE_TYPES: SaleType[] = ["own", "partner", "wholesale"]
export const TYPE_LABEL: Record<SaleType, string> = { own: "Свои", partner: "Партнёрские и маркетплейсы", wholesale: "Опт" }
export type Role = "seller" | "sub" | "backoffice" | "photo" | "onetime"
export const ROLE_LABEL: Record<Role, string> = { seller: "Продавец", sub: "Подменный продавец", backoffice: "Бэк-офис", photo: "Фотограф", onetime: "Разовая помощь" }

export type Row = {
  employee_id: string; name: string; role: Role; shifts: number; shift_pay: number; salary: number
  pot_share: number; new_cut: number; kpi_pct: number; kpi_set: boolean; kpi: number; extras: number; manual?: boolean
  total: number; deductions: number; net: number; carry: number; payouts: { label: string; what?: string; amount: number }[]
}
export type DeductionKind = "damage" | "goods" | "other" | "recalc" | "carry"
export const DEDUCTION_LABEL: Record<DeductionKind, string> = {
  damage: "Материальная ответственность", goods: "Вещь в счёт зарплаты", other: "Другое",
  recalc: "Перерасчёт по возвратам", carry: "Остаток удержаний",
}
export type Deduction = { id: string; employee_id: string; kind: DeductionKind; title: string; amount: number }
export type TaskResult = { id: string; brand: string; done: boolean; actual: number; target: number; goal: "share" | "sum"; reward: number }

export const selectCls = "h-8 rounded-md border border-ui-border-base bg-ui-bg-field px-2 text-sm text-ui-fg-base"

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-ui-border-base px-4 py-3">
      <Text size="small" className="text-ui-fg-subtle">{label}</Text>
      <Text weight="plus" className="text-lg tabular-nums">{value}</Text>
      {hint ? <Text size="xsmall" className="text-ui-fg-muted">{hint}</Text> : null}
    </div>
  )
}

export function Line({ label, value, muted, hint }: { label: ReactNode; value: ReactNode; muted?: boolean; hint?: ReactNode }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1 ${muted ? "text-ui-fg-subtle" : ""}`}>
      <div>
        <Text size="small">{label}</Text>
        {hint ? <Text size="xsmall" className="text-ui-fg-muted">{hint}</Text> : null}
      </div>
      <Text size="small" className="tabular-nums">{value}</Text>
    </div>
  )
}

export function TaskLine({ t }: { t: TaskResult }) {
  const goal = t.goal === "share" ? `${num(t.actual)} % из ${num(t.target)} %` : `${rub(t.actual)} из ${rub(t.target)}`
  return (
    <Line label={<>{t.done ? "✓" : "○"} {t.brand}: {goal}</>} value={t.done ? `+${rub(t.reward)} в котёл` : "пока нет"} muted={!t.done} />
  )
}
