"use client";

import { BACKEND_URL as API_URL } from "@/lib/api";

import { useEffect, useState } from "react";

type Role = "Administrator" | "Faculty" | "Student";
type Page = "welcome" | "roles" | "login" | "dashboard";

type DashboardStats = {
  students: number;
  sessions: number;
  present: number;
  absent: number;
  pending: number;
};



const roles: {
  name: Role;
  description: string;
  icon: string;
}[] = [
  {
    name: "Administrator",
    description: "Manage students, faculty, classes and reports.",
    icon: "🛡️",
  },
  {
    name: "Faculty",
    description: "View classes and manage attendance.",
    icon: "👩‍🏫",
  },
  {
    name: "Student",
    description: "View attendance and class information.",
    icon: "🎓",
  },
];

const dashboardContent: Record<Role, [string, string][]> = {
  Administrator: [
    ["Student Management", "Manage student records and roll numbers."],
    ["Roster & Face Enrollment", "Import student records and manage face enrollment."],
    ["Faculty & Classes", "Review faculty and class information."],
    ["Attendance Reports", "Review attendance records and discrepancies."],
    ["Timetable", "View scheduled classes and time slots."],
    ["Campus Overview", "Review campus-wide activity."],
    ["System Activity", "Future audit logs and system events."],
    ["AI Attendance Review", "Review AI-generated attendance candidates."],
    ["Attendance Comparison", "Compare manual attendance with three-checkpoint AI observations."],
  ],
  Faculty: [
    ["My Classes", "View assigned classes and timetable."],
    ["Manual Attendance", "Mark each student present or absent from the class roster."],
    ["Discrepancies", "Review attendance that needs checking."],
    ["Attendance Comparison", "Compare manual attendance with three-checkpoint AI observations."],
    ["Class Reports", "View attendance summaries."],
  ],
  Student: [
    ["My Attendance", "View attendance records by class hour."],
    ["My Timetable", "Check scheduled classes."],
    ["Attendance Summary", "Review your attendance when records are connected."],
    ["Notifications", "Future campus updates."],
  ],
};

