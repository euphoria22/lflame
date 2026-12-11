import { MedusaService } from "@medusajs/framework/utils"
import StaffTask from "./models/task"
import TasksDoc from "./models/doc"

class TasksModuleService extends MedusaService({ StaffTask, TasksDoc }) {
  async getDoc<T>(key: string): Promise<T | null> {
    const [row] = await this.listTasksDocs({ key }, { take: 1 })
    return row ? (row.data as unknown as T) : null
  }

  async putDoc(key: string, data: unknown): Promise<void> {
    const [row] = await this.listTasksDocs({ key }, { take: 1 })
    const json = data as Record<string, unknown>
    if (row) await this.updateTasksDocs({ id: row.id, data: json })
    else await this.createTasksDocs({ key, data: json })
  }
}

export default TasksModuleService
