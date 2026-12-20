import { Module } from "@medusajs/framework/utils"
import HiringModuleService from "./service"

export const HIRING_MODULE = "hiring"

export default Module(HIRING_MODULE, {
  service: HiringModuleService,
})
