import { MedusaService } from "@medusajs/framework/utils"
import ProductReview from "./models/review"

class ProductReviewsModuleService extends MedusaService({ ProductReview }) {}

export default ProductReviewsModuleService
