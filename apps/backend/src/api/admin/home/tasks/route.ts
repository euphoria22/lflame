import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorFor } from "../../../../lib/tasks/settings"
import { createTask, TaskInput } from "../../../../lib/tasks/tasks"

/** Разовая задача — ставит только владелец */
export async function POST(req: MedusaRequest<TaskInput>, res: MedusaResponse) {
  const a = await actorFor(req)
  if (!a.owner) { res.status(403).json({ message: "Задачи ставит владелец" }); return }
  try {
    res.json({ task: await createTask(req.scope, a, req.body ?? {}) })
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
