"use client"

import "leaflet/dist/leaflet.css"

import type { Map as LMap } from "leaflet"
import { useEffect, useRef } from "react"

/**
 * Карта магазина на странице «О магазине»: серая подложка OpenStreetMap — как у карты пунктов выдачи
 * (ключи не нужны), одна точка — магазин. На телефоне карта не перетаскивается пальцем,
 * чтобы не мешать прокрутке страницы.
 */
const TILES = process.env.NEXT_PUBLIC_MAP_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
const ATTRIBUTION = process.env.NEXT_PUBLIC_MAP_ATTRIBUTION || "© участники OpenStreetMap"

export function StoreMap({ lat, lon, label }: { lat: number; lon: number; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<LMap | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const L = await import("leaflet")
      if (cancelled || !box.current || map.current) return
      const touch = window.matchMedia("(pointer: coarse)").matches
      // Точка — чуть правее центра: слева на компьютере лежит карточка с адресом
      const wide = box.current.clientWidth >= 768
      map.current = L.map(box.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false, dragging: !touch })
        .setView([lat, wide ? lon - 0.006 : lon], 15)
      if (!touch) L.control.zoom({ position: "topright" }).addTo(map.current)
      L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map.current)
      map.current.attributionControl.setPrefix(false)
      map.current.on("click", () => map.current?.scrollWheelZoom.enable())
      map.current.on("mouseout", () => map.current?.scrollWheelZoom.disable())
      L.marker([lat, lon], {
        icon: L.divIcon({ className: "", html: `<span class="store-pin"><i></i><b>${label}</b></span>`, iconSize: [0, 0], iconAnchor: [0, 0] }),
        title: label, keyboard: false,
      }).addTo(map.current)
    })()
    return () => {
      cancelled = true
      map.current?.remove()
      map.current = null
    }
  }, [lat, lon, label])

  return <div ref={box} className="store-map absolute inset-0" aria-label={`Карта: ${label}`} role="img" />
}