export default function Home() {
  const [page, setPage] = useState<Page>("welcome");
  const [role, setRole] = useState<Role>("Student");
  const [email, setEmail] = useState("");
  const [facultyName, setFacultyName] = useState("");
  const [password, setPassword] = useState("");
  const [signedInEmail, setSignedInEmail] = useState("");
  const [apiStatus, setApiStatus] = useState("Checking backend...");
  const [availableRoles, setAvailableRoles] = useState<string[]>([]);
  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(null);
  const [dashboardDataStatus, setDashboardDataStatus] = useState("Loading campus data...");


  useEffect(() => {
    try {
      const saved = localStorage.getItem("campusiq-session");
      if (!saved) return;

      const session = JSON.parse(saved);
      const validRoles: Role[] = ["Administrator", "Faculty", "Student"];

      if (
        validRoles.includes(session.role) &&
        typeof session.email === "string" &&
        session.email.trim()
      ) {
        setRole(session.role);
        setSignedInEmail(session.email);
        setFacultyName(typeof session.facultyName === "string" ? session.facultyName : "");
        setPage("dashboard");
      }
    } catch {
      localStorage.removeItem("campusiq-session");
    }
  }, []);


  useEffect(() => {
    let cancelled = false;

    async function checkBackend() {
      try {
        const response = await fetch(`${API_URL}/api/roles`);

        if (!response.ok) {
          throw new Error("Backend request failed");
        }

        const data = await response.json();

        if (!cancelled) {
          setAvailableRoles(data.roles ?? []);
          setApiStatus("Backend connected");
        }
      } catch {
        if (!cancelled) {
          setApiStatus("Backend unavailable");
        }
      }
    }

    checkBackend();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (page !== "dashboard") return;

    let cancelled = false;

    async function loadDashboardData() {
      setDashboardDataStatus("Loading campus data...");

      try {
        const [studentsResponse, sessionsResponse, summaryResponse] =
          await Promise.all([
            fetch(`${API_URL}/api/students`),
            fetch(`${API_URL}/api/attendance/sessions`),
            fetch(`${API_URL}/api/attendance/summary`),
          ]);

        if (
          !studentsResponse.ok ||
          !sessionsResponse.ok ||
          !summaryResponse.ok
        ) {
          throw new Error("One or more dashboard requests failed.");
        }

        const [students, sessions, summary] = await Promise.all([
          studentsResponse.json(),
          sessionsResponse.json(),
          summaryResponse.json(),
        ]);

        if (!Array.isArray(students) || !Array.isArray(sessions)) {
          throw new Error("Unexpected dashboard data format.");
        }

        if (cancelled) return;

        setDashboardStats({
          students: students.length,
          sessions: sessions.length,
          present: Number(summary.present) || 0,
          absent: Number(summary.absent) || 0,
          pending: Number(summary.pending_review) || 0,
        });

        setDashboardDataStatus("Live data connected");
      } catch {
        if (!cancelled) {
          setDashboardStats(null);
          setDashboardDataStatus("Could not load campus data");
        }
      }
    }

    loadDashboardData();

    return () => {
      cancelled = true;
    };
  }, [page]);

  function openLogin(selectedRole: Role) {
    setRole(selectedRole);
    setEmail("");
    setPassword("");
    setPage("login");
  }

  function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!email.trim() || !password.trim()) {
      alert("Please enter your email and password.");
      return;
    }
    if (role === "Faculty" && !facultyName.trim()) {
      alert("Please enter your faculty name.");
      return;
    }

    // Prototype only; credentials are not verified by the server.
    setSignedInEmail(email.trim());
    localStorage.setItem(
      "campusiq-session",
      JSON.stringify({ role, email: email.trim(), facultyName: role === "Faculty" ? facultyName.trim() : "" })
    );
    setPage("dashboard");
  }

  function signOut() {
    localStorage.removeItem("campusiq-session");
    setPassword("");
    setSignedInEmail("");
    setPage("welcome");
  }

  const primaryButton =
    "inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white shadow-sm transition hover:bg-indigo-700";

  const secondaryButton =
    "rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50";

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-6 py-5 backdrop-blur md:px-12">
        <button
          onClick={() => setPage("welcome")}
          className="text-2xl font-bold tracking-tight"
        >
          Campus<span className="text-indigo-600">IQ</span>
        </button>

        <div className="text-right">
          <p className="hidden text-sm text-slate-500 sm:block">
            Intelligent Campus. Smarter Decisions.
          </p>

          <p
            className={`mt-1 text-xs ${
              apiStatus === "Backend connected"
                ? "text-emerald-600"
                : apiStatus === "Backend unavailable"
                  ? "text-amber-600"
                  : "text-slate-500"
            }`}
          >
            <span className="mr-1">●</span>
            {apiStatus}
          </p>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 py-12 md:py-20">
        {page === "welcome" && (
          <div className="grid items-center gap-12 md:grid-cols-2">
            <div>
              <span className="inline-flex rounded-full border border-indigo-100 bg-indigo-50 px-4 py-2 text-xs font-semibold uppercase tracking-[0.15em] text-indigo-700">
                AI-powered campus management
              </span>

              <h1 className="mt-6 text-4xl font-bold leading-tight tracking-tight md:text-6xl">
                Welcome to a
                <span className="block text-indigo-600">
                  smarter campus.
                </span>
              </h1>

              <p className="mt-6 max-w-lg text-base leading-8 text-slate-600">
                CampusIQ brings AI-powered attendance, faculty attendance management, student records and academic reporting together in one place.
              </p>

              <button
                onClick={() => setPage("roles")}
                className={`${primaryButton} mt-8`}
              >
                Get Started <span className="ml-2">→</span>
              </button>

              <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-500">
                <span>✓ Centralised management</span>
                <span>✓ Smart campus insights</span>
              </div>
            </div>

            <div className="rounded-3xl border border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-violet-50 p-6 shadow-sm md:p-9">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-500">
                    YOUR CAMPUS, AT A GLANCE
                  </p>
                  <h2 className="mt-2 text-2xl font-bold">
                    Campus overview
                  </h2>
                </div>

                <span className="rounded-2xl bg-white p-3 text-2xl shadow-sm">
                  🏫
                </span>
              </div>

              <div className="mt-7 grid grid-cols-2 gap-4">
                {[
                  ["Attendance", "Timetable-based", "📚"],
                  ["Classrooms", "Class insights", "🧑‍🏫"],
                  ["Students", "Centralised records", "🎓"],
                  ["Reports", "Centralised records", "📊"],
                ].map(([title, detail, icon]) => (
                  <div
                    key={title}
                    className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm"
                  >
                    <span className="text-2xl">{icon}</span>
                    <h3 className="mt-3 font-semibold">{title}</h3>
                    <p className="mt-1 text-sm leading-5 text-slate-500">
                      {detail}
                    </p>
                  </div>
                ))}
              </div>

              <p className="mt-5 text-xs leading-5 text-slate-500">
                Preview of planned capabilities. Live camera feeds and
                automated attendance are not connected yet.
              </p>
            </div>
          </div>
        )}

        {page === "roles" && (
          <div>
            <button
              onClick={() => setPage("welcome")}
              className="mb-8 text-sm font-medium text-slate-500 hover:text-indigo-600"
            >
              ← Back to home
            </button>

            <div className="text-center">
              <p className="text-sm font-semibold uppercase tracking-widest text-indigo-600">
                Welcome to CampusIQ
              </p>

              <h1 className="mt-3 text-3xl font-bold tracking-tight md:text-4xl">
                Choose your role
              </h1>

              <p className="mt-3 text-slate-600">
                Select your role to continue to the sign-in page.
              </p>
            </div>

            <div className="mt-10 grid gap-5 sm:grid-cols-2">
              {roles.map((item) => (
                <button
                  key={item.name}
                  onClick={() => openLogin(item.name)}
                  className="group rounded-2xl border border-slate-200 bg-white p-6 text-left shadow-sm transition hover:-translate-y-1 hover:border-indigo-300 hover:shadow-md"
                >
                  <div className="flex items-start justify-between">
                    <span className="rounded-2xl bg-indigo-50 p-3 text-3xl">
                      {item.icon}
                    </span>

                    <span className="text-lg text-slate-400 transition group-hover:text-indigo-600">
                      ↗
                    </span>
                  </div>

                  <h2 className="mt-5 text-xl font-semibold">
                    {item.name}
                  </h2>

                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {item.description}
                  </p>

                  <span className="mt-5 inline-block text-sm font-semibold text-indigo-600">
                    Continue →
                  </span>

                  {apiStatus === "Backend connected" && (
                    <p className="mt-2 text-xs text-slate-400">
                      {availableRoles.includes(item.name)
                        ? "Role available from backend"
                        : "Frontend prototype role"}
                    </p>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {page === "login" && (
          <div className="mx-auto max-w-md">
            <button
              onClick={() => setPage("roles")}
              className="mb-8 text-sm font-medium text-slate-500 hover:text-indigo-600"
            >
              ← Change role
            </button>

            <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm md:p-9">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-3xl">
                {roles.find((item) => item.name === role)?.icon}
              </div>

              <p className="mt-6 text-sm font-semibold uppercase tracking-widest text-indigo-600">
                CampusIQ access
              </p>

              <h1 className="mt-2 text-3xl font-bold">{role} Login</h1>

              <p className="mt-3 text-sm leading-6 text-slate-500">
                Enter your details to open the {role.toLowerCase()} dashboard.
              </p>

              <form onSubmit={handleLogin} className="mt-8 space-y-5">
                {role === "Faculty" && (
                  <div>
                    <label
                      htmlFor="facultyName"
                      className="mb-2 block text-sm font-medium text-slate-700"
                    >
                      Faculty name
                    </label>
                    <input
                      id="facultyName"
                      type="text"
                      required
                      autoComplete="name"
                      value={facultyName}
                      onChange={(event) => setFacultyName(event.target.value)}
                      placeholder="Enter your name as shown in the timetable"
                      className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                    />
                  </div>
                )}
                <div>
                  <label
                    htmlFor="email"
                    className="mb-2 block text-sm font-medium text-slate-700"
                  >
                    Email address
                  </label>

                  <input
                    id="email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@college.edu"
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="password"
                    className="mb-2 block text-sm font-medium text-slate-700"
                  >
                    Password
                  </label>

                  <input
                    id="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </div>

                <button type="submit" className={`${primaryButton} w-full`}>
                  Sign in →
                </button>
              </form>

              <p className="mt-5 text-xs leading-5 text-slate-500">
                Prototype sign-in only. Credentials are not verified by a
                server.
              </p>
            </div>
          </div>
        )}

        {page === "dashboard" && (
          <div>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold uppercase tracking-widest text-indigo-600">
                  CampusIQ workspace
                </p>

                <h1 className="mt-3 text-3xl font-bold md:text-4xl">
                  {role} Dashboard
                </h1>

                <p className="mt-2 text-slate-500">
                  Signed in as {signedInEmail}
                </p>
              </div>

              <button onClick={signOut} className={secondaryButton}>
                Sign out
              </button>
            </div>

            <section className="mt-8">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Campus at a glance</h2>
                <span className="text-xs text-slate-500">
                  {dashboardDataStatus}
                </span>
              </div>

              {dashboardStats ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {[
                      {
                        label: "Total Students",
                        value: dashboardStats.students.toLocaleString(),
                        icon: "🎓",
                      },
                      {
                        label: "Attendance Sessions",
                        value: dashboardStats.sessions.toLocaleString(),
                        icon: "📚",
                      },
                      {
                        label: "Official Attendance",
                        value: (
                          dashboardStats.present + dashboardStats.absent
                        ).toLocaleString(),
                        icon: "📋",
                      },
                      {
                        label: "Official Attendance Rate",
                        value:
                          dashboardStats.present + dashboardStats.absent > 0
                            ? `${(
                                (dashboardStats.present /
                                  (dashboardStats.present +
                                    dashboardStats.absent)) *
                                100
                              ).toFixed(1)}%`
                            : "—",
                        icon: "📊",
                      },
                    ].map((metric) => (
                      <div
                        key={metric.label}
                        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                      >
                        <div className="flex items-center justify-between">
                          <p className="text-sm text-slate-500">
                            {metric.label}
                          </p>
                          <span className="text-xl">{metric.icon}</span>
                        </div>
                        <p className="mt-3 text-3xl font-bold">
                          {metric.value}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-slate-500">
                    Official attendance uses Present and Absent records only.
                    Pending review: {dashboardStats.pending}. AI observations
                    are not counted as official attendance.
                  </p>
                </>
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
                  Campus metrics are unavailable. Check that the backend is
                  running, then return to the dashboard.
                </div>
              )}
            </section>

            <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {dashboardContent[role].map(([title, description]) => {
                const isStudentManagement =
                  role === "Administrator" &&
                  title === "Student Management";

                const isAIAttendanceReview =
                  role === "Administrator" &&
                  title === "AI Attendance Review";

                const isRosterEnrollment =
                  role === "Administrator" &&
                  title === "Roster & Face Enrollment";
                const isAttendanceComparison =
                  (role === "Administrator" || role === "Faculty") &&
                  title === "Attendance Comparison";
                const isManualAttendance =
                  role === "Faculty" && title === "Manual Attendance";
                const isClassTimetable =
                  (role === "Administrator" &&
                    (title === "Faculty & Classes" || title === "Timetable")) ||
                  (role === "Faculty" && title === "My Classes");
                const isFacultyDiscrepancies =
                  role === "Faculty" && title === "Discrepancies";

                const destination = isStudentManagement
                  ? "/students"
                  : isAIAttendanceReview
                    ? "/ai-attendance"
                    : isRosterEnrollment
                      ? "/roster-import"
                      : isAttendanceComparison || isFacultyDiscrepancies
                        ? "/attendance-comparison"
                        : isManualAttendance
                          ? "/manual-attendance"
                          : isClassTimetable
                            ? "/classes-timetable"
                            : null;

                return (
                  <div
                    key={title}
                    onClick={
                      destination
                        ? () => {
                            window.location.href = destination;
                          }
                        : undefined
                    }
                    onKeyDown={
                      destination
                        ? (event) => {
                            if (
                              event.key === "Enter" ||
                              event.key === " "
                            ) {
                              event.preventDefault();
                              window.location.href = destination;
                            }
                          }
                        : undefined
                    }
                    role={destination ? "link" : undefined}
                    tabIndex={destination ? 0 : undefined}
                    className={`rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-indigo-200 hover:shadow-md ${
                      destination
                        ? "cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        : ""
                    }`}
                  >
                    <div className="mb-4 h-1 w-10 rounded-full bg-indigo-500" />

                    <h2 className="text-lg font-semibold">{title}</h2>

                    <p className="mt-3 text-sm leading-6 text-slate-600">
                      {description}
                    </p>

                    <p className="mt-5 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">
                      {isStudentManagement
                        ? "Open student records →"
                        : isAIAttendanceReview
                          ? "Open AI attendance review →"
                          : isRosterEnrollment
                            ? "Open roster & face enrollment →"
                            : isAttendanceComparison
                              ? "Open manual vs AI comparison →"
                              : isManualAttendance
                                ? "Open manual attendance →"
                                : isFacultyDiscrepancies
                                  ? "Review attendance discrepancies →"
                                  : isClassTimetable
                                    ? "Open classes & timetable →"
                                    : "Planned module"}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="mt-8 rounded-2xl border border-indigo-100 bg-indigo-50 p-5">
              <h2 className="font-semibold text-indigo-950">
                Next development stage
              </h2>

              <p className="mt-2 text-sm leading-6 text-indigo-900/80">
                Connect real authentication, shared student records,
                secure authentication, faculty workflows, verified attendance and academic reports.
              </p>
            </div>
          </div>
        )}
      </section>

      <footer className="border-t border-slate-200 bg-white px-6 py-6 text-center text-xs text-slate-500">
        CampusIQ · AI-Based Smart Campus Management System
      </footer>
    </main>
  );
}
