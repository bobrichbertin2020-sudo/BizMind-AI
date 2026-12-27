"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Business, City, Industry } from "@/types/database";

const schema = z.object({
  name: z.string().min(2, "Business name must be at least 2 characters"),
  description: z.string().optional(),
  industryId: z.string().optional(),
  cityId: z.string().optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email("Invalid email").optional().or(z.literal("")),
  website: z.string().url("Invalid URL (include https://)").optional().or(z.literal("")),
  employeeCount: z.string().optional(),
  foundedDate: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

const selectClass =
  "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function EditBusinessPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [industries, setIndustries] = useState<Industry[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const backHref = `/dashboard/business/${id}`;

  const { register, handleSubmit, reset, formState: { errors, isSubmitting, isDirty } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  });

  useEffect(() => {
    const supabase = createClient();
    Promise.all([
      supabase.from("businesses").select("*").eq("id", id).maybeSingle(),
      supabase.from("industries").select("*").is("parent_id", null).eq("is_active", true).order("sort_order"),
      supabase.from("cities").select("*").eq("country_code", "RW").eq("is_active", true).order("name"),
    ]).then(([biz, ind, cit]) => {
      setIndustries((ind.data ?? []) as Industry[]);
      setCities((cit.data ?? []) as City[]);
      const b = biz.data as Business | null;
      if (!b) {
        setNotFound(true);
      } else {
        reset({
          name: b.name,
          description: b.description ?? "",
          industryId: b.industry_id ?? "",
          cityId: b.city_id ?? "",
          address: b.address ?? "",
          phone: b.phone ?? "",
          email: b.email ?? "",
          website: b.website ?? "",
          employeeCount: b.employee_count != null ? String(b.employee_count) : "",
          foundedDate: b.founded_date ?? "",
        });
      }
      setLoading(false);
    });
  }, [id, reset]);

  const onSubmit = handleSubmit(async (v) => {
    const supabase = createClient();
    const { error } = await supabase.from("businesses").update({
      name: v.name,
      description: v.description || null,
      industry_id: v.industryId || null,
      city_id: v.cityId || null,
      address: v.address || null,
      phone: v.phone || null,
      email: v.email || null,
      website: v.website || null,
      employee_count: v.employeeCount ? parseInt(v.employeeCount, 10) : null,
      founded_date: v.foundedDate || null,
    }).eq("id", id);

    if (error) return void toast.error("Couldn't save: " + error.message);
    toast.success("Business updated");
    router.push(backHref);
    router.refresh();
  });

  if (notFound) {
    return (
      <div className="max-w-2xl space-y-4">
        <p className="text-sm text-muted-foreground">This business doesn&apos;t exist or you can&apos;t edit it.</p>
        <Link href="/dashboard/business"><Button variant="outline"><ArrowLeft className="h-4 w-4" /> Back to My Businesses</Button></Link>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href={backHref}>
          <Button variant="ghost" size="icon" aria-label="Back"><ArrowLeft className="h-4 w-4" /></Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Edit Business</h1>
          <p className="text-muted-foreground text-sm mt-1">Update your business details.</p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="text-base">Basic Information</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="name">Business name *</Label>
                <Input id="name" {...register("name")} />
                {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="description">Description</Label>
                <Textarea id="description" rows={3} {...register("description")} />
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="industryId">Industry</Label>
                  <select id="industryId" className={selectClass} {...register("industryId")}>
                    <option value="">Not set</option>
                    {industries.map((i) => <option key={i.id} value={i.id}>{i.icon} {i.name}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cityId">City / District</Label>
                  <select id="cityId" className={selectClass} {...register("cityId")}>
                    <option value="">Not set</option>
                    {cities.map((c) => <option key={c.id} value={c.id}>{c.name}{c.district ? ` · ${c.district}` : ""}</option>)}
                  </select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="address">Address</Label>
                <Input id="address" placeholder="Street, sector, district" {...register("address")} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Contact &amp; Details</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="phone">Phone</Label>
                  <Input id="phone" type="tel" placeholder="+250 7XX XXX XXX" {...register("phone")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Business email</Label>
                  <Input id="email" type="email" {...register("email")} />
                  {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="website">Website</Label>
                <Input id="website" type="url" placeholder="https://" {...register("website")} />
                {errors.website && <p className="text-xs text-destructive">{errors.website.message}</p>}
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="employeeCount">Number of employees</Label>
                  <Input id="employeeCount" type="number" min="0" {...register("employeeCount")} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="foundedDate">Founded date</Label>
                  <Input id="foundedDate" type="date" {...register("foundedDate")} />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex gap-3">
            <Link href={backHref} className="flex-1">
              <Button type="button" variant="outline" className="w-full">Cancel</Button>
            </Link>
            <Button type="submit" className="flex-1" disabled={isSubmitting || !isDirty}>
              {isSubmitting ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving...</> : "Save changes"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
