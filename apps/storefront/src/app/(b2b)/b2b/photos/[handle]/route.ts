import { b2bProduct } from "@/lib/b2b"
import { zip } from "@/lib/zip"

/** Все фото товара одним архивом — для ручной загрузки на площадку партнёра. Только для вошедших партнёров */
export async function GET(_req: Request, { params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params
  const d = await b2bProduct(handle)
  if (!d) return new Response("Нет доступа", { status: 403 })
  const p = d.product
  const files: { name: string; data: Uint8Array }[] = []
  for (const [i, url] of p.images.entries()) {
    const res = await fetch(url).catch(() => null)
    if (!res?.ok) continue
    const ext = (res.headers.get("content-type") ?? "").includes("png") ? "png" : (res.headers.get("content-type") ?? "").includes("webp") ? "webp" : "jpg"
    files.push({ name: `${handle}-${String(i + 1).padStart(2, "0")}.${ext}`, data: new Uint8Array(await res.arrayBuffer()) })
  }
  if (!files.length) return new Response("Фото не найдены", { status: 404 })
  return new Response(Buffer.from(zip(files)), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${handle}-foto.zip"`, "Cache-Control": "private, no-store" },
  })
}
