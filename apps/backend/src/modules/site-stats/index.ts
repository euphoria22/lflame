import { Module } from "@medusajs/framework/utils"
import SiteStatsModuleService from "./service"

export const SITE_STATS_MODULE = "site_stats"

export default Module(SITE_STATS_MODULE, {
  service: SiteStatsModuleService,
})
