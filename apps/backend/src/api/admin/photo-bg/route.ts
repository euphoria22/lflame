import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { bgMeta, firstImage, isRunning, loadAll, needsCheck, photoBgEnabled, processPending, serviceOk } from "../../../lib/photo-bg"
import { loadSettings } from "../../../lib/photo-bg/settings"

/** Фон первого фото: сколько проверено, что заменено, что ждёт человека */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const [all, st] = await Promise.all([loadAll(req.scope), loadSettings(req.scope)])
  const counts: Record<string, number> = {}
  const review: unknown[] = []
  const errors: unknown[] = []
  const changed: unknown[] = []
  let pending = 0
  let ratioFixed = 0
  for (const p of all) {
    if (!firstImage(p)) continue
    const m0 = bgMeta(p)
    if (needsCheck(p, st) && m0?.action !== "error") { pending++; continue }
    const m = m0!
    ratioFixed += Object.values(m.rest ?? {}).filter(Boolean).length
    counts[m.action] = (counts[m.action] ?? 0) + 1
    const row = { id: p.id, handle: p.handle, title: p.title, image: firstImage(p), original: m.original ?? null, action: m.action, reason: m.reason ?? null, at: m.at }
    if (m.action === "error") errors.push(row)
    else if (m.action === "review") review.push(row)
    else if (m.original) changed.push(row)
  }
  changed.sort((a, b) => String((b as { at: string }).at).localeCompare(String((a as { at: string }).at)))
  res.json({ enabled: photoBgEnabled(), service: await serviceOk(), errors: errors.slice(0, 50), errors_total: errors.length, running: isRunning(), total: all.length, pending, ratio_fixed: ratioFixed, counts, review, changed: changed.slice(0, 200) })
}

/** Проверить все непроверенные сейчас (в фоне) */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  const down = await serviceOk()
  if (down) { res.status(400).json({ message: `Сервис обработки фото ${down}` }); return }
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  processPending(req.scope, 5000).catch((e) => logger.error(`Фон фото: ${(e as Error).message}`))
  res.json({ started: true })
}
