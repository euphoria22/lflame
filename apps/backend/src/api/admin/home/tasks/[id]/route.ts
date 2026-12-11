import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorFor } from "../../../../../lib/tasks/settings"
import { markTask, TaskInput, updateTask } from "../../../../../lib/tasks/tasks"

type Body = { check_id?: string; done?: boolean; edit?: TaskInput & { cancel?: boolean } }

/** { done, check_id? } — отметка (сотрудник); { edit } — правка или снятие (владелец) */
export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const a = await actorFor(req)
  const b = req.body ?? {}
  try {
    if (b.edit) {
      if (!a.owner) { res.status(403).json({ message: "Задачи меняет владелец" }); return }
      res.json({ task: await updateTask(req.scope, req.params.id, b.edit) })
      return
    }
    res.json({ task: await markTask(req.scope, req.params.id, a, { check_id: b.check_id, done: b.done === true }) })
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
