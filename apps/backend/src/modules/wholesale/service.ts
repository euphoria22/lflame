import { MedusaService } from "@medusajs/framework/utils"
import WholesaleConfig from "./models/config"
import WholesaleHidden from "./models/hidden"
import { WholesaleLabel, WholesaleOrder, WholesaleOrderItem } from "./models/order"
import WholesalePartner from "./models/partner"
import WholesalePriceRule from "./models/price-rule"

class WholesaleModuleService extends MedusaService({ WholesalePartner, WholesalePriceRule, WholesaleOrder, WholesaleOrderItem, WholesaleConfig, WholesaleHidden, WholesaleLabel }) {}

export default WholesaleModuleService
