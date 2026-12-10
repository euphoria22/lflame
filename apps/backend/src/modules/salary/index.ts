import { Module } from "@medusajs/framework/utils"
import SalaryModuleService from "./service"

export const SALARY_MODULE = "salary"

export default Module(SALARY_MODULE, {
  service: SalaryModuleService,
})
