import { MedusaService } from "@medusajs/framework/utils"
import ProductTextBatch from "./models/batch"
import ProductTextBatchItem from "./models/batch-item"
import ProductTextDraft from "./models/draft"
import ProductTextReview from "./models/review"
import ProductTextVersion from "./models/version"

/** История текстов товара (ТЗ, п. 9.12). Запись и откат — lib/product-texts: там нужна одна операция базы на товар и историю */
class ProductTextsModuleService extends MedusaService({ ProductTextVersion, ProductTextBatch, ProductTextBatchItem, ProductTextReview, ProductTextDraft }) {}

export default ProductTextsModuleService
