import Link from "next/link";
import { redirect } from "next/navigation";
import { FileSpreadsheet, Lightbulb, MapPin, MessageSquarePlus, Rocket, Wallet } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import type { BusinessIdea } from "@/types/database";
import { IDEA_STATUS_LABEL } from "@/lib/ideas";

export const metadata = { title: "My Ideas" };

const STATUS_LABEL = IDEA_STATUS_LABEL;

export default async function IdeasPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");
  const { archived } = await searchParams;

  let query = supabase.from("business_ideas").select("*").eq("user_id", user.id).order("updated_at", { ascending: false });
  query = archived ? query.eq("status", "ARCHIVED") : query.neq("status", "ARCHIVED");
  const { data } = await query;
  const ideas = (data ?? []) as BusinessIdea[];

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Ideas</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Business ideas you saved from your chats. When you start one, it becomes a business you can manage here.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ideas.length > 0 && (
            <a href="/api/export/ideas/xlsx" download>
              <Button type="button" variant="outline"><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
            </a>
          )}
          <Link href="/dashboard/chat">
            <Button><MessageSquarePlus className="h-4 w-4" /> Find a new idea</Button>
          </Link>
        </div>
      </div>

      <div className="flex gap-2 text-sm -my-2">
        <Link href="/dashboard/ideas" className={cn("inline-block py-2.5 px-1", !archived ? "font-semibold underline" : "text-muted-foreground hover:underline")}>Active</Link>
        <Link href="/dashboard/ideas?archived=1" className={cn("inline-block py-2.5 px-1", archived ? "font-semibold underline" : "text-muted-foreground hover:underline")}>Archived</Link>
      </div>

      {ideas.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center py-16 text-center gap-4">
            <div className="w-16 h-16 rounded-full bg-yellow-50 flex items-center justify-center">
              <Lightbulb className="h-8 w-8 text-yellow-600" />
            </div>
            <div>
              <p className="font-semibold text-lg">{archived ? "No archived ideas" : "No saved ideas yet"}</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm">
                Chat with BizMind about what you want to start, then press <strong>Save idea</strong> at the top of the chat.
              </p>
            </div>
            {!archived && <Link href="/dashboard/chat"><Button>Start a chat</Button></Link>}
          </CardContent>
        </Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {ideas.map((idea) => {
            const s = STATUS_LABEL[idea.status] ?? STATUS_LABEL.IDEA;
            return (
              <Link key={idea.id} href={`/dashboard/ideas/${idea.id}`}>
                <Card className="h-full hover:shadow-md transition-all group">
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base group-hover:text-primary transition-colors">{idea.title}</CardTitle>
                      <Badge variant={s.variant} className="text-xs shrink-0">
                        {idea.status === "STARTED" && <Rocket className="h-3 w-3 mr-1" />}{s.label}
                      </Badge>
                    </div>
                    {idea.industry_name && <CardDescription className="text-xs">{idea.industry_name}</CardDescription>}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {idea.summary && <p className="text-sm text-muted-foreground line-clamp-3">{idea.summary}</p>}
                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                      {idea.startup_cost_rwf != null && (
                        <span className="flex items-center gap-1"><Wallet className="h-3 w-3" />{formatCurrency(Number(idea.startup_cost_rwf))}</span>
                      )}
                      {idea.location && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{idea.location}</span>}
                      <span>Saved {formatDate(idea.created_at)}</span>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
