import { MedusaService } from "@medusajs/framework/utils"
import SalaryDoc from "./models/doc"

class SalaryModuleService extends MedusaService({ SalaryDoc }) {
  async getDoc<T>(key: string): Promise<T | null> {
    const [row] = await this.listSalaryDocs({ key }, { take: 1 })
    return row ? (row.data as unknown as T) : null
  }

  async putDoc(key: string, data: unknown): Promise<void> {
    const [row] = await this.listSalaryDocs({ key }, { take: 1 })
    const json = data as Record<string, unknown>
    if (row) await this.updateSalaryDocs({ id: row.id, data: json })
    else await this.createSalaryDocs({ key, data: json })
  }
}

export default SalaryModuleService
