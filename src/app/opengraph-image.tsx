import { renderPreview } from "@/lib/brand-image";

export const alt = "LexGo Agreements. Agreements and billing, made simple.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  return renderPreview();
}
