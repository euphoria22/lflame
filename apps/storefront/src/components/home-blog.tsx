import Link from "next/link"

import { safePosts, type Post } from "@/lib/blog"
import { routes } from "@/lib/routes"
import { PostCover, PostFeatured, PostMeta, PostRow } from "./post-card"

/**
 * Блок «Блог» на главной: последние статьи из CMS. Нет статей — блока нет.
 * Свежая статья — широкой карточкой (обложка слева, текст справа), следующие две — рядом в ряд.
 * Обложки везде 16:10, без высоких вертикальных карточек: на главной блог не должен занимать весь экран.
 */
export async function HomeBlog() {
  const posts = await safePosts()
  if (!posts.length) return null
  const [first, ...rest] = posts
  return (
    <section className="mt-20 px-4 md:px-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h2 className="text-[20px] tracking-tight md:text-[24px]">Блог</h2>
        {posts.length > 1 && <Link href={routes.blog()} className="pill">Все статьи</Link>}
      </div>
      <PostFeatured post={first} />
      {rest.length === 1 && <div className="mt-8"><PostRow post={rest[0]} /></div>}
      {rest.length > 1 && (
        <>
          {/* На телефоне — компактный список, чтобы блог не растягивался на несколько экранов */}
          <ul className="mt-8 space-y-5 sm:hidden">
            {rest.slice(0, 2).map((p) => <li key={p.id}><PostRow post={p} /></li>)}
          </ul>
          <ul className="mt-8 hidden gap-x-4 gap-y-8 sm:grid sm:grid-cols-2">
            {rest.slice(0, 2).map((p) => <li key={p.id}><Small post={p} /></li>)}
          </ul>
        </>
      )}
    </section>
  )
}

function Small({ post }: { post: Post }) {
  return (
    <Link href={routes.post(post.slug)} className="group block">
      <PostCover post={post} sizes="(min-width: 640px) 50vw, 100vw" />
      <span className="mt-3 block"><PostMeta post={post} /></span>
      <span className="mt-1.5 block text-[17px] leading-snug tracking-tight group-hover:underline group-hover:underline-offset-4">{post.title}</span>
    </Link>
  )
}
