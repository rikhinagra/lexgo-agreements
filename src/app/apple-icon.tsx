import { renderIcon } from "@/lib/brand-image";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

// Phones round the corners themselves, so this one is a plain square.
export default async function AppleIcon() {
  return renderIcon(180, false);
}
