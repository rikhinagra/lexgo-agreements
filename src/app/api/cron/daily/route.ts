import { createHash, timingSafeEqual } from "node:crypto";
import { runDailyJob } from "../../../../lib/services/daily-job";

// The job looks at every active agreement, so give it room.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const digest = (v: string) => createHash("sha256").update(v).digest();

/**
 * Vercel calls this once a day. It sends the secret in an Authorization header, and only a caller
 * that knows the secret can start the job. With no secret set, the job refuses to run.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) {
    return Response.json({ error: "The daily job is not set up on this server." }, { status: 503 });
  }
  const given = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(given), digest(`Bearer ${secret}`))) {
    return Response.json({ error: "Not allowed." }, { status: 401 });
  }
  try {
    const result = await runDailyJob();
    return Response.json({ ok: result.problems === 0, ...result }, { status: result.problems === 0 ? 200 : 500 });
  } catch (e) {
    console.error("daily job failed", e);
    return Response.json({ ok: false, error: "The daily job failed." }, { status: 500 });
  }
}
