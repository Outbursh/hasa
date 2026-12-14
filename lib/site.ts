/** The live Hasa address. Supabase's allowed return addresses include it (and Chainage's); its Site URL is Chainage. */
export const LIVE_ORIGIN = "https://hasa-two.vercel.app";

/**
 * A Vercel preview copy (e.g. hasa-git-<branch>-outburshs-projects.vercel.app). Supabase only returns a sign-in to an address on
 * its Redirect URLs list and otherwise falls back to the Site URL, which is Chainage, so on a preview Google sign-in would
 * silently land in Chainage. Set NEXT_PUBLIC_GOOGLE_ON_PREVIEWS=1 (Vercel, Preview env) once the preview pattern
 * https://hasa-git-*-outburshs-projects.vercel.app/** is on that list.
 */
export function isUnlistedPreview(host: string = typeof window === "undefined" ? "" : window.location.hostname): boolean {
  if (process.env.NEXT_PUBLIC_GOOGLE_ON_PREVIEWS === "1") return false;
  return host.endsWith(".vercel.app") && host !== new URL(LIVE_ORIGIN).hostname;
}
