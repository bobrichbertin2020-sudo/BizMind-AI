import Link from "next/link";
import { TrendingUp, MessageSquare } from "lucide-react";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Explore Markets" };

export default function MarketPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Explore Markets</h1>
        <p className="text-muted-foreground text-sm mt-1">Understand customer demand and competition in Rwanda.</p>
      </div>
      <Card className="border-dashed border-2">
        <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4">
          <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center">
            <TrendingUp className="h-8 w-8 text-blue-600" />
          </div>
          <div>
            <CardTitle className="text-xl mb-2">Market reports are on the way</CardTitle>
            <CardDescription className="max-w-md">
              Soon you’ll be able to review market size, competitors, prices,
              and economic trends before making a decision.
            </CardDescription>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button disabled variant="outline">Start Research (coming soon)</Button>
            <Link href="/dashboard/chat?prompt=What%20are%20the%20best%20market%20opportunities%20in%20Rwanda%20for%20my%20type%20of%20business%3F">
              <Button><MessageSquare className="h-4 w-4" /> Ask BizMind now</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
