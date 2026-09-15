import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  // Crawlers must fetch pages to observe noindex. Also allows link unfurlers.
  // Indexing is disabled in root metadata and the site-wide X-Robots-Tag.
  return { rules: { userAgent: "*", allow: "/" } };
}
