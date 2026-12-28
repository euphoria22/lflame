import { authenticate, configureStoreSearch, defineMiddlewares, validateAndTransformBody } from "@medusajs/framework/http"
import { MoyskladSyncBodySchema } from "./admin/moysklad/validators"
import { adminLoginGuard } from "../lib/admin/login-guard"
import { accessGuard } from "../lib/access/guard"
import { textActor } from "../lib/product-texts/actor"
import { replacePayment } from "../lib/payments/replace-payment"
import { staleGuard } from "../lib/product-texts/stale"
import { z } from "@medusajs/framework/zod"

// The product index declares filterable `status` and `sales_channel_ids`, so
// the route narrows it to published products in the key's sales channels.
export default defineMiddlewares({
  routes: [
    {
      // Права сотрудников и журнал действий (ТЗ, п. 9.3)
      matcher: "/admin*",
      middlewares: [accessGuard],
    },
    {
      // История текстов: кто поправил карточку (ТЗ, п. 9.12). На саму правку и на права не влияет
      method: ["POST"],
      matcher: "/admin/products*",
      middlewares: [textActor, staleGuard],
    },
    {
      method: ["POST"],
      matcher: "/admin/product-flags/*",
      middlewares: [textActor, staleGuard],
    },
    {
      // Форма карточки присылает значения, с которыми её открыли (admin/custom-fields/product-text-base.tsx)
      method: ["POST"],
      matcher: "/admin/products/:id",
      additionalDataValidator: { opened_with: z.record(z.string(), z.unknown()).nullish() },
    },
    {
      method: ["POST"],
      matcher: "/admin/bulk",
      middlewares: [textActor],
    },
    {
      // Партия до 500 описаний
      method: ["POST"],
      matcher: "/admin/product-texts/batches",
      bodyParser: { sizeLimit: "4mb" },
    },
    {
      // Вход в админку: лимит попыток с одного адреса и сообщение в Telegram о каждом входе
      method: ["POST"],
      matcher: "/auth/user/emailpass",
      middlewares: [adminLoginGuard],
    },
    {
      // Один заказ — один платёж (ТЗ, п. 4.3)
      method: ["POST"],
      matcher: "/store/payment-collections/:id/payment-sessions",
      middlewares: [replacePayment],
    },
    {
      // Личный кабинет: только вошедший покупатель (токен из входа по коду)
      matcher: "/store/account/me*",
      middlewares: [authenticate("customer", ["bearer", "session"])],
    },
    {
      // Оптовый раздел: только вошедший по коду; доступ к каталогу — после одобрения партнёра
      matcher: "/store/wholesale*",
      middlewares: [authenticate("customer", ["bearer", "session"])],
    },
    {
      // Партнёрская программа: кабинет — только вошедшему по коду
      matcher: "/store/affiliate/*",
      middlewares: [authenticate("customer", ["bearer", "session"])],
    },
    {
      // Отзывы на товары: читать может любой, написать — только вошедший (ТЗ, п. 9.9)
      matcher: "/store/product-reviews",
      middlewares: [authenticate("customer", ["bearer"], { allowUnauthenticated: true })],
    },
    {
      // Скидка уровня: вход не обязателен (без входа — обычные цены)
      matcher: "/store/loyalty/cart",
      middlewares: [authenticate("customer", ["bearer"], { allowUnauthenticated: true })],
    },
    {
      // Уведомления Яндекс Пэй: тело — JWT-строка (application/octet-stream), читаем его сами
      method: ["POST"],
      matcher: "/hooks/yandex-split/v1/webhook",
      bodyParser: false,
    },
    {
      // Отклик на вакансию: резюме (до 10 МБ) приходит в теле запроса в base64
      method: ["POST"],
      matcher: "/store/job-applications",
      bodyParser: { sizeLimit: "15mb" },
    },
    {
      // Акции: таблица распродажи Excel (с фото внутри бывает 10–20 МБ)
      method: ["POST"],
      matcher: "/admin/sale-campaigns*",
      bodyParser: { sizeLimit: "40mb" },
    },
    {
      // Мерчендайзинг: фото отчёта и снимки из 3D приходят в теле запроса (до ~4 МБ)
      method: ["POST"],
      matcher: "/staff/merch/*",
      bodyParser: { sizeLimit: "8mb" },
    },
    {
      // Дропшиппинг: накладная партнёра (PDF или фото до 5 МБ) — при заказе или отдельно
      method: ["POST"],
      matcher: "/store/wholesale/drop/orders*",
      bodyParser: { sizeLimit: "8mb" },
    },
    {
      // Чек об оплате к заявке или дроп-заказу
      method: ["POST"],
      matcher: "/store/wholesale/orders/*/receipt",
      bodyParser: { sizeLimit: "8mb" },
    },
    {
      // Замена чека партнёром
      method: ["PUT"],
      matcher: "/store/wholesale/orders/*/receipt/*",
      bodyParser: { sizeLimit: "8mb" },
    },
    {
      // Чек от магазина к заказу партнёра (админка)
      method: ["POST"],
      matcher: "/admin/wholesale/orders/*/files",
      bodyParser: { sizeLimit: "8mb" },
    },
    {
      method: ["POST"],
      matcher: "/admin/merch/upload",
      bodyParser: { sizeLimit: "8mb" },
    },
    {
      method: ["POST"],
      matcher: "/admin/moysklad/sync",
      middlewares: [validateAndTransformBody(MoyskladSyncBodySchema)],
    },
    {
      method: ['POST'],
      matcher: '/store/search',
      middlewares: [
        configureStoreSearch({
          allowed_indexes: {
            product: true,
          },
        }),
      ],
    },
  ],
})
