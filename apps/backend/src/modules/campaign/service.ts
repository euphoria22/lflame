import { MedusaService } from "@medusajs/framework/utils"
import { SaleCampaign, SaleCampaignItem } from "./models/campaign"

class CampaignModuleService extends MedusaService({ SaleCampaign, SaleCampaignItem }) {}

export default CampaignModuleService
