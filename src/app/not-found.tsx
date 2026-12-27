import Link from "next/link";
import { Compass, Home, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        <div className="w-16 h-16 mx-auto rounded-full bg-muted flex items-center justify-center">
          <Compass className="h-8 w-8 text-muted-foreground" />
        </div>
        <h1 className="text-2xl font-bold">Page not found</h1>
        <p className="text-sm text-muted-foreground">
          The page you&apos;re looking for doesn&apos;t exist or has moved.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link href="/"><Button variant="outline"><Home className="h-4 w-4" /> Home page</Button></Link>
          <Link href="/dashboard/chat"><Button><MessageSquare className="h-4 w-4" /> Chat with BizMind</Button></Link>
        </div>
      </div>
    </div>
  );
}
