import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Only the home page is indexable; the other routes are app screens.
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/` }];
}
