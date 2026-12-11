import { ArrowUpRightMini, QuestionMarkCircle } from "@medusajs/icons"
import { Badge, Container, Heading, Text, Tooltip } from "@medusajs/ui"
import { ReactNode } from "react"
import { Link } from "react-router-dom"

/** Общее для «Главной» (ТЗ, п. 9.2): запросы, форматы, карточка блока */

export const api = async <T,>(path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`/admin/home${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка (ответ сервера ${r.status})`)
  return d as T
}

export const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* без хранилища — не запоминаем */ } },
}

export const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
export const num = (n: number) => Math.round(n).toLocaleString("ru-RU")
const MONTHS_GEN = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]
export const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"]
export const WD = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"]
const WD_FULL = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"]
export const wdOf = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
/** «11 декабря» */
export const dayMonth = (date: string) => `${Number(date.slice(8))} ${MONTHS_GEN[Number(date.slice(5, 7)) - 1]}`
/** «Четверг, 11 декабря» */
export const fullDay = (date: string) => `${WD_FULL[wdOf(date)]}, ${dayMonth(date)}`
export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** Когда задача: «вчера», «позавчера», «8 декабря» */
export const ago = (date: string, today: string) => (date === addDays(today, -1) ? "вчера" : date === addDays(today, -2) ? "позавчера" : dayMonth(date))
/** Время отметки: «14:05» сегодня, иначе «10 дек, 14:05» */
export const stamp = (iso: string | null) => {
  if (!iso) return ""
  const d = new Date(iso)
  const t = d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
  return new Date().toDateString() === d.toDateString() ? t : `${d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}, ${t}`
}
export const plural = (n: number, one: string, few: string, many: string) => {
  const a = Math.abs(n) % 100, b = a % 10
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many
}

export function Help({ children }: { children: ReactNode }) {
  return (
    <Tooltip content={<span className="block text-left">{children}</span>} maxWidth={380}>
      <span className="inline-flex cursor-help align-middle text-ui-fg-muted"><QuestionMarkCircle /></span>
    </Tooltip>
  )
}

/** Карточка блока: заголовок, число, ссылка на раздел; пустой блок не показывается (решает вызывающий) */
export function Block({ title, count, tone, help, to, toLabel, extra, children, sub }: {
  title: ReactNode; count?: number; tone?: "red" | "orange" | "green" | "grey" | "blue"; help?: ReactNode
  to?: string; toLabel?: string; extra?: ReactNode; children: ReactNode; sub?: ReactNode
}) {
  return (
    <Container className="min-w-0 overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border-base px-5 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Heading level="h2">{title}</Heading>
            {count != null && count > 0 && <Badge size="2xsmall" color={tone ?? "grey"}>{count}</Badge>}
            {help && <Help>{help}</Help>}
          </div>
          {sub && <Text size="small" className="text-ui-fg-subtle">{sub}</Text>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {extra}
          {to && (
            <Link to={to} className="flex items-center gap-0.5 text-sm text-ui-fg-subtle hover:text-ui-fg-base">
              {toLabel ?? "Открыть"}<ArrowUpRightMini />
            </Link>
          )}
        </div>
      </div>
      {children}
    </Container>
  )
}

/** Ошибка одного блока — остальные работают */
export function BlockError({ title, error }: { title: string; error: string }) {
  return (
    <Container className="px-5 py-3">
      <Text size="small" weight="plus">{title}</Text>
      <Text size="small" className="text-ui-fg-error">Не загрузилось: {error}</Text>
    </Container>
  )
}

export const isErr = (x: unknown): x is { error: string } => !!x && typeof x === "object" && "error" in (x as object) && typeof (x as { error: unknown }).error === "string"

/** Переключатель-«таблетка» */
export function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, ReactNode][] }) {
  return (
    <div className="flex w-fit flex-wrap rounded-md border border-ui-border-base p-0.5">
      {items.map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`rounded px-3 py-1 text-sm ${value === k ? "bg-ui-bg-base-pressed font-medium text-ui-fg-base" : "text-ui-fg-subtle"}`}>{l}</button>
      ))}
    </div>
  )
}
