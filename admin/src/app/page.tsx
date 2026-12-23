import { redirect } from "next/navigation";
import { homePath, requireUser } from "../lib/auth";

/** Начальная страница у каждого своя. */
export default async function HomePage() {
  redirect(homePath(await requireUser()));
}
