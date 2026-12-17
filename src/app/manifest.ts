import type { MetadataRoute } from "next";
import sv from "@/i18n/sv.json";

/*
 * Web app manifest with the app icon: a dark rounded square (--color-header in dark, #0f1412) with a green
 * (--color-primary in dark, #5dbe8c) speech bubble holding five bars. favicon.ico, icon.svg and apple-icon.png
 * sit next to this file and Next.js links them itself; the manifest icons are in public/icons.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${sv.app.name} · ${sv.app.area}`,
    short_name: sv.app.name,
    description: sv.app.description,
    lang: "sv",
    start_url: "/",
    display: "standalone",
    background_color: "#0f1412",
    theme_color: "#0f1412",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
