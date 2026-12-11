import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { actorFor } from "../../../../lib/tasks/settings"
import { addNote, closeNote, freshNotes } from "../../../../lib/tasks/tasks"

/** Заметка следующей смене: { text } — добавить, { close } — «Сделано» */
export async function POST(req: MedusaRequest<{ text?: string; close?: string }>, res: MedusaResponse) {
  const a = await actorFor(req)
  try {
    const list = req.body?.close ? await closeNote(req.scope, a, String(req.body.close)) : await addNote(req.scope, a, String(req.body?.text ?? ""))
    res.json({ notes: freshNotes(list) })
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
