import { MedusaService } from "@medusajs/framework/utils"
import WholesaleConfig from "./models/config"
import WholesaleHidden from "./models/hidden"
import { WholesaleLabel, WholesaleOrder, WholesaleOrderItem } from "./models/order"
import { WholesaleDeposit, WholesaleMember, WholesaleSettlement } from "./models/ledger"
import WholesalePartner from "./models/partner"
import WholesalePriceRule from "./models/price-rule"
import WholesaleTermsTemplate from "./models/terms"

class WholesaleModuleService extends MedusaService({ WholesalePartner, WholesalePriceRule, WholesaleOrder, WholesaleOrderItem, WholesaleConfig, WholesaleHidden, WholesaleLabel, WholesaleDeposit, WholesaleSettlement, WholesaleMember, WholesaleTermsTemplate }) {}

export default WholesaleModuleService
