"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";

export function Logo() {
  return (
    <span className="logo">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 17 L15 5 L21 5 L21 11 L9 23 Z" fill="var(--accent)" />
        <path d="M3 17 L9 23" stroke="var(--ink)" strokeWidth="2" />
      </svg>
      hasa
    </span>
  );
}

export default function Header() {
  const { session, profile, signOut } = useAuth();
  const router = useRouter();
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href={session ? "/dashboard" : "/"} className="brand" aria-label="Hasa home">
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
