import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { listAdmins } from "@/lib/services/admins";
import { AdminForm } from "./admin-form";

export const metadata: Metadata = { title: "Admins" };

export default async function AdminsPage() {
  const me = await requireAdmin();
  const admins = await listAdmins();
  return (
    <div className="fade-up space-y-7">
      <div>
        <h1 className="font-display text-4xl font-bold">Admins</h1>
        <p className="mt-1 max-w-2xl text-slate">
          Your team. For each person, choose which emails they get. At least one active person must always be told when a client signs.
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {admins.map((a) => (
          <AdminForm
            key={a.id}
            admin={{
              id: a.id, name: a.name, email: a.email, active: a.active,
              notifyOnSign: a.notifyOnSign, notifyOnQuestion: a.notifyOnQuestion,
              canSignIn: a.canSignIn, lastLogin: a.lastLoginAt ? formatDateTime(a.lastLoginAt) : null,
              isYou: a.id === me.id,
            }}
          />
        ))}
      </div>
      <AdminForm />
    </div>
  );
}
