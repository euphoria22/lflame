import { NextRequest, NextResponse } from "next/server"

import { listingPageExists } from "@/lib/listing-pages"

/** Есть ли у списка такая страница (?path=/men&page=7&…фильтры) — спрашивает proxy.ts, чтобы ответить 404 до начала страницы */
export async function GET(req: NextRequest) {
  const sp = Object.fromEntries(req.nextUrl.searchParams.entries())
  return NextResponse.json({ exists: await listingPageExists(sp.path ?? "", sp) })
}
