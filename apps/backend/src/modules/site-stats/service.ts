import { MedusaService } from "@medusajs/framework/utils"
import { SitePageDaily, SiteProductDaily, SiteSearchDaily } from "./models/daily"
import SiteSession from "./models/session"

class SiteStatsModuleService extends MedusaService({ SiteSession, SitePageDaily, SiteProductDaily, SiteSearchDaily }) {}

export default SiteStatsModuleService
