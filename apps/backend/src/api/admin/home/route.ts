import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { addDays, dayCrew, hoursOf, loadShifts, omskNow } from "../../../lib/shifts/shifts"
import { site } from "../../../lib/notify/templates"
import { recentReviews, restockWaiting, wholesaleWaiting } from "../../../lib/tasks/home"
import { homeOrders } from "../../../lib/tasks/orders"
import { actorFor, loadHomeSettings } from "../../../lib/tasks/settings"
import { freshNotes, homeTasks, loadNotes } from "../../../lib/tasks/tasks"

/** Блок «Главной» не загрузился — остальные показываются, вместо него текст ошибки */
const safe = async <T,>(p: Promise<T>): Promise<T | { error: string }> => p.catch((e: Error) => ({ error: e.message }))

/** «Главная» (ТЗ, п. 9.2): смены, объявление, заметки, задачи, заказы, опт, ожидания поступлений, отзывы */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const a = await actorFor(req)
  const today = omskNow().date
  const [shifts, settings, notes] = await Promise.all([loadShifts(), loadHomeSettings(req.scope), loadNotes(req.scope)])
  const crew = (date: string) => dayCrew(shifts, date).work.map((p) => {
    const h = hoursOf(shifts, p.id, date)
    return { id: p.id, name: p.name, from: h?.from ?? shifts.day_start, to: h?.to ?? shifts.day_end, partial: !!h?.partial }
  })
  const ann = settings.announcement && (!settings.announcement.until || settings.announcement.until >= today) ? settings.announcement : null
  const [tasks, orders, wholesale, restock, reviews] = await Promise.all([
    safe(homeTasks(req.scope, a)), safe(homeOrders(req.scope)), safe(wholesaleWaiting(req.scope)), safe(restockWaiting(req.scope)), safe(recentReviews(req.scope)),
  ])
  res.json({
    site_url: site(),
    me: { name: a.name, owner: a.owner, person_id: a.person_id },
    today,
    now: omskNow().time,
    shift: { today: crew(today), tomorrow: crew(addDays(today, 1)), i_work: !!a.person_id && crew(today).some((p) => p.id === a.person_id) },
    announcement: ann,
    notes: freshNotes(notes),
    people: shifts.people.map((p) => ({ id: p.id, name: p.name })),
    tasks, orders, wholesale, restock, reviews,
  })
}
