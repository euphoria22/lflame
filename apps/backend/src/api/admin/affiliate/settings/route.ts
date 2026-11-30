import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { AffiliateSettings, getSettings, saveSettings } from "../../../../lib/affiliate/core"

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.json({ settings: await getSettings(req.scope) })
}

export async function POST(req: MedusaRequest<Partial<AffiliateSettings>>, res: MedusaResponse) {
  res.json({ settings: await saveSettings(req.scope, req.body ?? {}) })
}
