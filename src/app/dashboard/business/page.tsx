import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Plus, Store, MapPin, Users, Calendar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import type { Business } from "@/types/database";

export const metadata = { title: "My Businesses" };

type BusinessWithRelations = Business & {
  industries: { name: string; icon: string | null } | null;
  cities: { name: string; district: string | null } | null;
};

export default async function BusinessesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data } = await supabase
    .from("businesses")
    .select("*, industries(name, icon), cities(name, district)")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false });

  const businesses = (data || []) as BusinessWithRelations[];

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Businesses</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Keep your business details, team, and operations in one place.
          </p>
        </div>
        <Link href="/dashboard/business/new">
          <Button>
            <Plus className="h-4 w-4" />
            Add Business
          </Button>
        </Link>
      </div>

      {businesses.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4">
            <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center">
              <Store className="h-8 w-8 text-muted-foreground/50" />
            </div>
            <div>
              <p className="font-semibold text-lg">No businesses yet</p>
              <p className="text-sm text-muted-foreground mt-2 max-w-sm">
                Add your first business to track performance and keep daily work organized.
              </p>
            </div>
            <div className="flex gap-3">
              <Link href="/dashboard/discover">
                <Button variant="outline">Discover an idea first</Button>
              </Link>
              <Link href="/dashboard/business/new">
                <Button>
                  <Plus className="h-4 w-4" />
                  Add Business
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {businesses.map((biz) => (
            <Link key={biz.id} href={`/dashboard/business/${biz.id}`}>
              <Card className="h-full hover:shadow-md transition-all cursor-pointer group">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-10 h-10 bg-brand-100 rounded-lg flex items-center justify-center text-xl">
                        {biz.industries?.icon || "🏢"}
                      </div>
                      <div>
                        <CardTitle className="text-base group-hover:text-primary transition-colors">
                          {biz.name}
                        </CardTitle>
                        <CardDescription className="text-xs">
                          {biz.industries?.name || "General"}
                        </CardDescription>
                      </div>
                    </div>
                    <Badge
                      variant={biz.status === "ACTIVE" ? "success" : biz.status === "PENDING" ? "warning" : "secondary"}
                      className="text-xs shrink-0"
                    >
                      {({ ACTIVE: "Active", INACTIVE: "Archived", PENDING: "Waiting for approval", SUSPENDED: "Suspended" } as Record<string, string>)[biz.status] ?? biz.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  {biz.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2">{biz.description}</p>
                  )}
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground pt-1">
                    {biz.cities?.name && (
                      <span className="flex items-center gap-1">
                        <MapPin className="h-3 w-3" />
                        {biz.cities.name}
                      </span>
                    )}
                    {biz.employee_count && (
                      <span className="flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {biz.employee_count} employees
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {formatDate(biz.created_at)}
                    </span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}

          <Link href="/dashboard/business/new">
            <Card className="h-full border-dashed hover:border-primary/50 hover:bg-primary/5 transition-all cursor-pointer group flex items-center justify-center min-h-[180px]">
              <CardContent className="flex flex-col items-center gap-2 text-muted-foreground group-hover:text-primary">
                <Plus className="h-8 w-8" />
                <span className="text-sm font-medium">Add Business</span>
              </CardContent>
            </Card>
          </Link>
        </div>
      )}
    </div>
  );
}
