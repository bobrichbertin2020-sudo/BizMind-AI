import { createClient } from "@/lib/supabase/server";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, MapPin, Phone, Mail, Globe, Calendar, Users, Edit, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import { formatDate, formatCurrency } from "@/lib/utils";
import type { Business, Transaction, Employee } from "@/types/database";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}

type BusinessWithRelations = Business & {
  industries: { name: string; icon: string | null; description: string | null } | null;
  cities: { name: string; district: string | null } | null;
};

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("businesses").select("name").eq("id", id).single();
  const biz = data as { name: string } | null;
  return { title: biz?.name || "Business" };
}

export default async function BusinessDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const fromIdea = (await searchParams).from === "idea";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/login");

  const { data: bizData } = await supabase
    .from("businesses")
    .select("*, industries(name, icon, description), cities(name, district)")
    .eq("id", id)
    .single();

  if (!bizData) notFound();
  const business = bizData as BusinessWithRelations;

  const [transactionsResult, employeesResult] = await Promise.all([
    supabase.from("transactions").select("amount, type, transaction_date, description").eq("business_id", id).order("transaction_date", { ascending: false }).limit(10),
    supabase.from("employees").select("id, full_name, position, is_active").eq("business_id", id).eq("is_active", true),
  ]);

  const transactions = (transactionsResult.data || []) as Pick<Transaction, "amount" | "type" | "transaction_date" | "description">[];
  const employees = (employeesResult.data || []) as Pick<Employee, "id" | "full_name" | "position" | "is_active">[];

  const totalIncome = transactions.filter(t => t.type === "INCOME").reduce((s, t) => s + Number(t.amount), 0);
  const totalExpenses = transactions.filter(t => t.type === "EXPENSE").reduce((s, t) => s + Number(t.amount), 0);

  return (
    <div className="max-w-4xl space-y-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <Link href="/dashboard/business">
          <Button variant="ghost" size="icon" className="mt-1">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-brand-100 rounded-xl flex items-center justify-center text-2xl">
              {business.industries?.icon || "🏢"}
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{business.name}</h1>
              <p className="text-muted-foreground text-sm">
                {business.industries?.name || "General"} · {business.cities?.name || "Rwanda"}
              </p>
            </div>
            <Badge
              variant={business.status === "ACTIVE" ? "success" : "secondary"}
              className="ml-auto"
            >
              {business.status}
            </Badge>
          </div>
        </div>
        <div className="flex gap-2">
          <Link href={`/dashboard/chat?business=${id}`}>
            <Button size="sm">
              <MessageSquare className="h-4 w-4" />
              Ask BizMind
            </Button>
          </Link>
          <Link href={`/dashboard/business/${id}/edit`}>
            <Button variant="outline" size="sm">
              <Edit className="h-4 w-4" />
              Edit
            </Button>
          </Link>
        </div>
      </div>

      {fromIdea && (
        <Card className="border-green-300 bg-green-50/60 dark:bg-green-950/20">
          <CardContent className="p-4 text-sm">
            🎉 <strong>Congratulations on starting {business.name}!</strong> Record your first sales and expenses in{" "}
            <Link href="/dashboard/finance" className="underline">Money &amp; Finance</Link>, add stock in{" "}
            <Link href="/dashboard/inventory" className="underline">Inventory</Link>, and press <strong>Ask BizMind</strong>{" "}
            any time for advice based on your numbers.
          </CardContent>
        </Card>
      )}

      {/* Quick stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total Income</p>
            <p className="text-lg font-bold text-green-600">{formatCurrency(totalIncome)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Total Expenses</p>
            <p className="text-lg font-bold text-red-600">{formatCurrency(totalExpenses)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Net Profit</p>
            <p className={`text-lg font-bold ${totalIncome - totalExpenses >= 0 ? "text-green-600" : "text-red-600"}`}>
              {formatCurrency(totalIncome - totalExpenses)}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Employees</p>
            <p className="text-lg font-bold">{employees.length}</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="transactions">Transactions</TabsTrigger>
          <TabsTrigger value="employees">Employees</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <Card>
              <CardHeader><CardTitle className="text-sm">Business Details</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {business.description && (
                  <p className="text-muted-foreground">{business.description}</p>
                )}
                <Separator />
                <dl className="space-y-2">
                  {business.cities && (
                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-muted-foreground" />
                      <dd>{business.cities.name}{business.cities.district ? `, ${business.cities.district}` : ""}</dd>
                    </div>
                  )}
                  {business.phone && (
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4 text-muted-foreground" />
                      <dd>{business.phone}</dd>
                    </div>
                  )}
                  {business.email && (
                    <div className="flex items-center gap-2">
                      <Mail className="h-4 w-4 text-muted-foreground" />
                      <dd>{business.email}</dd>
                    </div>
                  )}
                  {business.website && (
                    <div className="flex items-center gap-2">
                      <Globe className="h-4 w-4 text-muted-foreground" />
                      <dd>
                        <a href={business.website} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                          {business.website}
                        </a>
                      </dd>
                    </div>
                  )}
                  {business.founded_date && (
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-muted-foreground" />
                      <dd>Founded {formatDate(business.founded_date)}</dd>
                    </div>
                  )}
                  {business.employee_count && (
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-muted-foreground" />
                      <dd>{business.employee_count} employees</dd>
                    </div>
                  )}
                </dl>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-sm">Quick Actions</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {[
                  { href: `/dashboard/business/${id}/transactions/new`, label: "Record Transaction" },
                  { href: `/dashboard/plans/new?businessId=${id}`, label: "Create Business Plan" },
                  { href: `/dashboard/finance?businessId=${id}`, label: "Run Financial Forecast" },
                  { href: `/dashboard/advisor?businessId=${id}`, label: "Ask AI Advisor" },
                ].map((action) => (
                  <Link key={action.href} href={action.href}>
                    <Button variant="outline" size="sm" className="w-full justify-start">
                      {action.label}
                    </Button>
                  </Link>
                ))}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="transactions" className="mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-sm">Recent Transactions</CardTitle>
              <Link href={`/dashboard/business/${id}/transactions/new`}>
                <Button size="sm">Add Transaction</Button>
              </Link>
            </CardHeader>
            <CardContent>
              {transactions.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">No transactions recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {transactions.map((t, i) => (
                    <div key={i} className="flex items-center justify-between py-2 border-b last:border-0">
                      <div>
                        <p className="text-sm font-medium">{t.description || t.type.toLowerCase()}</p>
                        <p className="text-xs text-muted-foreground">{formatDate(t.transaction_date)}</p>
                      </div>
                      <span className={`text-sm font-semibold ${t.type === "INCOME" ? "text-green-600" : "text-red-600"}`}>
                        {t.type === "INCOME" ? "+" : "-"}{formatCurrency(Number(t.amount))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="employees" className="mt-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-sm">Team Members</CardTitle>
              <Link href={`/dashboard/business/${id}/employees/new`}>
                <Button size="sm">Add Employee</Button>
              </Link>
            </CardHeader>
            <CardContent>
              {employees.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">No employees added yet.</p>
              ) : (
                <div className="space-y-2">
                  {employees.map((emp) => (
                    <div key={emp.id} className="flex items-center gap-3 py-2 border-b last:border-0">
                      <div className="w-8 h-8 bg-brand-100 rounded-full flex items-center justify-center text-xs font-semibold text-brand-700">
                        {emp.full_name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-medium">{emp.full_name}</p>
                        <p className="text-xs text-muted-foreground">{emp.position || "Staff"}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
