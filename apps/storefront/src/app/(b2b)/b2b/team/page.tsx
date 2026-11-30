import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { connection } from "next/server"

import { B2bTeamView } from "@/components/b2b/team"
import { b2bTeam } from "@/lib/b2b"
import { requireB2b } from "../gate"

export const instant = false
export const metadata: Metadata = { title: "Команда" }

export default async function TeamPage() {
  await connection()
  await requireB2b()
  const team = await b2bTeam()
  if (!team) redirect("/")
  return <B2bTeamView team={team} />
}
