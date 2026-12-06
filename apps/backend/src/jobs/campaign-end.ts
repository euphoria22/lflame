import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { applyCampaign, campaigns, endCampaign, repairCampaign } from "../lib/campaign"

/** Раз в час: запланированная — поставить цены в дату начала (или докрутить прерванный запуск); идущая — проверить цены, в дату окончания вернуть */
export default async function campaignScheduleJob(container: MedusaContainer) {
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const list = await campaigns(container).listSaleCampaigns({ status: ["scheduled", "active"] }, { take: 10 })
  const now = Date.now()
  for (const c of list) {
    if (c.status === "scheduled" && c.starts_at && new Date(c.starts_at).getTime() <= now) {
      await applyCampaign(container, c.id).catch((e) => log.error(`Акция «${c.name}»: цены не поставились: ${(e as Error).message}`))
    } else if (c.status === "active" && ((c.ends_at && new Date(c.ends_at).getTime() <= now) || (c.stats as { ending?: boolean } | null)?.ending)) {
      await endCampaign(container, c.id, "по дате окончания").catch((e) => log.error(`Акция «${c.name}»: цены не вернулись: ${(e as Error).message}`))
    } else if (c.status === "active") {
      // Все размеры с ценой акции? (запуск мог прерваться перезапуском сервера)
      const n = await repairCampaign(container, c.id).catch(() => 0)
      if (n) log.info(`Акция «${c.name}»: дописаны цены у ${n} размеров`)
    }
  }
}

export const config = { name: "campaign-schedule", schedule: "2 * * * *" }
