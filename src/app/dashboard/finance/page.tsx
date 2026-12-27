import Link from "next/link";
import { Calculator, MessageSquare } from "lucide-react";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Financial Intelligence" };

export default function FinancePage() {
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Financial Intelligence</h1>
        <p className="text-muted-foreground text-sm mt-1">Startup costs, revenue forecasts, break-even, and cash flow analysis.</p>
      </div>
      <Card className="border-dashed border-2">
        <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4">
          <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center">
            <Calculator className="h-8 w-8 text-green-600" />
          </div>
          <div>
            <CardTitle className="text-xl mb-2">Financial Intelligence — Coming in Milestone 4</CardTitle>
            <CardDescription className="max-w-md">
              Deterministic financial calculators with pessimistic, realistic, and optimistic
              scenarios. Never invents data — explains all assumptions clearly.
            </CardDescription>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button disabled variant="outline">Run Financial Forecast (coming soon)</Button>
            <Link href="/dashboard/chat?prompt=Help%20me%20estimate%20the%20startup%20costs%2C%20monthly%20profit%20and%20break-even%20point%20for%20my%20business.">
              <Button><MessageSquare className="h-4 w-4" /> Ask BizMind now</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
