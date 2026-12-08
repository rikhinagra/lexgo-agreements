import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/session";
import { getSettings } from "@/lib/services/settings";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Settings" };

const dollars = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

export default async function SettingsPage() {
  await requireAdmin();
  const s = await getSettings();
  return (
    <div className="fade-up space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold sm:text-4xl">Settings</h1>
        <p className="mt-1 text-slate">The words and numbers that appear in agreements and invoices.</p>
      </div>
      <div className="max-w-3xl">
        <SettingsForm
          initial={{
            providerLegalName: s.providerLegalName,
            providerSignatoryName: s.providerSignatoryName,
            providerSignatoryTitle: s.providerSignatoryTitle,
            defaultPaymentMethod: s.defaultPaymentMethod,
            defaultGoverningLaw: s.defaultGoverningLaw,
            defaultRate: dollars(s.defaultRateCents),
            defaultPaymentDueDays: String(s.defaultPaymentDueDays),
          }}
        />
      </div>
    </div>
  );
}
