import Link from "next/link"

import { postDate, type Post } from "@/lib/blog"
import { routes } from "@/lib/routes"
import { FadeImage } from "./fade-image"
import { ArrowIcon } from "./icons"

/** Карточка статьи: крупная обложка, рубрика, заголовок, дата. */
export function PostCard({ post, large = false, priority = false }: { post: Post; large?: boolean; priority?: boolean }) {
  return (
    <Link href={routes.post(post.slug)} className="group block">
      <span className="relative block aspect-[16/10] overflow-hidden rounded-[22px] bg-surface">
        {post.cover && (
          <FadeImage src={post.cover.url} alt={post.cover.alt || post.title} fill priority={priority}
            sizes={large ? "(min-width: 768px) 66vw, 100vw" : "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"}
            className="object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
        )}
      </span>
      <span className="mt-3 flex items-center gap-2 text-[12px] text-muted">
        {post.category && <span className="eyebrow text-foreground">{post.category.name}</span>}
        {post.publishedAt && <span>{postDate(post.publishedAt)}</span>}
      </span>
      <span className={`mt-1.5 block leading-snug tracking-tight group-hover:underline group-hover:underline-offset-4 ${large ? "text-[22px] md:text-[30px]" : "text-[17px]"}`}>{post.title}</span>
      {large && post.excerpt && <span className="mt-2 block max-w-2xl text-[14px] leading-relaxed text-muted">{post.excerpt}</span>}
    </Link>
  )
}

export function PostCover({ post, sizes, priority = false }: { post: Post; sizes: string; priority?: boolean }) {
  return (
    <span className="relative block aspect-[16/10] overflow-hidden rounded-[22px] bg-surface">
      {post.cover && (
        <FadeImage src={post.cover.url} alt={post.cover.alt || post.title} fill sizes={sizes} priority={priority}
          className="object-cover transition-transform duration-700 group-hover:scale-[1.03]" />
      )}
    </span>
  )
}

export function PostMeta({ post }: { post: Post }) {
  return (
    <span className="flex items-center gap-2 text-[12px] text-muted">
      {post.category && <span className="eyebrow text-foreground">{post.category.name}</span>}
      {post.publishedAt && <span>{postDate(post.publishedAt)}</span>}
    </span>
  )
}

/** Свежая статья крупно: обложка 16:10 слева, текст и кнопка «Читать» справа (на телефоне — друг под другом). */
export function PostFeatured({ post, priority = false }: { post: Post; priority?: boolean }) {
  return (
    <Link href={routes.post(post.slug)} className="group grid items-center gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:gap-12">
      <PostCover post={post} sizes="(min-width: 768px) 55vw, 100vw" priority={priority} />
      <span className="block">
        <PostMeta post={post} />
        <span className="mt-2 block text-[24px] leading-tight tracking-tight md:text-[36px]">{post.title}</span>
        {post.excerpt && <span className="mt-3 block max-w-xl text-[14px] leading-relaxed text-muted md:text-[15px]">{post.excerpt}</span>}
        <span className="mt-6 inline-flex h-[46px] items-center gap-2 rounded-full bg-foreground px-6 text-[14px] text-background transition-opacity group-hover:opacity-85">
          Читать <ArrowIcon className="size-4" />
        </span>
      </span>
    </Link>
  )
}

/** Компактная строка: маленькая обложка слева, текст справа. Для одной статьи под крупной и для списка на телефоне. */
export function PostRow({ post }: { post: Post }) {
  return (
    <Link href={routes.post(post.slug)} className="group flex items-center gap-4 md:gap-6">
      <span className="w-[42%] max-w-[320px] shrink-0"><PostCover post={post} sizes="(min-width: 768px) 320px, 42vw" /></span>
      <span className="min-w-0">
        <PostMeta post={post} />
        <span className="mt-1.5 block text-[15px] leading-snug tracking-tight group-hover:underline group-hover:underline-offset-4 md:text-[20px]">{post.title}</span>
        {post.excerpt && <span className="mt-2 hidden max-w-xl text-[14px] leading-relaxed text-muted md:block">{post.excerpt}</span>}
      </span>
    </Link>
  )
}

/** Сетка карточек: число колонок под количество, чтобы последний ряд не оставался с одной карточкой */
export function postGridCols(n: number) {
  return n === 2 || n === 4 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"
}
