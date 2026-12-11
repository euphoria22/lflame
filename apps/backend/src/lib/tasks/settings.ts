import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaRequest } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { TASKS_MODULE } from "../../modules/tasks"
import TasksModuleService from "../../modules/tasks/service"
import { whoAmI } from "../salary/salary"
import { actorOf } from "../salary/http"
import { weekday } from "../shifts/shifts"

/**
 * «Главная» админки (ТЗ, п. 9.2): витрины, где правят остатки руками, повторяющиеся задачи, объявление владельца.
 */

export const tasksSvc = (c: MedusaContainer) => c.resolve<TasksModuleService>(TASKS_MODULE)

/** Витрина, которая не синхронизирована с МойСклад: закончился товар — поправить руками или сообщить */
export type Channel = {
  id: string
  label: string
  /** Что сделать, когда товар закончился */
  out: string
  /** Что сделать, когда товар снова появился */
  back: string
  /** Сообщить в чат (партнёр): у задачи кнопка «Скопировать сообщение» */
  message: boolean
}

export type Repeat = "daily" | "weekly" | "monthly" | "once"

/** Повторяющаяся задача по графику владельца */
export type Rule = {
  id: string
  title: string
  note: string
  /** Человек из «Смен»; пусто — кто на смене */
  assignee: string | null
  repeat: Repeat
  /** Для weekly: дни недели, 0 — понедельник */
  weekdays: number[]
  /** Для monthly: число месяца (31 — в коротких месяцах последний день) */
  month_day: number
  /** Для once — дата; для остальных — с какого дня */
  date: string
  enabled: boolean
}

export type Announcement = { text: string; until: string | null; by: string; at: string }

export type HomeSettings = { channels: Channel[]; rules: Rule[]; announcement: Announcement | null }

export const DEFAULT_CHANNELS: Channel[] = [
  { id: "vk", label: "ВКонтакте", out: "Убрать размер или снять карточку", back: "Вернуть размер в карточку", message: false },
  { id: "oskelly", label: "Oskelly", out: "Убрать размер или снять карточку", back: "Вернуть размер в карточку", message: false },
  { id: "partner", label: "Партнёр — общий чат", out: "Написать, что закончилось", back: "Написать, что снова есть", message: true },
]

const DEFAULTS: HomeSettings = { channels: DEFAULT_CHANNELS, rules: [], announcement: null }

export async function loadHomeSettings(c: MedusaContainer): Promise<HomeSettings> {
  const raw = await tasksSvc(c).getDoc<Partial<HomeSettings>>("settings")
  return { ...DEFAULTS, ...(raw ?? {}) }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max)

export function cleanRule(r: Partial<Rule>): Rule {
  const title = text(r.title, 120)
  if (!title) throw new Error("У задачи нет названия")
  const repeat: Repeat = (["daily", "weekly", "monthly", "once"] as const).includes(r.repeat as Repeat) ? (r.repeat as Repeat) : "weekly"
  const weekdays = [...new Set((r.weekdays ?? []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
  if (repeat === "weekly" && !weekdays.length) throw new Error(`«${title}»: выберите дни недели`)
  const month_day = Math.min(31, Math.max(1, Math.round(Number(r.month_day) || 1)))
  const date = String(r.date ?? "")
  if (!DATE.test(date)) throw new Error(`«${title}»: укажите дату`)
  return { id: text(r.id, 40) || uid("r"), title, note: text(r.note, 500), assignee: text(r.assignee, 40) || null, repeat, weekdays, month_day, date, enabled: r.enabled !== false }
}

export function cleanChannel(ch: Partial<Channel>): Channel {
  const label = text(ch.label, 60)
  if (!label) throw new Error("У витрины нет названия")
  return { id: text(ch.id, 40) || uid("c"), label, out: text(ch.out, 120) || "Убрать размер", back: text(ch.back, 120) || "Вернуть размер", message: ch.message === true }
}

export async function saveHomeSettings(c: MedusaContainer, patch: Partial<HomeSettings>): Promise<HomeSettings> {
  const cur = await loadHomeSettings(c)
  const next: HomeSettings = { ...cur }
  if (patch.rules) next.rules = patch.rules.map(cleanRule)
  if (patch.channels) {
    next.channels = patch.channels.map(cleanChannel)
    if (new Set(next.channels.map((x) => x.id)).size !== next.channels.length) throw new Error("Повторяется витрина")
  }
  if (patch.announcement !== undefined) {
    const a = patch.announcement
    next.announcement = a && text(a.text, 600)
      ? { text: text(a.text, 600), until: a.until && DATE.test(a.until) ? a.until : null, by: text(a.by, 60), at: new Date().toISOString() }
      : null
  }
  await tasksSvc(c).putDoc("settings", next)
  return next
}

const lastDay = (date: string) => {
  const [y, m] = date.split("-").map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** Выпадает ли повторяющаяся задача на этот день */
export function ruleOn(r: Rule, date: string): boolean {
  if (!r.enabled || date < r.date) return false
  switch (r.repeat) {
    case "once": return date === r.date
    case "daily": return true
    case "weekly": return r.weekdays.includes(weekday(date))
    case "monthly": return Number(date.slice(8)) === Math.min(r.month_day, lastDay(date))
  }
}

/** Кто открыл «Главную»: владелец, сотрудник (по «Зарплатам» — человек из «Смен»), остальные — по имени учётной записи */
export type Actor = { user_id: string; owner: boolean; person_id: string | null; name: string }

export async function actorFor(req: MedusaRequest): Promise<Actor> {
  const uid = actorOf(req) ?? ""
  const who = await whoAmI(req.scope, uid)
  let name = who.employee?.name ?? ""
  if (!name && uid) {
    const u = (await req.scope.resolve(Modules.USER).retrieveUser(uid).catch(() => null)) as { first_name?: string | null; last_name?: string | null; email?: string } | null
    name = [u?.first_name, u?.last_name].filter(Boolean).join(" ") || u?.email || ""
  }
  return { user_id: uid, owner: who.owner, person_id: who.employee?.shift_person_id ?? null, name: name || (who.owner ? "Владелец" : "Сотрудник") }
}
