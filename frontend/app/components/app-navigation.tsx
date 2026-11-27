"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const navigation = [
  { label: "Dashboard", href: "/" },
  { label: "Students", href: "/students" },
  { label: "Roster Import", href: "/roster-import" },
  { label: "Timetable", href: "/classes-timetable" },
  { label: "Manual Attendance", href: "/manual-attendance" },
  { label: "AI Review", href: "/ai-attendance" },
  { label: "Recorded Video", href: "/recorded-video" },
  { label: "Camera Test", href: "/camera-attendance" },
  { label: "Comparison", href: "/attendance-comparison" },
];

export default function AppNavigation() {
  const pathname = usePathname();
  const router = useRouter();

  if (pathname === "/") return null;

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200 bg-white shadow-sm">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="shrink-0 text-xl font-extrabold tracking-tight text-slate-900">
          Campus<span className="text-indigo-600">IQ</span>
        </Link>

        <button
          type="button"
          onClick={() => router.push("/")}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
        >
          ← Dashboard
        </button>

        <nav aria-label="Main navigation" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {navigation.map((item) => {
            const active =
              item.href === "/"
                ? false
                : pathname === item.href;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-indigo-700"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
