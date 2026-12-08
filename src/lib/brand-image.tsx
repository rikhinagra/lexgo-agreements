import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// The LexGo wordmark, drawn for link previews and icons. The same navy and gold as the app.
const NAVY = "#0a1f44";
const GOLD = "#d4af37";

let fontCache: Promise<{ extraBold: Buffer; semiBold: Buffer }> | null = null;
function fonts() {
  fontCache ??= Promise.all([
    readFile(join(process.cwd(), "assets/Inter-ExtraBold.woff")),
    readFile(join(process.cwd(), "assets/Inter-SemiBold.woff")),
  ]).then(([extraBold, semiBold]) => ({ extraBold, semiBold }));
  return fontCache;
}

async function fontList() {
  const f = await fonts();
  return [
    { name: "Inter", data: f.extraBold, weight: 800 as const, style: "normal" as const },
    { name: "Inter", data: f.semiBold, weight: 600 as const, style: "normal" as const },
  ];
}

/** The square icon: a navy tile, a white L and a gold bar. `round` is false for the phone home screen icon. */
export async function renderIcon(px: number, round = true) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: NAVY,
          borderRadius: round ? px * 0.22 : 0,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
          <div style={{ display: "flex", fontFamily: "Inter", fontWeight: 800, fontSize: px * 0.74, lineHeight: 1, color: "#ffffff", letterSpacing: -px * 0.02 }}>L</div>
          <div style={{ display: "flex", width: px * 0.42, height: px * 0.09, background: GOLD, marginTop: -px * 0.04, borderRadius: px * 0.02 }} />
        </div>
      </div>
    ),
    { width: px, height: px, fonts: await fontList() },
  );
}

/** The picture shown when a link is shared. It never carries a client name. */
export async function renderPreview() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: NAVY, padding: "84px 96px", fontFamily: "Inter" }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontWeight: 800, fontSize: 210, lineHeight: 1, color: "#ffffff", letterSpacing: -8 }}>LexGo</div>
          <div style={{ display: "flex", fontWeight: 800, fontSize: 36, color: GOLD, letterSpacing: 18, marginTop: 18, textTransform: "uppercase" }}>Agreements</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", width: 120, height: 8, background: GOLD, borderRadius: 4, marginBottom: 34 }} />
          <div style={{ display: "flex", fontWeight: 600, fontSize: 52, color: "rgba(255,255,255,0.88)" }}>Agreements and billing, made simple.</div>
          <div style={{ display: "flex", fontWeight: 600, fontSize: 30, color: "rgba(255,255,255,0.55)", marginTop: 18 }}>LexGo Solutions</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, fonts: await fontList() },
  );
}
