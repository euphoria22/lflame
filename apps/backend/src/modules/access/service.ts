import { MedusaService } from "@medusajs/framework/utils"
import AccessDoc from "./models/doc"
import AuditEntry from "./models/entry"

class AccessModuleService extends MedusaService({ AccessDoc, AuditEntry }) {
  async getDoc<T>(key: string): Promise<T | null> {
    const [row] = await this.listAccessDocs({ key }, { take: 1 })
    return row ? (row.data as unknown as T) : null
  }

  async putDoc(key: string, data: unknown): Promise<void> {
    const [row] = await this.listAccessDocs({ key }, { take: 1 })
    const json = data as Record<string, unknown>
    if (row) await this.updateAccessDocs({ id: row.id, data: json })
    else await this.createAccessDocs({ key, data: json })
  }
}

export default AccessModuleService
