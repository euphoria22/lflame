"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { useEffect } from "react"

import { statPage, statSearch } from "@/lib/site-stats"

/** Просмотр страницы — при каждом переходе (и без перезагрузки). Поиск по сайту — запрос из адреса /search?q= */
export function SiteStats() {
  const path = usePathname()
  const search = useSearchParams()
  const q = path === "/search" ? search.get("q")?.trim() : ""
  useEffect(() => { statPage(path) }, [path])
  useEffect(() => { if (q) statSearch(q) }, [q])
  return null
}
