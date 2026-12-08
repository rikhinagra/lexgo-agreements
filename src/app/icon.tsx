import { renderIcon } from "@/lib/brand-image";

export const contentType = "image/png";

// A small one for browser tabs and a larger one for bookmarks and shortcuts.
export function generateImageMetadata() {
  return [
    { id: "small", size: { width: 48, height: 48 }, contentType: "image/png" },
    { id: "large", size: { width: 192, height: 192 }, contentType: "image/png" },
  ];
}

export default async function Icon({ id }: { id: Promise<string | number> }) {
  return renderIcon((await id) === "small" ? 48 : 192);
}
