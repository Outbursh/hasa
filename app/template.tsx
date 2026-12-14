/**
 * Re-mounts on every navigation (unlike layout.tsx), so the page content glides in while the header
 * (in the layout) stays put: moving from the landing page to Sign in feels like one page changing its middle.
 * The animation is CSS only and is switched off for people who ask their device to reduce motion.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
