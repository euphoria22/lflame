import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { createDropCdek } from "../../../../../../lib/wholesale/dropship"

/** Дроп-заказ: создать накладную СДЭК от магазина (отправитель — партнёр) */
export async function POST(req: MedusaRequest, res: MedusaResponse) {
  res.json(await createDropCdek(req.scope, (req.params as { id: string }).id))
}
