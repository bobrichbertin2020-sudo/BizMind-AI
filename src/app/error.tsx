"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-6">
      <div className="max-w-md text-center space-y-4">
        <div className="w-16 h-16 mx-auto rounded-full bg-destructive/10 flex items-center justify-center">
          <AlertTriangle className="h-8 w-8 text-destructive" />
        </div>
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">
          Sorry — this page hit an unexpected problem. You can try again, or go back home.
        </p>
        {error.digest && <p className="text-xs text-muted-foreground font-mono">Error ID: {error.digest}</p>}
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Button variant="outline" onClick={reset}><RotateCcw className="h-4 w-4" /> Try again</Button>
          <Link href="/dashboard/chat"><Button><Home className="h-4 w-4" /> Go home</Button></Link>
        </div>
      </div>
    </div>
  );
}
