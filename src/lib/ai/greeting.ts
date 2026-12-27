/** Greeting shown as the assistant's first message in a new chat. */
export function buildGreeting(fullName: string | null, focus?: { businessName?: string; ideaTitle?: string }): string {
  const first = fullName?.trim().split(/\s+/)[0];
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Africa/Kigali" }).format(new Date())
  );
  const timeOfDay = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const name = first ? `, ${first}` : "";

  if (focus?.businessName) {
    return `${timeOfDay}${name}! 👋 Let's talk about **${focus.businessName}**.\n\nI can see your recent sales, expenses, stock and team. What would you like help with today — growing sales, cutting costs, managing stock, or something else?`;
  }
  if (focus?.ideaTitle) {
    return `${timeOfDay}${name}! 👋 Let's keep working on your idea **${focus.ideaTitle}**.\n\nWould you like to build a step-by-step launch plan, check the costs again, or figure out how to find your first customers?`;
  }
  return `Muraho${name}! 👋 ${timeOfDay} — I'm **BizMind**, your business advisor.\n\nHow can I help you today? I can help you **find a business idea** that fits your budget and skills, check if an idea will make money, or help you **run a business** you already have.`;
}

export const STARTER_PROMPTS = [
  { label: "Find a business idea", prompt: "Help me find a business idea that fits my budget and skills." },
  { label: "I have 500,000 RWF", prompt: "I have about 500,000 RWF to start a business in Kigali. What can I do?" },
  { label: "Check my idea", prompt: "I have a business idea and I want to know if it can make money." },
  { label: "Grow my business", prompt: "I already run a small business. How can I increase my sales?" },
];
