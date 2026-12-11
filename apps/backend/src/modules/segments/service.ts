import { MedusaService } from "@medusajs/framework/utils"
import SegmentDoc from "./models/doc"

class SegmentsModuleService extends MedusaService({ SegmentDoc }) {
  async getDoc<T>(key: string): Promise<T | null> {
    const [row] = await this.listSegmentDocs({ key }, { take: 1 })
    return row ? (row.data as unknown as T) : null
  }

  async putDoc(key: string, data: unknown): Promise<void> {
    const [row] = await this.listSegmentDocs({ key }, { take: 1 })
    const json = data as Record<string, unknown>
    if (row) await this.updateSegmentDocs({ id: row.id, data: json })
    else await this.createSegmentDocs({ key, data: json })
  }
}

export default SegmentsModuleService
