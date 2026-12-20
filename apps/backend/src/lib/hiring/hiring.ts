import { container } from "@medusajs/framework"
import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { HIRING_MODULE } from "../../modules/hiring"
import type HiringModuleService from "../../modules/hiring/service"
import { esc, telegramApi } from "../notify/telegram"
import { loadBot } from "../shifts/shifts"
import { ALWAYS_REQUIRED, Answers, parseResume, QUESTIONS, Resume, STATUSES, VACANCIES, validateAnswers } from "./form"

/**
 * Отклики на вакансии (ТЗ, п. 6.8): анкета с сайта → база → сообщение владельцу в личку Telegram.
 * Получатель выбирается в админке «Вакансии» из тех, кто написал боту в личные сообщения:
 * сам себя назначить получателем из Telegram нельзя — иначе посторонний мог бы забрать анкеты.
 */

type Log = { info: (m: string) => void; warn: (m: string) => void }
const svc = (scope: MedusaContainer) => scope.resolve<HiringModuleService>(HIRING_MODULE)

export type HiringNotify = { chat_id: string; title: string; set_at: string }

async function storeMeta(): Promise<{ id: string; metadata: Record<string, unknown> }> {
  const [s] = (await container.resolve(Modules.STORE).listStores({}, { take: 1 })) as { id: string; metadata?: Record<string, unknown> | null }[]
  if (!s) throw new Error("Магазин не найден")
  return { id: s.id, metadata: s.metadata ?? {} }
}

export async function loadHiringNotify(): Promise<HiringNotify | null> {
  const t = (await storeMeta()).metadata.hiring_notify as HiringNotify | undefined
  return t?.chat_id ? t : null
}

/** Личные чаты с ботом — из них выбирают получателя откликов */
export async function privateChats() {
  return (await loadBot()).chats.filter((c) => c.type === "private").map((c) => ({ id: c.id, title: c.title, seen_at: c.seen_at }))
}

export async function setHiringNotify(chatId: string | null): Promise<HiringNotify | null> {
  const s = await storeMeta()
  let value: HiringNotify | null = null
  if (chatId) {
    const chat = (await privateChats()).find((c) => c.id === chatId)
    if (!chat) throw new Error("Этот чат не найден. Напишите боту в личные сообщения и обновите страницу")
    await telegramApi("sendMessage", { chat_id: chat.id, text: "Готово: сюда будут приходить новые отклики на вакансии с сайта." })
    value = { chat_id: chat.id, title: chat.title, set_at: new Date().toISOString() }
  }
  await container.resolve(Modules.STORE).updateStores(s.id, { metadata: { ...s.metadata, hiring_notify: value } })
  return value
}

const adminUrl = (id: string) => `${(process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")}/app/hiring?id=${id}`

export function applicationMessage(a: { id: string; vacancy: string; answers: Answers; resume?: string | null }): string {
  const x = a.answers
  const line = (label: string, v: unknown) => (v === undefined || v === "" ? "" : `${label}: ${esc(Array.isArray(v) ? v.join(", ") : v)}\n`)
  return `🧑‍💼 <b>Отклик: ${esc(VACANCIES[a.vacancy] ?? a.vacancy)}</b>\n\n` +
    `<b>${esc(x.name)}</b>, ${esc(x.age)}\n` +
    line("Телефон", x.phone) + line("Telegram", x.telegram) + line("Соцсеть", x.social) + "\n" +
    (a.resume ? `📎 Резюме: ${esc(a.resume)}\n` : "") +
    line("Опыт в продажах", x.experience) + line("График", x.schedule) + line("Выйти", x.start) + line("Зарплата", x.salary) + line("Учёба", x.study) +
    `\n<a href="${adminUrl(a.id)}">Открыть анкету в админке</a>`
}

async function notify(a: { id: string; vacancy: string; answers: Answers; resume?: string | null }, file: Resume | null, log: Log) {
  const to = await loadHiringNotify().catch(() => null)
  if (!process.env.TELEGRAM_BOT_TOKEN || !to) {
    log.info(`Вакансии: новый отклик ${a.id} — получатель в Telegram не выбран`)
    return
  }
  await telegramApi("sendMessage", { chat_id: to.chat_id, text: applicationMessage(a), parse_mode: "HTML", disable_web_page_preview: true })
    .catch((e: Error) => log.warn(`Вакансии: отклик ${a.id} не отправлен в Telegram: ${e.message}`))
  if (!file) return
  // Файл — отдельным сообщением. Не дошёл (посредник не пропускает файлы, больше лимита) — резюме всё равно есть в админке
  const f = new FormData()
  f.append("chat_id", to.chat_id)
  f.append("caption", `Резюме: ${String(a.answers.name)}`.slice(0, 1000))
  f.append("document", new Blob([new Uint8Array(file.data)], { type: file.mime }), file.name)
  await telegramApi("sendDocument", f).catch((e: Error) => log.warn(`Вакансии: резюме ${a.id} не отправлено в Telegram: ${e.message}`))
}

