import { Suspense } from "react";
import { LoginForm } from "./login-form";
import { DemoLoginButtons } from "./demo-login-buttons";

export const metadata = { title: "Sign In" };
export const dynamic = "force-dynamic";

export default function LoginPage() {
  const showDemo = process.env.DEMO_LOGIN_ENABLED === "true";
  return (
    <div className="space-y-6">
      <Suspense>
        <LoginForm />
      </Suspense>
      {showDemo && <DemoLoginButtons />}
    </div>
  );
}
