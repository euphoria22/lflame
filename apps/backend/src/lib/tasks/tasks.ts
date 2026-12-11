import { MedusaContainer } from "@medusajs/framework/types"
import { addDays, daysInMonth, dayCrew, loadShifts, omskNow, Shifts, statusOf } from "../shifts/shifts"
import { Actor, HomeSettings, loadHomeSettings, ruleOn, tasksSvc } from "./settings"

/**
 * Задачи «Главной» (ТЗ, п. 9.2). Повторяющиеся создаются в свой день (при открытии «Главной» и задачей staff-tasks),
 * невыполненные остаются в «Просрочено», пока их не отметят или владелец не снимет.
 */

export type Check = { id: string; label: string; hint: string; message?: boolean; done_by: string | null; done_at: string | null }
export type TaskRow = {
  id: string; kind: "stock_out" | "stock_back" | "recurring" | "manual"; key: string; date: string; title: string; note: string | null
  assignee: string | null; checks: Check[]; data: Record<string, unknown> | null; status: "open" | "done" | "canceled"
  done_by: string | null; done_at: string | Date | null; created_by: string | null; created_at?: string | Date
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const iso = (d: string | Date | null | undefined) => (d ? new Date(d).toISOString() : null)

/** Создать повторяющиеся задачи дня, если их ещё нет (ключ rec:<правило>:<дата> не даёт дублей) */
export async function materialize(c: MedusaContainer, date: string, settings?: HomeSettings) {
  const s = settings ?? (await loadHomeSettings(c))
  const due = s.rules.filter((r) => ruleOn(r, date))
  if (!due.length) return 0
  const keys = due.map((r) => `rec:${r.id}:${date}`)
  const have = new Set(((await tasksSvc(c).listStaffTasks({ key: keys }, { take: keys.length, withDeleted: true })) as unknown as TaskRow[]).map((t) => t.key))
  const create = due.filter((r) => !have.has(`rec:${r.id}:${date}`)).map((r) => ({
    kind: "recurring" as const, key: `rec:${r.id}:${date}`, date, title: r.title, note: r.note || null, assignee: r.assignee, checks: [] as unknown as Record<string, unknown>, data: { rule_id: r.id },
  }))
  if (create.length) await tasksSvc(c).createStaffTasks(create)
  return create.length
}

export const visibleTo = (t: Pick<TaskRow, "assignee">, a: Actor) => a.owner || !t.assignee || t.assignee === a.person_id

export function view(t: TaskRow, names: Map<string, string>) {
  return {
    id: t.id, kind: t.kind, date: t.date, title: t.title, note: t.note, assignee: t.assignee,
    assignee_name: t.assignee ? names.get(t.assignee) ?? "Сотрудник" : null,
    checks: (t.checks ?? []) as Check[], data: t.data, status: t.status, done_by: t.done_by, done_at: iso(t.done_at),
    created_at: iso(t.created_at),
  }
}
export type TaskView = ReturnType<typeof view>

const peopleNames = (s: Shifts) => new Map(s.people.map((p) => [p.id, p.name]))

/** Задачи для «Главной»: витрины, на сегодня, просроченные, сделанные сегодня */
export async function homeTasks(c: MedusaContainer, a: Actor) {
  const today = omskNow().date
  await materialize(c, today).catch(() => 0)
  const [open, done, shifts] = await Promise.all([
    tasksSvc(c).listStaffTasks({ status: "open", date: { $lte: today } }, { take: 1000, order: { date: "ASC", created_at: "ASC" } }) as unknown as Promise<TaskRow[]>,
    tasksSvc(c).listStaffTasks({ status: "done", done_at: { $gte: new Date(Date.now() - 36 * 3600_000) } }, { take: 300, order: { done_at: "DESC" } }) as unknown as Promise<TaskRow[]>,
    loadShifts(),
  ])
  const names = peopleNames(shifts)
  const mine = (l: TaskRow[]) => l.filter((t) => visibleTo(t, a)).map((t) => view(t, names))
  const stock = mine(open.filter((t) => t.kind === "stock_out" || t.kind === "stock_back"))
  const plain = open.filter((t) => t.kind === "recurring" || t.kind === "manual")
  // «Сделано сегодня» — отмеченные сегодня по Омску
  const doneToday = done.filter((t) => t.done_at && omskNow(new Date(t.done_at).getTime()).date === today)
  return {
    today,
    stock,
    tasks: mine(plain.filter((t) => t.date === today)),
    overdue: mine(plain.filter((t) => t.date < today)),
    done: mine(doneToday),
  }
}

async function getTask(c: MedusaContainer, id: string): Promise<TaskRow> {
  const [t] = (await tasksSvc(c).listStaffTasks({ id }, { take: 1 })) as unknown as TaskRow[]
  if (!t) throw new Error("Задача не найдена")
  return t
}

/** Отметка: вся задача или одна отметка внутри (витрина). Все отметки стоят — задача сделана */
export async function markTask(c: MedusaContainer, id: string, a: Actor, input: { check_id?: string; done: boolean }) {
  const t = await getTask(c, id)
  if (!visibleTo(t, a)) throw new Error("Это задача другого сотрудника")
  if (t.status === "canceled") throw new Error("Задача снята")
  const now = new Date().toISOString()
  let checks = (t.checks ?? []) as Check[]
  if (input.check_id) {
    if (!checks.some((x) => x.id === input.check_id)) throw new Error("Нет такой отметки")
    checks = checks.map((x) => (x.id === input.check_id ? { ...x, done_by: input.done ? a.name : null, done_at: input.done ? now : null } : x))
  } else if (checks.length) {
    checks = checks.map((x) => (input.done ? { ...x, done_by: x.done_by ?? a.name, done_at: x.done_at ?? now } : { ...x, done_by: null, done_at: null }))
  }
  const done = checks.length ? checks.every((x) => x.done_at) : input.done
  await tasksSvc(c).updateStaffTasks({
    id, checks: checks as unknown as Record<string, unknown>, status: done ? "done" : "open", done_by: done ? a.name : null, done_at: done ? new Date() : null,
  })
  return getTask(c, id)
}

export type TaskInput = { title?: string; note?: string | null; date?: string; assignee?: string | null }

/** Разовая задача от владельца */
export async function createTask(c: MedusaContainer, a: Actor, input: TaskInput) {
  const title = String(input.title ?? "").trim().slice(0, 160)
  if (!title) throw new Error("Напишите, что сделать")
  const date = String(input.date ?? omskNow().date)
  if (!DATE.test(date)) throw new Error("Неверная дата")
  const [t] = (await tasksSvc(c).createStaffTasks([{
    kind: "manual", key: `manual:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, date, title,
    note: String(input.note ?? "").trim().slice(0, 1000) || null, assignee: String(input.assignee ?? "").trim() || null,
    checks: [] as unknown as Record<string, unknown>, created_by: a.name,
  }])) as unknown as TaskRow[]
  return t
}

/** Правка владельцем: текст, дата, кому. Снять — задача уходит из списков (повторяющаяся в этот день больше не создаётся) */
export async function updateTask(c: MedusaContainer, id: string, input: TaskInput & { cancel?: boolean }) {
  const t = await getTask(c, id)
  if (input.cancel) {
    await tasksSvc(c).updateStaffTasks({ id, status: "canceled" })
    return getTask(c, id)
  }
  const patch: Record<string, unknown> = { id }
  if (input.title !== undefined) {
    const title = String(input.title).trim().slice(0, 160)
    if (!title) throw new Error("Напишите, что сделать")
    patch.title = title
  }
  if (input.note !== undefined) patch.note = String(input.note ?? "").trim().slice(0, 1000) || null
  if (input.date !== undefined) {
    if (!DATE.test(String(input.date))) throw new Error("Неверная дата")
    patch.date = input.date
  }
  if (input.assignee !== undefined) patch.assignee = String(input.assignee ?? "").trim() || null
  if (t.kind !== "manual" && t.kind !== "recurring" && (patch.title || patch.date)) throw new Error("Задачи по остаткам меняются только отметками")
  await tasksSvc(c).updateStaffTasks(patch as { id: string })
  return getTask(c, id)
}

/** Календарь месяца: смены человека (у владельца — кто работает) и задачи по дням; будущие повторяющиеся — по графику */
export async function calendar(c: MedusaContainer, a: Actor, month: string, person?: string | null) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("Неверный месяц")
  const [shifts, settings] = await Promise.all([loadShifts(), loadHomeSettings(c)])
  const names = peopleNames(shifts)
  const today = omskNow().date
  const first = `${month}-01`, last = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`
  const stored = (await tasksSvc(c).listStaffTasks({ date: { $gte: first, $lte: last }, kind: ["recurring", "manual"] }, { take: 3000, withDeleted: false })) as unknown as TaskRow[]
  // Для владельца можно смотреть календарь одного человека — как его видит сотрудник
  const who: Actor = a.owner && person ? { ...a, owner: false, person_id: person } : a
  const keys = new Set(stored.map((t) => t.key))
  const days: { date: string; shift: ReturnType<typeof statusOf> | null; crew: string[]; tasks: TaskView[] }[] = []
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const list = stored.filter((t) => t.date === d && t.status !== "canceled" && visibleTo(t, who)).map((t) => view(t, names))
    if (d >= today) {
      for (const r of settings.rules) {
        if (!ruleOn(r, d) || keys.has(`rec:${r.id}:${d}`) || !visibleTo(r, who)) continue
        list.push({
          id: `plan:${r.id}:${d}`, kind: "recurring", date: d, title: r.title, note: r.note || null, assignee: r.assignee,
          assignee_name: r.assignee ? names.get(r.assignee) ?? "Сотрудник" : null, checks: [], data: { rule_id: r.id, planned: true },
          status: "open", done_by: null, done_at: null, created_at: null,
        })
      }
    }
    const crew = dayCrew(shifts, d)
    const shift = who.person_id ? statusOf(shifts, who.person_id, d) : null
    // В своём календаре задачи «кто на смене» — только в свои рабочие дни (и «под вопросом»)
    const own = who.owner || !who.person_id ? list : list.filter((t) => t.assignee || shift === "w" || shift === "?")
    days.push({ date: d, shift, crew: crew.work.map((p) => p.name), tasks: own })
  }
  return { month, today, people: shifts.people.map((p) => ({ id: p.id, name: p.name })), days }
}

/** Заметки следующей смене: последние 10, на «Главной» — за 3 дня */
export type Note = { id: string; text: string; by: string; at: string; closed_by?: string | null }

export async function loadNotes(c: MedusaContainer): Promise<Note[]> {
  return (await tasksSvc(c).getDoc<{ list: Note[] }>("notes"))?.list ?? []
}

export async function addNote(c: MedusaContainer, a: Actor, text: string) {
  const t = String(text ?? "").trim().slice(0, 1000)
  if (!t) throw new Error("Пустая заметка")
  const list = [{ id: `n${Date.now().toString(36)}`, text: t, by: a.name, at: new Date().toISOString(), closed_by: null }, ...(await loadNotes(c))].slice(0, 30)
  await tasksSvc(c).putDoc("notes", { list })
  return list
}

export async function closeNote(c: MedusaContainer, a: Actor, id: string) {
  const list = (await loadNotes(c)).map((n) => (n.id === id ? { ...n, closed_by: a.name } : n))
  await tasksSvc(c).putDoc("notes", { list })
  return list
}

export const freshNotes = (list: Note[]) => list.filter((n) => !n.closed_by && Date.now() - Date.parse(n.at) < 3 * 86400_000)
