/** Типы данных каталога: совпадают с ответами /store/catalog/* бэкенда. */
export type Ref = { handle: string; name: string }
/** Бренд товара: name_ru — русские написания через запятую («Стон Айленд, Стоун Айленд»), для поиска по сайту */
export type BrandRef = Ref & { name_ru?: string | null }

export type CatalogItem = {
  id: string
  handle: string
  title: string
  brand: BrandRef | null
  category: Ref | null
  /** Подраздел большого раздела: «Худи» / «Свитшоты», «Футболки» / «Лонгсливы»… — определяется на сервере по названию товара */
  subtype?: { slug: string; name: string } | null
  gender: "men" | "women" | "unisex" | string
  color: string | null
  color_name: string | null
  thumbnail: string | null
  hover_image: string | null
  price: number
  compare_at: number | null
  /** preorder — размер под предзаказ (если предзаказ отмечен не на всю карточку) */
  sizes: { size: string; in_stock: boolean; variant_id?: string; preorder?: boolean }[]
  in_stock: boolean
  /** Предзаказ: вся карточка (все размеры в наличии — под предзаказ) */
  preorder?: boolean
  /** Предзаказ только на часть размеров — их названия; иначе пусто */
  preorder_sizes?: string[]
  /** Ожидаемая дата поступления предзаказа, ГГГГ-ММ-ДД */
  preorder_date?: string | null
  /** Та же дата для разметки и выгрузок: только если предзаказ можно оформить и она не прошла (lib/preorder.ts) */
  preorder_starts?: string | null
  /** Outlet: вещь с небольшим дефектом и его описание */
  outlet?: boolean
  outlet_note?: string | null
  /** Outlet-карточка скопирована с обычной — handle обычной */
  outlet_of?: string | null
  /** Скидка программы лояльности не действует */
  no_loyalty?: boolean
  created_at: string
  /** Последнее изменение карточки (lastmod в карте сайта) */
  updated_at?: string
  /** Путь на старом сайте (для 301) */
  old_path?: string | null
  /** Вычисляется витриной при загрузке каталога */
  is_new?: boolean
  /** Продажи за 30 дней, фото, описание, флажок «Закрепить» */
  sales?: number
  images_count?: number
  has_description?: boolean
  pinned?: boolean
  /** Умная сортировка: балл карточки (считается на сервере ночью и при изменении остатков), модель без цвета, мало показов */
  score?: number
  model?: string
  low_stats?: boolean
  /** Флажок «Новинка» в админке */
  new_manual?: boolean
  /** Пришёл с первой загрузкой каталога — новинкой сам по себе не считается */
  initial_import?: boolean
}

export type CatalogVariant = {
  id: string
  size: string
  sku: string | null
  price: number
  compare_at: number | null
  available: number
  /** Размер под предзаказ */
  preorder?: boolean
  /** Штрихкод производителя (проверенный); внутренние коды магазина сюда не попадают */
  gtin?: string | null
}

export type CatalogProduct = CatalogItem & {
  description: string | null
  images: string[]
  variants: CatalogVariant[]
  brand_description: string | null
  /** Состав, крой, детали — строки «Ключ: значение» */
  specs?: string | null
  /** Свои SEO-заголовок и описание из админки; нет — по шаблону (ТЗ, п. 7.5) */
  seo_title?: string | null
  seo_description?: string | null
  status: "published" | "draft"
  discontinued: boolean
  updated_at: string
}

export type TaxonomyBrand = {
  handle: string
  name: string
  /** Русские написания через запятую, первое — на странице бренда */
  name_ru?: string | null
  country: string | null
  logo_url: string | null
  short_description: string | null
  description: string | null
  seo_title: string | null
  seo_description: string | null
  seo_text: string | null
}

export type TaxonomyCategory = {
  handle: string
  name: string
  description: string | null
  rank: number
  parent_handle: string | null
  seo_title: string | null
  seo_description: string | null
  seo_text: string | null
}

export type Taxonomy = { brands: TaxonomyBrand[]; categories: TaxonomyCategory[] }
