import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { endCampaign } from "../../../../../lib/campaign"

/** Вернуть цены, что были до акции */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.json({ campaign: await endCampaign(req.scope, (req.params as { id: string }).id) })
}
