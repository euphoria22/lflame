import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { submitApplication } from "../../../lib/hiring/hiring"
import { fromStorefront, tooManyFromIp } from "../../../lib/notify/email-check"

/** Отклик на вакансию с сайта (ТЗ, п. 6.8). Принимаем только через витрину — у неё общий секрет */
export async function POST(req: MedusaRequest<{ vacancy?: string; answers?: Record<string, unknown>; resume?: { name?: string; data?: string } }>, res: MedusaResponse) {
  if (!fromStorefront(req.headers)) { res.status(403).json({ message: "Отправьте анкету на сайте" }); return }
  // Частоту по IP кандидата ограничивает витрина: сюда запрос приходит с адреса самой витрины, и счётчик по IP
  // был бы общим на всех кандидатов. Здесь — только общий предохранитель от потока анкет
  if (tooManyFromIp({}, "all", "job-application", 120, 3600_000)) { res.status(429).json({ message: "Слишком много анкет за последний час. Попробуйте позже." }); return }
  try {
    const log = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
    const r = await submitApplication(req.scope, String(req.body?.vacancy ?? ""), (req.body?.answers ?? {}) as Record<string, unknown>, req.body?.resume, log)
    res.json({ ok: true, id: r.id })
  } catch (e) {
    const status = e instanceof MedusaError && e.type === MedusaError.Types.NOT_FOUND ? 404 : 400
    res.status(status).json({ message: (e as Error).message })
  }
}
