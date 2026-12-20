import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { loadHiringNotify, privateChats, setHiringNotify } from "../../../../lib/hiring/hiring"

/** Кому в Telegram приходят отклики: текущий получатель и личные чаты с ботом */
export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  res.json({ notify: await loadHiringNotify(), chats: await privateChats(), bot: !!process.env.TELEGRAM_BOT_TOKEN })
}

export async function POST(req: MedusaRequest<{ chat_id?: string | null }>, res: MedusaResponse) {
  try {
    res.json({ notify: await setHiringNotify(req.body?.chat_id ? String(req.body.chat_id) : null) })
  } catch (e) {
    res.status(400).json({ message: (e as Error).message })
  }
}
