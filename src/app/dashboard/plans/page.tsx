import Link from "next/link";
import { FileText, MessageSquare } from "lucide-react";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Business Plans" };

export default function PlansPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Business Plans</h1>
        <p className="text-muted-foreground text-sm mt-1">Turn your idea into clear goals, costs, and next steps.</p>
      </div>
      <Card className="border-dashed border-2">
        <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4">
          <div className="w-16 h-16 bg-purple-50 rounded-full flex items-center justify-center">
            <FileText className="h-8 w-8 text-purple-600" />
          </div>
          <div>
            <CardTitle className="text-xl mb-2">Business plan builder is on the way</CardTitle>
            <CardDescription className="max-w-md">
              Create a practical plan with an overview, market research, financial forecasts,
              a timeline, and a document you can share.
            </CardDescription>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button disabled variant="outline">Create Business Plan (coming soon)</Button>
            <Link href="/dashboard/chat?prompt=Help%20me%20write%20a%20simple%20business%20plan%20for%20my%20idea.">
              <Button><MessageSquare className="h-4 w-4" /> Ask BizMind now</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
