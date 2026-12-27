import { redirect } from "next/navigation";

// The advisor is now the chat. Kept so old links keep working.
export default function AdvisorPage() {
  redirect("/dashboard/chat");
}
