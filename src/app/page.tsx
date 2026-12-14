import { notFound, redirect } from "next/navigation";

/* Phase 1: the youth app is built in phase 2. In development the start page shows the token page. */
export default function Home() {
  if (process.env.NODE_ENV !== "production") redirect("/dev/tokens");
  notFound();
}
