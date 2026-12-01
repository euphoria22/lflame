import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { AffiliateSettings, getSettings, saveSettings } from "../../../../lib/affiliate/core"
import { revalidateCatalog } from "../../../../lib/brands/admin"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ settings: await getSettings(req.scope) })
}

export async function POST(req: MedusaRequest<Partial<AffiliateSettings>>, res: MedusaResponse) {
  const settings = await saveSettings(req.scope, req.body ?? {})
  // Ссылка в подвале и страница программы на сайте появляются/пропадают сразу
  await revalidateCatalog(["settings"])
  res.json({ settings })
}
