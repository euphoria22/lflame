import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BRAND_MODULE } from "../modules/brand"
import BrandModuleService from "../modules/brand/service"

/**
 * Русские написания брендов — как их ищут: «кархарт», «стон айленд». Первое показывается на сайте, все — для поиска.
 * Заполняется только пустое поле (поправить можно в админке, раздел «Бренды»). Выполняется один раз при `medusa db:migrate`.
 */
const NAMES_RU: Record<string, string> = {
  "a-cold-wall": "Э Колд Волл, А Колд Волл",
  avavav: "Ававав",
  "alpha-industries": "Альфа Индастриз, Альфа",
  "armani-exchange": "Армани Эксчейндж, Армани",
  "cactus-jack": "Кактус Джек",
  "cp-company": "Си Пи Компани, СП Компани, Си Пи",
  "calvin-klein": "Кельвин Кляйн, Калвин Кляйн, Кельвин Кляин",
  "calvin-klein-jeans": "Кельвин Кляйн Джинс, Калвин Кляйн Джинс",
  carhartt: "Кархарт, Кархартт",
  "carhartt-wip": "Кархарт, Кархартт, Кархарт Вип",
  champion: "Чемпион",
  converse: "Конверс",
  diesel: "Дизель, Диесел",
  dime: "Дайм",
  "dr-martens": "Доктор Мартинс, Мартинсы, Др Мартинс",
  "emporio-armani": "Эмпорио Армани, Армани",
  "fear-of-god-essentials": "Фир оф Год Эссеншиалс, Эссеншиалс",
  "foot-industry": "Фут Индастри",
  "fred-perry": "Фред Перри",
  "fucking-awesome": "Факинг Осом",
  huf: "Хаф",
  "juicy-couture": "Джуси Кутюр",
  lacoste: "Лакост",
  "lauren-ralph-lauren": "Ральф Лорен",
  levis: "Левайс, Левис",
  misbhv: "Мисбихейв, Мисбихэйв",
  msgm: "МСГМ",
  "maison-margiela": "Мейсон Маржела, Маржела",
  market: "Маркет",
  "new-balance": "Нью Баланс",
  nike: "Найк",
  oakley: "Окли",
  "on-running": "Он Раннинг",
  palace: "Палас",
  pleasures: "Плежерс",
  "polo-ralph-lauren": "Поло Ральф Лорен, Ральф Лорен",
  puma: "Пума",
  salomon: "Саломон",
  "stone-island": "Стон Айленд, Стоун Айленд, Стоник",
  stussy: "Стусси, Стасси",
  "the-north-face": "Норт Фейс, Зе Норт Фейс",
  timberland: "Тимберленд, Тимберленды",
  "tommy-hilfiger": "Томми Хилфигер",
  "tommy-jeans": "Томми Джинс",
  "travis-scott": "Трэвис Скотт",
  ugg: "Угги, УГГ",
  undefeated: "Андефитед",
  yeezy: "Изи",
  "yeezy-gap": "Изи Гэп, Изи Гап",
}

export default async function brandNamesRu({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const brands: BrandModuleService = container.resolve(BRAND_MODULE)
  const list = await brands.listBrands({ handle: Object.keys(NAMES_RU) }, { take: 1000 })
  let n = 0
  for (const b of list) {
    if ((b as { name_ru?: string | null }).name_ru) continue
    await brands.updateBrands({ id: b.id, name_ru: NAMES_RU[b.handle] })
    n++
  }
  logger.info(`Бренды: русские названия заполнены у ${n}`)
}
