import type { createClient } from "@/lib/supabase/server";
import type { BusinessIdea } from "@/types/database";
import { SECTION_ORDER } from "@/lib/idea-sections";
import { loadIdeaSections, sectionAsText } from "@/lib/idea-workspace";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

const rwf = (n: number) => `${Math.round(n).toLocaleString("en-US")} RWF`;

/**
 * Builds the "what we know about this user" section of the system prompt from
 * their own data (RLS limits every query to what they can access).
 */
export async function buildUserContext(
  supabase: ServerClient,
  userId: string,
  focus: { businessId?: string | null; ideaId?: string | null }
): Promise<string> {
  const parts: string[] = [];

  const [{ data: businesses }, { data: ideas }] = await Promise.all([
    supabase.from("businesses").select("id, name, status, description, employee_count, industries(name), cities(name)")
      .eq("owner_id", userId).order("created_at", { ascending: false }).limit(5),
    supabase.from("business_ideas").select("id, title, status, summary, startup_cost_rwf")
      .eq("user_id", userId).neq("status", "ARCHIVED").order("created_at", { ascending: false }).limit(5),
  ]);

  type BizLite = {
    id: string; name: string; status: string; description: string | null; employee_count: number | null;
    industries: { name: string } | null; cities: { name: string } | null;
  };
  const bizList = (businesses ?? []) as unknown as BizLite[];
  const ideaList = (ideas ?? []) as Pick<BusinessIdea, "id" | "title" | "status" | "summary" | "startup_cost_rwf">[];

  if (bizList.length) {
    parts.push(
      "The user's businesses:\n" +
        bizList.map((b) => `- ${b.name} (${b.industries?.name ?? "general"}, ${b.cities?.name ?? "Rwanda"}, ${b.status})`).join("\n")
    );
  }
  // In a chat about one idea, other ideas are left out so their details never mix
  if (ideaList.length && !focus.ideaId) {
    parts.push(
      "Business ideas the user has saved:\n" +
        ideaList.map((i) => `- ${i.title} [${i.status}]${i.startup_cost_rwf ? `, startup ~${rwf(Number(i.startup_cost_rwf))}` : ""}`).join("\n")
    );
  }

  // Detailed snapshot of the business this chat is about
  const focusBiz = focus.businessId ? bizList.find((b) => b.id === focus.businessId) : null;
  if (focus.businessId && focusBiz) {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const [{ data: tx }, { data: stock }, { count: staff }] = await Promise.all([
      supabase.from("transactions").select("type, amount").eq("business_id", focus.businessId).gte("transaction_date", since),
      supabase.from("inventory_items").select("name, quantity_in_stock, reorder_point")
        .eq("business_id", focus.businessId).eq("is_active", true).limit(200),
      supabase.from("employees").select("id", { count: "exact", head: true })
        .eq("business_id", focus.businessId).eq("is_active", true),
    ]);
    const income = (tx ?? []).filter((t) => t.type === "INCOME").reduce((s, t) => s + Number(t.amount), 0);
    const expense = (tx ?? []).filter((t) => t.type === "EXPENSE").reduce((s, t) => s + Number(t.amount), 0);
    const items = stock ?? [];
    const low = items.filter((i) => Number(i.quantity_in_stock) <= Number(i.reorder_point));

    parts.push(
      [
        `THIS CONVERSATION IS ABOUT THE BUSINESS "${focusBiz.name}".`,
        focusBiz.description ? `Description: ${focusBiz.description}` : null,
        `Last 30 days: income ${rwf(income)}, expenses ${rwf(expense)}, profit ${rwf(income - expense)} (${(tx ?? []).length} transactions recorded).`,
        `Active employees: ${staff ?? 0}.`,
        `Inventory: ${items.length} active items` +
          (low.length ? `; low stock: ${low.slice(0, 10).map((i) => i.name).join(", ")}.` : "; none below reorder point."),
        (tx ?? []).length === 0 ? "No transactions recorded yet — encourage the user to record sales and expenses in Money & Finance." : null,
      ].filter(Boolean).join("\n")
    );
  }

  // Full detail of the idea this chat is about
  if (focus.ideaId) {
    const { data } = await supabase.from("business_ideas").select("*").eq("id", focus.ideaId).maybeSingle();
    const idea = data as BusinessIdea | null;
    if (idea) {
      parts.push(
        [
          `THIS CONVERSATION IS ABOUT THE SAVED IDEA "${idea.title}" (status: ${idea.status}).`,
          idea.summary,
          idea.location ? `Location: ${idea.location}` : null,
          idea.startup_cost_rwf ? `Estimated startup cost: ${rwf(Number(idea.startup_cost_rwf))}` : null,
          idea.target_customers ? `Customers: ${idea.target_customers}` : null,
          idea.revenue_model ? `Revenue model: ${idea.revenue_model}` : null,
          Array.isArray(idea.next_steps) && idea.next_steps.length ? `Planned next steps: ${(idea.next_steps as string[]).join("; ")}` : null,
          "Help the user turn this idea into a real business. When they have started, they can press \"I've started this business\" on the idea page.",
          "Talk only about THIS idea; do not bring in details of the user's other ideas.",
        ].filter(Boolean).join("\n")
      );

      // The idea's own workspace sections (current versions only)
      const sections = await loadIdeaSections(supabase, idea.id);
      const texts = SECTION_ORDER.map((t) => sectionAsText(t, sections[t], 1200)).filter(Boolean);
      if (texts.length) {
        parts.push(
          "This idea's workspace (the user can see these on the idea page; suggest pressing Regenerate there to update a section):\n\n" +
            texts.join("\n\n")
        );
      }
    }
  }

  const today = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "Africa/Kigali" }).format(new Date());
  parts.push(`Today is ${today} (Kigali time).`);

  return parts.length ? `What you know about this user:\n\n${parts.join("\n\n")}` : "";
}
