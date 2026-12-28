"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Industry, City, Business } from "@/types/database";
import type { Database } from "@/types/database";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { atLimit, getPlanUsage, isPlanLimitError } from "@/lib/billing/limits";

const schema = z.object({
  name: z.string().min(2, "Business name must be at least 2 characters"),
  description: z.string().optional(),
  industryId: z.string().optional(),
  cityId: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email("Invalid email").optional().or(z.literal("")),
  website: z.string().url("Invalid URL").optional().or(z.literal("")),
  employeeCount: z.string().optional(),
  foundedDate: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

export default function NewBusinessPage() {
  const router = useRouter();
  const [industries, setIndustries] = useState<Industry[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [limitNote, setLimitNote] = useState<string | null>(null);

  const { register, handleSubmit, setValue, watch, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    const supabase = createClient();
    Promise.all([
      supabase.from("industries").select("*").is("parent_id", null).eq("is_active", true).order("sort_order"),
      supabase.from("cities").select("*").eq("country_code", "RW").eq("is_active", true).order("name"),
    ]).then(([ind, cit]) => {
      setIndustries(ind.data || []);
      setCities(cit.data || []);
    });
    getPlanUsage(supabase).then((p) => {
      if (p && atLimit(p, "businesses")) {
        const n = p.limits.businesses;
        setLimitNote(`Your ${p.planName} plan includes ${n} business profile${n === 1 ? "" : "s"}, and you've used ${n === 1 ? "it" : "them all"}. Upgrade your plan to add another business.`);
      }
    });
  }, []);

  const onSubmit = async (values: FormValues) => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { toast.error("Not authenticated"); return; }

    const { data: insertData, error } = await supabase.from("businesses").insert({
      owner_id: user.id,
      name: values.name,
      description: values.description || null,
      industry_id: values.industryId || null,
      country_code: "RW",
      city_id: values.cityId || null,
      phone: values.phone || null,
      email: values.email || null,
      website: values.website || null,
      employee_count: values.employeeCount ? parseInt(values.employeeCount) : null,
      founded_date: values.foundedDate || null,
      status: "ACTIVE",
    } as Database["public"]["Tables"]["businesses"]["Insert"]).select().single();

    if (error) {
      if (isPlanLimitError(error)) {
        setLimitNote(error.message);
        toast.error(error.message);
        return;
      }
      toast.error("Failed to create business: " + error.message);
      return;
    }

    const newBusiness = insertData as Business;
    toast.success(`${values.name} created successfully!`);
    router.push(`/dashboard/business/${newBusiness.id}`);
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/dashboard/business">
          <Button variant="ghost" size="icon">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Add New Business</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Create a workspace to manage and analyze your business.
          </p>
        </div>
      </div>

      {limitNote && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{limitNote}</span>
            <Link href="/dashboard/subscription" className="shrink-0 font-medium underline underline-offset-4">See plans</Link>
          </AlertDescription>
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Basic Information</CardTitle>
            <CardDescription>Tell us about your business.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="name">Business name *</Label>
              <Input id="name" placeholder="e.g. Kigali Fresh Produce" {...register("name")} />
              {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                placeholder="Brief description of what your business does..."
                rows={3}
                {...register("description")}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Industry</Label>
                <Select onValueChange={(v) => setValue("industryId", v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select industry" />
                  </SelectTrigger>
                  <SelectContent>
                    {industries.map((ind) => (
                      <SelectItem key={ind.id} value={ind.id}>
                        {ind.icon} {ind.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>City / District</Label>
                <Select onValueChange={(v) => setValue("cityId", v)}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select city" />
                  </SelectTrigger>
                  <SelectContent>
                    {cities.map((city) => (
                      <SelectItem key={city.id} value={city.id}>
                        {city.name} {city.district ? `· ${city.district}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Contact & Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="phone">Phone</Label>
                <Input id="phone" type="tel" placeholder="+250 7XX XXX XXX" {...register("phone")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Business email</Label>
                <Input id="email" type="email" placeholder="info@business.rw" {...register("email")} />
                {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="website">Website</Label>
              <Input id="website" type="url" placeholder="https://www.yourbusiness.rw" {...register("website")} />
              {errors.website && <p className="text-xs text-destructive">{errors.website.message}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="employeeCount">Number of employees</Label>
                <Input id="employeeCount" type="number" min="1" placeholder="e.g. 5" {...register("employeeCount")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="foundedDate">Founded date</Label>
                <Input id="foundedDate" type="date" {...register("foundedDate")} />
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex gap-3">
          <Link href="/dashboard/business" className="flex-1">
            <Button type="button" variant="outline" className="w-full">Cancel</Button>
          </Link>
          <Button type="submit" className="flex-1" disabled={isSubmitting || !!limitNote}>
            {isSubmitting ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Creating...</>
            ) : (
              "Create Business"
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
