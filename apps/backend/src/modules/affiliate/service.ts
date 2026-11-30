import { MedusaService } from "@medusajs/framework/utils"
import AffiliateClick from "./models/click"
import AffiliateCommission from "./models/commission"
import AffiliatePartner from "./models/partner"
import AffiliatePayout from "./models/payout"

class AffiliateModuleService extends MedusaService({ AffiliatePartner, AffiliateClick, AffiliateCommission, AffiliatePayout }) {}

export default AffiliateModuleService
