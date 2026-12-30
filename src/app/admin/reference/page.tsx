import { requireStaffPage } from "@/lib/admin/auth";
import {
  createCity, createIndustry, saveCountrySetting, setCityActive, setCountryActive, setIndustryActive,
} from "../actions";
import { ActionForm, NativeSelect, SubmitButton } from "@/components/admin/action-form";
import { EditCityButton, EditIndustryButton } from "@/components/admin/record-actions";
import { EmptyRow, LinkTabs, PageHeader, StatusBadge } from "@/components/admin/ui";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { City, Country, Industry } from "@/types/database";

export const metadata = { title: "Reference Data" };

type Setting = { id: string; country_code: string; setting_key: string; setting_value: string };

function Toggle({ action, idName, id, active }: {
  action: (fd: FormData) => Promise<import("@/lib/admin/auth").ActionResult>;
  idName: string;
  id: string;
  active: boolean;
}) {
  return (
    <ActionForm action={action}>
      <input type="hidden" name={idName} value={id} />
      <input type="hidden" name="active" value={String(!active)} />
      <SubmitButton size="sm" variant={active ? "outline" : "default"} className="h-8 text-xs">
        {active ? "Disable" : "Enable"}
      </SubmitButton>
    </ActionForm>
  );
}

export default async function AdminReferencePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { supabase } = await requireStaffPage("reference.view");
  const { tab: tabRaw } = await searchParams;
  const tab = ["countries", "cities", "industries", "settings"].includes(tabRaw ?? "") ? tabRaw! : "countries";

  const { data: countryData } = await supabase.from("countries").select("*").order("sort_order");
  const countries = (countryData ?? []) as Country[];

  let cities: City[] = [];
  let industries: Industry[] = [];
  let settings: Setting[] = [];

  if (tab === "cities") {
    const { data } = await supabase.from("cities").select("*").order("country_code").order("name");
    cities = (data ?? []) as City[];
  } else if (tab === "industries") {
    const { data } = await supabase.from("industries").select("*").order("sort_order").order("name");
    industries = (data ?? []) as Industry[];
  } else if (tab === "settings") {
    const { data } = await supabase.from("country_settings").select("*").order("country_code").order("setting_key");
    settings = (data ?? []) as Setting[];
  }

  const industryName = new Map(industries.map((i) => [i.id, i.name]));
  const countryOptions = countries.map((c) => <option key={c.code} value={c.code}>{c.flag_emoji} {c.name}</option>);

  return (
    <div className="space-y-6 max-w-6xl">
      <PageHeader
        title="Reference Data"
        description="Countries, cities, industries and per-country settings used across onboarding, business profiles and AI context."
      />

      <LinkTabs base="/admin/reference" current={tab} tabs={[
        { id: "countries", label: "Countries" },
        { id: "cities", label: "Cities" },
        { id: "industries", label: "Industries" },
        { id: "settings", label: "Country settings" },
      ]} />

      {tab === "countries" && (
        <Card><CardContent className="p-0">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Country</TableHead><TableHead>Code</TableHead><TableHead>Currency</TableHead>
              <TableHead>Status</TableHead><TableHead className="text-right" />
            </TableRow></TableHeader>
            <TableBody>
              {countries.map((c) => (
                <TableRow key={c.code}>
                  <TableCell className="font-medium">{c.flag_emoji} {c.name}</TableCell>
                  <TableCell className="font-mono text-xs">{c.code}</TableCell>
                  <TableCell className="text-sm">{c.currency_code} ({c.currency_symbol})</TableCell>
                  <TableCell><StatusBadge status={c.is_active ? "ACTIVE" : "INACTIVE"} /></TableCell>
                  <TableCell className="text-right">
                    <Toggle action={setCountryActive} idName="code" id={c.code} active={c.is_active} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      )}

      {tab === "cities" && (
        <>
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">Add city</CardTitle></CardHeader>
            <CardContent>
              <ActionForm action={createCity} className="flex flex-wrap gap-3 items-end">
                <div className="space-y-1"><Label className="text-xs">Country</Label>
                  <NativeSelect name="country_code" defaultValue="RW">{countryOptions}</NativeSelect></div>
                <div className="space-y-1"><Label className="text-xs">City</Label>
                  <Input name="name" required className="h-9" /></div>
                <div className="space-y-1"><Label className="text-xs">District</Label>
                  <Input name="district" className="h-9" /></div>
                <SubmitButton size="sm">Add</SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>
          <Card><CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead>City</TableHead><TableHead>District</TableHead><TableHead>Country</TableHead>
                <TableHead>Status</TableHead><TableHead className="text-right" />
              </TableRow></TableHeader>
              <TableBody>
                {cities.length === 0 && <EmptyRow colSpan={5}>No cities.</EmptyRow>}
                {cities.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.name}</TableCell>
                    <TableCell className="text-sm">{c.district ?? "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{c.country_code}</TableCell>
                    <TableCell><StatusBadge status={c.is_active ? "ACTIVE" : "INACTIVE"} /></TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <EditCityButton id={c.id} name={c.name} district={c.district} />
                        <Toggle action={setCityActive} idName="city_id" id={c.id} active={c.is_active} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </>
      )}

      {tab === "industries" && (
        <>
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">Add industry</CardTitle></CardHeader>
            <CardContent>
              <ActionForm action={createIndustry} className="flex flex-wrap gap-3 items-end">
                <div className="space-y-1"><Label className="text-xs">Icon</Label>
                  <Input name="icon" placeholder="🌾" className="h-9 w-16" /></div>
                <div className="space-y-1"><Label className="text-xs">Name</Label>
                  <Input name="name" required className="h-9" /></div>
                <div className="space-y-1"><Label className="text-xs">Parent</Label>
                  <NativeSelect name="parent_id">
                    <option value="">Top level</option>
                    {industries.filter((i) => !i.parent_id).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </NativeSelect></div>
                <div className="space-y-1"><Label className="text-xs">Country</Label>
                  <NativeSelect name="country_code" defaultValue="RW">
                    <option value="">All countries</option>{countryOptions}
                  </NativeSelect></div>
                <div className="space-y-1 flex-1 min-w-[200px]"><Label className="text-xs">Description</Label>
                  <Input name="description" className="h-9" /></div>
                <SubmitButton size="sm">Add</SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>
          <Card><CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Industry</TableHead><TableHead>Parent</TableHead><TableHead>Country</TableHead>
                <TableHead>Status</TableHead><TableHead className="text-right" />
              </TableRow></TableHeader>
              <TableBody>
                {industries.length === 0 && <EmptyRow colSpan={5}>No industries.</EmptyRow>}
                {industries.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium">{i.icon} {i.name}</TableCell>
                    <TableCell className="text-sm">{i.parent_id ? industryName.get(i.parent_id) ?? "—" : "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{i.country_code ?? "All"}</TableCell>
                    <TableCell><StatusBadge status={i.is_active ? "ACTIVE" : "INACTIVE"} /></TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <EditIndustryButton id={i.id} name={i.name} icon={i.icon} description={i.description} />
                        <Toggle action={setIndustryActive} idName="industry_id" id={i.id} active={i.is_active} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </>
      )}

      {tab === "settings" && (
        <>
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-base">Add or update a setting</CardTitle></CardHeader>
            <CardContent>
              <ActionForm action={saveCountrySetting} className="flex flex-wrap gap-3 items-end">
                <div className="space-y-1"><Label className="text-xs">Country</Label>
                  <NativeSelect name="country_code" defaultValue="RW">{countryOptions}</NativeSelect></div>
                <div className="space-y-1"><Label className="text-xs">Key</Label>
                  <Input name="setting_key" required placeholder="vat_rate" className="h-9" /></div>
                <div className="space-y-1 flex-1 min-w-[200px]"><Label className="text-xs">Value</Label>
                  <Input name="setting_value" required placeholder="0.18" className="h-9" /></div>
                <SubmitButton size="sm">Save</SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>
          <Card><CardContent className="p-0">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Country</TableHead><TableHead>Key</TableHead><TableHead>Value</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {settings.length === 0 && <EmptyRow colSpan={3}>No settings.</EmptyRow>}
                {settings.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-xs">{s.country_code}</TableCell>
                    <TableCell className="font-mono text-xs">{s.setting_key}</TableCell>
                    <TableCell className="text-sm">{s.setting_value}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent></Card>
        </>
      )}
    </div>
  );
}
