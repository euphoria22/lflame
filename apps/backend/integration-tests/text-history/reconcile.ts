import { ExecArgs } from "@medusajs/framework/types"
import job from "../../src/jobs/product-texts-check"

/** Запуск ночной сверки вручную — для check.mjs */
export default async ({ container }: ExecArgs) => job(container)
