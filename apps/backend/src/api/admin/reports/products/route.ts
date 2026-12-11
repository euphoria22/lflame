import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { productReport } from "../../../../lib/reports/products"

/** Отчёты по товару (ТЗ, п. 9.4): ?days=30|90|180|365&refresh=1. Доступ — раздел «Отчёты по товару» */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const q = req.query as Record<string, string>
  const days = [30, 60, 90, 180, 365].includes(Number(q.days)) ? Number(q.days) : 90
  try {
    res.json(await productReport(req.scope, days, q.refresh === "1"))
  } catch (e) {
    res.status(502).json({ message: (e as Error).message })
  }
}
