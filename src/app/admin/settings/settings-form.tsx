"use client";

import { useActionState } from "react";
import { Icon, Spinner } from "@/components/icons";
import { saveSettingsAction, type SettingsState } from "./actions";

export type SettingsValues = {
  providerLegalName: string;
  providerSignatoryName: string;
  providerSignatoryTitle: string;
  defaultPaymentMethod: string;
  defaultGoverningLaw: string;
  defaultRate: string;
  defaultPaymentDueDays: string;
};

function Section({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-4">
        <span className="block font-display text-xl font-bold">{title}</span>
        <span className="block text-sm text-slate">{text}</span>
      </legend>
      {children}
    </fieldset>
  );
}

export function SettingsForm({ initial }: { initial: SettingsValues }) {
  const [state, formAction, pending] = useActionState<SettingsState, FormData>(saveSettingsAction, {});
  const err = state.fieldErrors ?? {};
  const val = (k: keyof SettingsValues) => state.values?.[k] ?? initial[k];
  const fieldError = (name: string) => (err[name]?.[0] ? <p className="field-error">{err[name]![0]}</p> : null);

  return (
    <form action={formAction} className="card space-y-9">
      <Section title="Your company" text="These words appear in every new agreement, next to the signature.">
        <div>
          <label className="label" htmlFor="providerLegalName">Company name</label>
          <input className="input" id="providerLegalName" name="providerLegalName" defaultValue={val("providerLegalName")} required />
          <p className="hint">Exactly as it should be written in the agreement, for example with LLC or Inc. if that is part of the name.</p>
          {fieldError("providerLegalName")}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="providerSignatoryName">Signer&apos;s name</label>
            <input className="input" id="providerSignatoryName" name="providerSignatoryName" defaultValue={val("providerSignatoryName")} required />
            {fieldError("providerSignatoryName")}
          </div>
          <div>
            <label className="label" htmlFor="providerSignatoryTitle">Signer&apos;s title</label>
            <input className="input" id="providerSignatoryTitle" name="providerSignatoryTitle" defaultValue={val("providerSignatoryTitle")} required />
            {fieldError("providerSignatoryTitle")}
          </div>
        </div>
      </Section>

      <Section title="Starting values for a new agreement" text="The New MOU form starts with these. You can still change them for each agreement.">
        <div>
          <label className="label" htmlFor="defaultPaymentMethod">Payment method</label>
          <input className="input" id="defaultPaymentMethod" name="defaultPaymentMethod" defaultValue={val("defaultPaymentMethod")} required />
          <p className="hint">The client reads this in the agreement and on the invoice. For example: Bank transfer (ACH or wire). Details are sent with each invoice.</p>
          {fieldError("defaultPaymentMethod")}
        </div>
        <div>
          <label className="label" htmlFor="defaultGoverningLaw">Governing law</label>
          <input className="input" id="defaultGoverningLaw" name="defaultGoverningLaw" defaultValue={val("defaultGoverningLaw")} required />
          {fieldError("defaultGoverningLaw")}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="defaultRate">Monthly rate per assistant (USD)</label>
            <input className="input" id="defaultRate" name="defaultRate" inputMode="decimal" defaultValue={val("defaultRate")} required />
            {fieldError("defaultRate")}
          </div>
          <div>
            <label className="label" htmlFor="defaultPaymentDueDays">Days to pay an invoice</label>
            <input className="input" id="defaultPaymentDueDays" name="defaultPaymentDueDays" type="number" inputMode="numeric" min={0} max={90} defaultValue={val("defaultPaymentDueDays")} required />
            <p className="hint">Use 0 for due on receipt.</p>
            {fieldError("defaultPaymentDueDays")}
          </div>
        </div>
      </Section>

      <div className="rounded-xl bg-cream px-4 py-3 text-sm leading-relaxed text-slate">
        <strong className="text-navy">What changes, and what does not.</strong> New agreements use these values. An agreement that is already signed keeps the words it was signed with. An agreement that is not signed yet shows the new company name and signer.
      </div>

      {state.error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{state.error}</p> : null}
      {state.saved !== undefined ? (
        <p role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
          <Icon name="checkCircle" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{state.saved === 0 ? "Nothing was different, so nothing was changed." : `Saved. ${state.saved} ${state.saved === 1 ? "setting was" : "settings were"} changed.`}</span>
        </p>
      ) : null}

      <button className="btn-gold" disabled={pending}>
        {pending ? (<><Spinner /> Saving</>) : (<><Icon name="check" className="h-4 w-4" /> Save settings</>)}
      </button>
    </form>
  );
}
