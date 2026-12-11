import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Navigate } from "react-router-dom"

/** «Продажа на сайте» объединена с «Массовой правкой» (ТЗ, п. 9.8): старые ссылки и закладки ведут туда */
const SiteProductsRedirect = () => <Navigate to="/bulk" replace />

export const config = defineRouteConfig({})

export default SiteProductsRedirect
