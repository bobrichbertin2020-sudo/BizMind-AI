import Link from "next/link";
import { BarChart3, MessageSquare } from "lucide-react";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Business Reports</h1>
        <p className="text-muted-foreground text-sm mt-1">Performance monitoring and financial summaries.</p>
      </div>
      <Card className="border-dashed border-2">
        <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4">
          <div className="w-16 h-16 bg-indigo-50 rounded-full flex items-center justify-center">
            <BarChart3 className="h-8 w-8 text-indigo-600" />
          </div>
          <div>
            <CardTitle className="text-xl mb-2">Reports & Analytics — Coming in Milestone 5</CardTitle>
            <CardDescription className="max-w-md">
              Review revenue trends, spending, profit margins, stock reports,
              and the changes that need your attention.
            </CardDescription>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button disabled variant="outline">View Reports (coming soon)</Button>
            <Link href="/dashboard/chat?prompt=Help%20me%20understand%20how%20my%20business%20is%20performing%20and%20what%20I%20should%20improve.">
              <Button><MessageSquare className="h-4 w-4" /> Ask BizMind now</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
