import { Module } from "@medusajs/framework/utils"
import TasksModuleService from "./service"

export const TASKS_MODULE = "tasks"

export default Module(TASKS_MODULE, {
  service: TasksModuleService,
})
