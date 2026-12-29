import { notFound } from "next/navigation";
import { Studio } from "@/game/Studio";

/** Development only: one car under plain light, for judging its shape. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Studio />;
}