export async function submitApplication(scope: MedusaContainer, vacancy: string, input: Record<string, unknown>, resumeIn: unknown, log: Log) {
  if (!VACANCIES[vacancy]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Вакансия не найдена")
  const file = parseResume(resumeIn)
  const answers = validateAnswers(input, !!file)
  const s = svc(scope)
  // Повторная отправка той же анкеты (двойной клик, «назад») — не плодим дубли
  const [dup] = await s.listJobApplications({ vacancy, phone: String(answers.phone) }, { take: 1, order: { created_at: "DESC" } })
  if (dup && Date.now() - new Date(dup.created_at).getTime() < 24 * 3600_000) return { id: dup.id, duplicate: true }
  const created = await s.createJobApplications({
    vacancy, name: String(answers.name), age: Number(answers.age), phone: String(answers.phone), telegram: String(answers.telegram),
    answers: answers as Record<string, unknown>, status: "new", resume_name: file?.name ?? null,
  })
  if (file) await s.createJobResumes({ application_id: created.id, name: file.name, mime: file.mime, size: file.data.length, data: file.data.toString("base64") })
  await notify({ id: created.id, vacancy, answers, resume: file?.name ?? null }, file, log)
  return { id: created.id, duplicate: false }
}

export async function listApplications(scope: MedusaContainer, q: { status?: string; offset?: number }) {
  const filters: Record<string, unknown> = {}
  if (q.status && STATUSES[q.status]) filters.status = q.status
  const [rows, count] = await svc(scope).listAndCountJobApplications(filters, { take: 50, skip: Math.max(0, q.offset ?? 0), order: { created_at: "DESC" } })
  const all = await svc(scope).listJobApplications({}, { select: ["status"] })
  const counts: Record<string, number> = {}
  for (const r of all) counts[r.status] = (counts[r.status] ?? 0) + 1
  return { applications: rows, count, counts, statuses: STATUSES, questions: QUESTIONS, vacancies: VACANCIES, always_required: ALWAYS_REQUIRED }
}

export async function updateApplication(scope: MedusaContainer, id: string, body: { status?: unknown; note?: unknown }, by: string) {
  const s = svc(scope)
  const [cur] = await s.listJobApplications({ id }, { take: 1 })
  if (!cur) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Отклик не найден")
  const patch: Record<string, unknown> = { id, handled_by: by }
  if (body.status !== undefined) {
    const st = String(body.status)
    if (!STATUSES[st]) throw new Error("Неизвестный статус")
    if (st !== cur.status) { patch.status = st; patch.status_at = new Date() }
  }
  if (body.note !== undefined) patch.note = String(body.note ?? "").trim().slice(0, 2000) || null
  return { application: await s.updateJobApplications(patch) }
}

/** Файл резюме для скачивания в админке */
export async function getResume(scope: MedusaContainer, applicationId: string) {
  const [r] = await svc(scope).listJobResumes({ application_id: applicationId }, { take: 1 })
  if (!r) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Резюме не найдено")
  return { name: r.name, mime: r.mime, data: Buffer.from(r.data, "base64") }
}

async function dropResumes(scope: MedusaContainer, ids: string[]) {
  if (!ids.length) return
  const files = await svc(scope).listJobResumes({ application_id: ids }, { select: ["id"] })
  if (files.length) await svc(scope).deleteJobResumes(files.map((f) => f.id))
}

export async function deleteApplication(scope: MedusaContainer, id: string) {
  await dropResumes(scope, [id])
  await svc(scope).deleteJobApplications(id)
  return { id, deleted: true }
}

/** Отказы храним 180 дней после отказа, потом удаляем вместе с персональными данными (ТЗ, п. 6.8, 8.7) */
export async function cleanupRejected(scope: MedusaContainer, days = 180): Promise<number> {
  const s = svc(scope)
  const before = new Date(Date.now() - days * 86400_000)
  const old = await s.listJobApplications({ status: "rejected", status_at: { $lt: before } }, { select: ["id"] })
  await dropResumes(scope, old.map((r) => r.id))
  if (old.length) await s.deleteJobApplications(old.map((r) => r.id))
  return old.length
}
