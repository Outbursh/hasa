"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";

/** Brand logo: single banig weave + "hasa" in Sora, drawn as shapes (public/brand/). */
export function Logo({ height = 28 }: { height?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="logo" src="/brand/hasa-header.svg" alt="Hasa" height={height} width={Math.round(height * 3.16)} />
  );
}

export default function Header() {
  const { session, profile, signOut } = useAuth();
  const router = useRouter();
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href={session ? "/dashboard" : "/"} className="brand" title="Hasa home">
          <Logo />
        </Link>
        <nav className="topnav">
          {session ? (
            <>
              <Link href="/dashboard">Courses</Link>
              <Link href="/guide">Guide</Link>
              {profile?.platform_role === "admin" && (
                <>
                  <Link href="/admin">Admin</Link>
                  <Link href="/vault">Vault</Link>
                </>
              )}
              <Link href="/account">Account</Link>
              <button
                className="linklike"
                onClick={async () => {
                  await signOut();
                  router.replace("/login");
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link href="/guide">Guide</Link>
              <Link href="/login">Sign in</Link>
              <Link href="/signup" className="btn btn-small">
                Create account
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
