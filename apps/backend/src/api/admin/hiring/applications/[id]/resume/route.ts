import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { getResume } from "../../../../../../lib/hiring/hiring"

/** Скачать резюме кандидата. ?view=1 — открыть в браузере (PDF, фото) */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  try {
    const f = await getResume(req.scope, req.params.id)
    const inline = req.query.view === "1" && /^(application\/pdf|image\/)/.test(f.mime)
    res.setHeader("Content-Type", f.mime)
    res.setHeader("Content-Length", String(f.data.length))
    res.setHeader("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="resume"; filename*=UTF-8''${encodeURIComponent(f.name)}`)
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Cache-Control", "private, no-store")
    res.send(f.data)
  } catch (e) {
    res.status(e instanceof MedusaError && e.type === MedusaError.Types.NOT_FOUND ? 404 : 400).json({ message: (e as Error).message })
  }
}
