import { Module } from "@medusajs/framework/utils"
import ProductTextsModuleService from "./service"

export const PRODUCT_TEXTS_MODULE = "product_texts"

export default Module(PRODUCT_TEXTS_MODULE, { service: ProductTextsModuleService })
