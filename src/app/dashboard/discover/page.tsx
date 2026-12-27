import { redirect } from "next/navigation";

// Business discovery now happens in the chat. Kept so old links keep working.
export default function DiscoverPage() {
  redirect(`/dashboard/chat?prompt=${encodeURIComponent("Help me find a business idea that fits my budget and skills.")}`);
}
