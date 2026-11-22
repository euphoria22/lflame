import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { bgMeta, firstImage, isRunning, loadAll, needsCheck, photoBgEnabled, processPending } from "../../../lib/photo-bg"

/** Фон первого фото: сколько проверено, что заменено, что ждёт человека */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const all = await loadAll(req.scope)
  const counts: Record<string, number> = {}
  const review: unknown[] = []
  const changed: unknown[] = []
  let pending = 0
  let ratioFixed = 0
  for (const p of all) {
    if (!firstImage(p)) continue
    if (needsCheck(p)) { pending++; continue }
    const m = bgMeta(p)!
    ratioFixed += Object.values(m.rest ?? {}).filter(Boolean).length
    counts[m.action] = (counts[m.action] ?? 0) + 1
    const row = { id: p.id, handle: p.handle, title: p.title, image: firstImage(p), original: m.original ?? null, action: m.action, reason: m.reason ?? null, at: m.at }
    if (m.action === "review" || m.action === "error") review.push(row)
    else if (m.original) changed.push(row)
  }
  changed.sort((a, b) => String((b as { at: string }).at).localeCompare(String((a as { at: string }).at)))
  res.json({ enabled: photoBgEnabled(), running: isRunning(), total: all.length, pending, ratio_fixed: ratioFixed, counts, review, changed: changed.slice(0, 200) })
}

/** Проверить все непроверенные сейчас (в фоне) */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  if (!photoBgEnabled()) { res.status(400).json({ message: "Сервис обработки фото не подключён на сервере" }); return }
  const logger = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  processPending(req.scope, 5000).catch((e) => logger.error(`Фон фото: ${(e as Error).message}`))
  res.json({ started: true })
}
