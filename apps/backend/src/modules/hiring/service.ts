import { MedusaService } from "@medusajs/framework/utils"
import JobApplication from "./models/application"
import JobResume from "./models/resume"

class HiringModuleService extends MedusaService({ JobApplication, JobResume }) {}

export default HiringModuleService
