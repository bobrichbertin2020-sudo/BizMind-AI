import Link from "next/link";
import { Package, MessageSquare } from "lucide-react";
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Inventory" };

export default function InventoryPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Inventory Management</h1>
        <p className="text-muted-foreground text-sm mt-1">Track stock levels, suppliers, and reorder points.</p>
      </div>
      <Card className="border-dashed border-2">
        <CardContent className="flex flex-col items-center justify-center py-16 text-center space-y-4">
          <div className="w-16 h-16 bg-orange-50 rounded-full flex items-center justify-center">
            <Package className="h-8 w-8 text-orange-600" />
          </div>
          <div>
            <CardTitle className="text-xl mb-2">Inventory Management — Coming in Milestone 5</CardTitle>
            <CardDescription className="max-w-md">
              Track stock, know what needs attention, manage suppliers, and get
              simple suggestions for when to reorder.
            </CardDescription>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button disabled variant="outline">Manage Inventory (coming soon)</Button>
            <Link href="/dashboard/chat?prompt=How%20should%20I%20manage%20stock%20for%20my%20business%20so%20I%20don't%20run%20out%20or%20waste%20money%3F">
              <Button><MessageSquare className="h-4 w-4" /> Ask BizMind now</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
