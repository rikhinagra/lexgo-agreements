"use server";

import { redirect } from "next/navigation";
import { getRequestMeta } from "@/lib/auth/request";
import { notifyAdminsOfQuestion } from "@/lib/services/admin-notify";
import { afterSigning } from "@/lib/services/after-signing";
import { askQuestion, signMou } from "@/lib/services/client-mou";
import { sendSignCode } from "@/lib/services/sign-code-send";
import { parseWith, questionSchema, signMouSchema, type FieldErrors } from "@/lib/validation/mou";

export interface ClientFormState {
  values?: Record<string, string>;
  fieldErrors?: FieldErrors;
  error?: string;
  sent?: boolean;
}

function readValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) values[key] = value;
  }
  return values;
}

export async function signMouAction(token: string, _prev: ClientFormState, formData: FormData): Promise<ClientFormState> {
  const values = readValues(formData);
  const parsed = parseWith(signMouSchema, values);
  if (!parsed.ok) return { values, fieldErrors: parsed.fieldErrors };

  const meta = await getRequestMeta();
  let result;
  try {
    result = await signMou(token, parsed.value, meta);
  } catch (e) {
    console.error("signMou failed", e);
    return { values, error: "Something went wrong and nothing was signed. Please try again." };
  }
  if (!result.ok) return { values, error: result.error };
  // The emails are sent after the signing is saved. They never fail the signing.
  await afterSigning(result.value.mouId);
  // The page now shows the signed copy.
  redirect(`/mou/${token}`);
}

export async function askQuestionAction(token: string, _prev: ClientFormState, formData: FormData): Promise<ClientFormState> {
  const values = readValues(formData);
  // A hidden field that people never see. Bots fill it in, so a value means spam.
  // They get the same friendly answer, and nothing is saved.
  if ((values.website ?? "") !== "") return { sent: true };

  const parsed = parseWith(questionSchema, values);
  if (!parsed.ok) return { values, fieldErrors: parsed.fieldErrors };

  const meta = await getRequestMeta();
  try {
    const result = await askQuestion(token, parsed.value, meta);
    if (!result.ok) return { values, error: result.error };
    await notifyAdminsOfQuestion({
      mouId: result.value.mouId,
      questionId: result.value.questionId,
      body: parsed.value.body,
      replyEmail: result.value.replyEmail,
    });
  } catch (e) {
    console.error("askQuestion failed", e);
    return { values, error: "Your question could not be sent. Please try again." };
  }
  return { sent: true };
}

export interface CodeState {
  sent?: boolean;
  maskedTo?: string;
  error?: string;
}

/** The client asks for the signing code. It is emailed to the contact the agreement was sent to. */
export async function sendSignCodeAction(token: string): Promise<CodeState> {
  const meta = await getRequestMeta();
  try {
    const r = await sendSignCode(token, meta.ip);
    if (!r.ok) return { error: r.error };
    return { sent: true, maskedTo: r.value.maskedTo };
  } catch (e) {
    console.error("sendSignCode failed", e);
    return { error: "We could not send the code. Please try again in a moment." };
  }
}
