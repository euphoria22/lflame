import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { useNavFilter } from "../lib/tabbed"

/**
 * После входа Medusa открывает «Заказы». Первый раз за сеанс браузера переводим на «Главную» (ТЗ, п. 9.2);
 * дальше «Заказы» открываются как обычно.
 */
const KEY = "home-landed"

const OrderListHome = () => {
  useNavFilter()
  const navigate = useNavigate()
  useEffect(() => {
    let seen = true
    try {
      seen = sessionStorage.getItem(KEY) === "1"
      sessionStorage.setItem(KEY, "1")
    } catch { /* без хранилища — не переводим */ }
    if (!seen) navigate("/home", { replace: true })
  }, [navigate])
  return null
}

export const config = defineWidgetConfig({ zone: "order.list.before" })

export default OrderListHome
