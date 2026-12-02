"use client";

import { useActionState, useState } from "react";
import { Icon, Spinner } from "@/components/icons";
import { createAdminAction, updateAdminAction, type AdminFormState } from "./actions";

export interface AdminFormData {
  id: string;
  name: string;
  email: string;
  active: boolean;
  notifyOnSign: boolean;
  notifyOnQuestion: boolean;
  canSignIn: boolean;
  lastLogin: string | null;
  isYou: boolean;
}

function Tick({ name, label, hint, defaultChecked, disabled }: { name: string; label: string; hint: string; defaultChecked: boolean; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-3 rounded-lg border border-navy/10 p-3.5 ${disabled ? "opacity-60" : "cursor-pointer hover:border-navy/25"}`}>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} disabled={disabled} className="mt-0.5 h-5 w-5 shrink-0 accent-navy" />
      <span>
        <span className="block text-sm font-semibold text-navy">{label}</span>
        <span className="block text-xs text-slate">{hint}</span>
      </span>
    </label>
  );
}

/** One form for both adding a new admin and changing an existing one. */
export function AdminForm({ admin }: { admin?: AdminFormData }) {
  const [round, setRound] = useState(0);
  // The note lives here, because the form below is replaced by a clean one after each add.
  const [added, setAdded] = useState(false);
  return (
    <AdminFormInner
      key={round}
      admin={admin}
      justAdded={added}
      onAdded={() => {
        setAdded(true);
        setRound((n) => n + 1);
      }}
    />
  );
}

function AdminFormInner({ admin, justAdded, onAdded }: { admin?: AdminFormData; justAdded: boolean; onAdded: () => void }) {
  const action = admin ? updateAdminAction.bind(null, admin.id) : createAdminAction;
  const [state, formAction, pending] = useActionState<AdminFormState, FormData>(action, {});
  const [shown, setShown] = useState<AdminFormState | null>(null);
  // A new admin was saved: show a short note and give a clean empty form.
  if (!admin && state.saved && shown !== state) {
    setShown(state);
    onAdded();
  }

  const v = state.values;
  const err = state.fieldErrors ?? {};
  const was = (name: string, fallback: boolean) => (v ? v[name] === "on" : fallback);
  const fieldError = (name: string) => (err[name]?.[0] ? <p className="field-error">{err[name]![0]}</p> : null);
  const idp = admin ? `a-${admin.id}` : "a-new";

  return (
    <form action={formAction} className="card space-y-5 p-6">
      {admin ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-display text-lg font-bold">
            {admin.name} {admin.isYou ? <span className="ml-1 rounded-full bg-gold/20 px-2 py-0.5 align-middle text-xs font-semibold text-[#6b5400]">You</span> : null}
          </p>
          <p className="text-xs text-slate">
            {admin.canSignIn ? (admin.lastLogin ? `Last sign in ${admin.lastLogin}` : "Has not signed in yet") : "Gets emails only. Cannot sign in yet."}
          </p>
        </div>
      ) : (
        <div>
          <p className="font-display text-lg font-bold">Add an admin</p>
          <p className="text-sm text-slate">They will get the emails you tick below. To let them sign in too, set a password for them afterwards.</p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${idp}-name`}>Name</label>
          <input className="input" id={`${idp}-name`} name="name" defaultValue={v?.name ?? admin?.name ?? ""} required maxLength={80} />
          {fieldError("name")}
        </div>
        <div>
          <label className="label" htmlFor={`${idp}-email`}>Email</label>
          <input className="input" id={`${idp}-email`} name="email" type="email" defaultValue={v?.email ?? admin?.email ?? ""} required maxLength={200} />
          {fieldError("email")}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Tick name="notifyOnSign" label="Email me when a client signs" hint="With the signer's details." defaultChecked={was("notifyOnSign", admin?.notifyOnSign ?? true)} />
        <Tick name="notifyOnQuestion" label="Email me when a client asks a question" hint="With the question and where to reply." defaultChecked={was("notifyOnQuestion", admin?.notifyOnQuestion ?? true)} />
      </div>

      {admin ? (
        <Tick
          name="active"
          label="Active"
          hint={admin.isYou ? "This is you, so you cannot switch yourself off." : "Switch off when someone leaves. They are signed out and get no emails."}
          defaultChecked={was("active", admin.active)}
          disabled={admin.isYou}
        />
      ) : (
        <input type="hidden" name="active" value="on" />
      )}
      {admin?.isYou ? <input type="hidden" name="active" value="on" /> : null}

      {state.error ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">{state.error}</p> : null}
      {admin && state.saved ? (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-emerald-700"><Icon name="checkCircle" className="h-4 w-4" /> Saved.</p>
      ) : null}
      {!admin && justAdded && !state.error && !state.fieldErrors ? (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-emerald-700"><Icon name="checkCircle" className="h-4 w-4" /> Admin added. You can add another.</p>
      ) : null}

      <button className="btn" disabled={pending}>
        {pending ? (<><Spinner /> Saving</>) : admin ? (<>Save changes <Icon name="check" className="h-4 w-4" /></>) : (<><Icon name="plus" className="h-4 w-4" /> Add admin</>)}
      </button>
    </form>
  );
}
