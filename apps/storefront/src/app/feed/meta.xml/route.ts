import { connection } from "next/server"

import { metaFeed } from "@/lib/feeds"

/** Фид для Meta (Facebook / Instagram, реклама по каталогу): все товары в наличии, ссылки с utm. */
export async function GET() {
  await connection()
  return new Response(await metaFeed(), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=1800" } })
}
