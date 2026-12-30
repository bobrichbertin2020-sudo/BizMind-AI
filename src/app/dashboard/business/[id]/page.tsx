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
import type { Business, Transaction } from "@/types/database";
import { BusinessActions } from "@/components/business/business-actions";
import { TransactionsPanel, type CategoryOption, type TransactionRow } from "@/components/business/transactions-panel";
import { EmployeesPanel, type EmployeeRow } from "@/components/business/employees-panel";

const STATUS_LABEL: Record<string, string> = { ACTIVE: "Active", INACTIVE: "Archived", PENDING: "Waiting for approval", SUSPENDED: "Suspended" };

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

  const [transactionsResult, allAmounts, employeesResult, categoriesResult, plansResult] = await Promise.all([
    supabase.from("transactions").select("id, amount, type, transaction_date, description, reference, category_id", { count: "exact" })
      .eq("business_id", id).order("transaction_date", { ascending: false }).order("created_at", { ascending: false }).limit(50),
    // Totals over every transaction, not just the ones shown
    supabase.from("transactions").select("amount, type").eq("business_id", id).limit(100000),
    supabase.from("employees").select("id, full_name, position, phone, email, salary, hire_date, is_active")
      .eq("business_id", id).order("is_active", { ascending: false }).order("full_name"),
    supabase.from("expense_categories").select("id, name, applies_to").eq("business_id", id).order("sort_order").order("name"),
    supabase.from("business_plans").select("id").eq("business_id", id).order("updated_at", { ascending: false }).limit(1),
  ]);
  const firstPlan = plansResult.data?.[0]?.id;
  const categories = (categoriesResult.data || []) as CategoryOption[];

  const transactions = (transactionsResult.data || []) as TransactionRow[];
  const transactionCount = transactionsResult.count ?? transactions.length;
  const employees = (employeesResult.data || []) as EmployeeRow[];
  const activeEmployees = employees.filter((e) => e.is_active).length;
  const amounts = (allAmounts.data || []) as Pick<Transaction, "amount" | "type">[];

  const totalIncome = amounts.filter(t => t.type === "INCOME").reduce((s, t) => s + Number(t.amount), 0);
  const totalExpenses = amounts.filter(t => t.type === "EXPENSE").reduce((s, t) => s + Number(t.amount), 0);

  return (
    <div className="max-w-4xl space-y-6">
      {/* Header */}
      <div className="flex items-start gap-4">
        <Link href="/dashboard/business">
          <Button variant="ghost" size="icon" className="mt-1">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-12 h-12 bg-brand-100 rounded-xl flex items-center justify-center text-2xl">
              {business.industries?.icon || "🏢"}
            </div>
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-bold tracking-tight">{business.name}</h1>
              <p className="text-muted-foreground text-sm">
                {business.industries?.name || "General"} · {business.cities?.name || "Rwanda"}
              </p>
            </div>
            <Badge
              variant={business.status === "ACTIVE" ? "success" : "secondary"}
              className="ml-auto"
            >
              {STATUS_LABEL[business.status] ?? business.status}
            </Badge>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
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
            <BusinessActions id={id} name={business.name} status={business.status} isOwner={business.owner_id === user.id} />
          </div>
        </div>
      </div>

      {fromIdea && (
        <Card className="border-green-300 bg-green-50/60 dark:bg-green-950/20">
          <CardContent className="p-4 text-sm">
            🎉 <strong>Congratulations on starting {business.name}!</strong> Record your first sales and expenses in the{" "}
            <strong>Transactions</strong> tab below, add your team in <strong>Employees</strong>, and press <strong>Ask BizMind</strong>{" "}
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
            <p className="text-lg font-bold">{activeEmployees}</p>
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
                  { href: `/dashboard/finance?business=${id}`, label: "Money & Finance: profit, costs, forecast" },
                  { href: `/dashboard/finance?business=${id}#forecast`, label: "Make a forecast" },
                  { href: firstPlan ? `/dashboard/plans/${firstPlan}` : "/dashboard/plans", label: firstPlan ? "Business plan" : "Make a business plan" },
                  { href: `/dashboard/inventory?business=${id}`, label: "Inventory: stock in and out" },
                  { href: `/dashboard/reports?business=${id}`, label: "Monthly report" },
                  { href: `/dashboard/chat?business=${id}`, label: "Ask BizMind for advice" },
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
          <TransactionsPanel businessId={id} rows={transactions} total={transactionCount} categories={categories} />
        </TabsContent>

        <TabsContent value="employees" className="mt-4">
          <EmployeesPanel businessId={id} rows={employees} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
