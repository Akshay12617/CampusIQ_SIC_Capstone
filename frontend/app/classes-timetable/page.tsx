"use client";

import { BACKEND_URL as API } from "@/lib/api";

import { useCallback, useEffect, useState } from "react";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type CampusClass = {
  id: number;
  class_name: string;
  department: string;
  section: string;
  academic_year: string;
};

type Entry = {
  id: number;
  class_name: string;
  subject: string;
  faculty_name: string;
  room: string;
  day_of_week: string;
  start_time: string;
  end_time: string;
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "11px 12px",
  border: "1px solid #d1d5db",
  borderRadius: 9,
  background: "white",
  color: "#111827",
  fontSize: 14,
};

const buttonStyle: React.CSSProperties = {
  padding: "10px 15px",
  border: 0,
  borderRadius: 9,
  background: "#2563eb",
  color: "white",
  fontWeight: 600,
  cursor: "pointer",
};

export default function ClassesTimetablePage() {
  const [role, setRole] = useState("");
  const [facultyName, setFacultyName] = useState("");
  const [classes, setClasses] = useState<CampusClass[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selectedClass, setSelectedClass] = useState("");
  const [selectedDay, setSelectedDay] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attendanceStartingId, setAttendanceStartingId] = useState<number | null>(null);

  const [classForm, setClassForm] = useState({
    class_name: "",
    department: "",
    section: "",
    academic_year: "",
  });

  const [entryForm, setEntryForm] = useState({
    class_name: "",
    subject: "",
    faculty_name: "",
    room: "",
    day_of_week: "Monday",
    start_time: "08:50",
    end_time: "09:40",
  });

  const loadData = useCallback(async () => {
    try {
      const results = await Promise.all([
        fetch(`${API}/api/classes`),
        fetch(`${API}/api/timetable`),
      ]);
      const classResponse = results[0];
      const timetableResponse = results[1];

      if (classResponse.ok === false || timetableResponse.ok === false) {
        throw new Error("The API could not load classes or timetable entries.");
      }

      const classData: CampusClass[] = await classResponse.json();
      const timetableData: Entry[] = await timetableResponse.json();

      setClasses(classData);
      setEntries(timetableData);

      if (classData.length > 0) {
        setEntryForm((old) => ({
          ...old,
          class_name: classData.some((item) => item.class_name === old.class_name)
            ? old.class_name
            : classData[0].class_name,
        }));
      }
    } catch {
      setError("Cannot connect to the backend. Check that port 8001 is running.");
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);


  useEffect(() => {
    try {
      const saved = localStorage.getItem("campusiq-session");
      const session = saved ? JSON.parse(saved) : null;
      setRole(typeof session?.role === "string" ? session.role : "Unknown");
      setFacultyName(typeof session?.facultyName === "string" ? session.facultyName.trim() : "");
    } catch {
      setRole("Unknown");
    }
  }, []);

  async function getError(response: Response) {
    try {
      const data = await response.json();
      if (typeof data.detail === "string") return data.detail;
      return JSON.stringify(data.detail ?? data);
    } catch {
      return `Request failed (${response.status}).`;
    }
  }

  async function createClass(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API}/api/classes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(classForm),
      });

      if (response.ok === false) throw new Error(await getError(response));

      const created: CampusClass = await response.json();
      setClasses((old) => [...old, created].sort((a, b) => a.class_name.localeCompare(b.class_name)));
      setSelectedClass(created.class_name);
      setEntryForm((old) => ({ ...old, class_name: created.class_name }));
      setClassForm({ class_name: "", department: "", section: "", academic_year: "" });
      setMessage(`Class ${created.class_name} created successfully.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create class.");
    } finally {
      setBusy(false);
    }
  }

  async function createEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API}/api/timetable`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entryForm),
      });

      if (response.ok === false) throw new Error(await getError(response));

      setMessage("Timetable entry saved successfully.");
      await loadData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save timetable entry.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteEntry(id: number) {
    const confirmed = window.confirm("Delete this timetable entry?");
    if (confirmed === false) return;

    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API}/api/timetable/${id}`, { method: "DELETE" });
      if (response.ok === false) throw new Error(await getError(response));
      setEntries((old) => old.filter((entry) => entry.id !== id));
      setMessage("Timetable entry deleted.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete entry.");
    }
  }

  async function startAttendance(entry: Entry) {
    setAttendanceStartingId(entry.id);
    setError("");
    setMessage("");

    try {
      const now = new Date();
      const sessionDate = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, "0"),
        String(now.getDate()).padStart(2, "0"),
      ].join("-");

      async function findExistingSession() {
        const response = await fetch(`${API}/api/attendance/sessions`, {
          cache: "no-store",
        });
        if (!response.ok) throw new Error(await getError(response));

        const available: Array<{
          id: number;
          class_name: string;
          subject: string;
          session_date: string;
          start_time: string;
        }> = await response.json();

        return available.find((session) =>
          session.class_name === entry.class_name &&
          session.subject === entry.subject &&
          String(session.session_date).slice(0, 10) === sessionDate &&
          session.start_time.slice(0, 5) === entry.start_time.slice(0, 5)
        );
      }

      let session = await findExistingSession();

      if (!session) {
        const response = await fetch(`${API}/api/attendance/sessions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            class_name: entry.class_name,
            subject: entry.subject,
            session_date: sessionDate,
            start_time: entry.start_time,
            end_time: entry.end_time,
          }),
        });

        if (response.status === 409) {
          session = await findExistingSession();
        } else if (!response.ok) {
          throw new Error(await getError(response));
        } else {
          session = await response.json();
        }
      }

      if (!session) {
        throw new Error("The attendance session could not be found or created. Please refresh and try again.");
      }

      window.location.href = `/manual-attendance?sessionId=${session.id}`;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start attendance.");
      setAttendanceStartingId(null);
    }
  }

  const visibleEntries = entries.filter((entry) => {
    const classMatches = selectedClass === "" || entry.class_name === selectedClass;
    const dayMatches = selectedDay === "" || entry.day_of_week === selectedDay;
    const facultyMatches = role !== "Faculty" || entry.faculty_name.trim().toLowerCase() === facultyName.toLowerCase();
    return classMatches && dayMatches && facultyMatches;
  });

  return (
    <main style={{ maxWidth: 1180, margin: "0 auto", padding: "30px 20px 60px", color: "#111827" }}>
      <a href="/" style={{ color: "#2563eb", textDecoration: "none", fontSize: 14 }}>
        ← Back to Dashboard
      </a>

      <header style={{ margin: "22px 0 26px" }}>
        <p style={{ color: "#2563eb", fontSize: 12, fontWeight: 700, letterSpacing: 1.5 }}>
          CAMPUSIQ · ACADEMIC MANAGEMENT
        </p>
        <h1 style={{ fontSize: 32, fontWeight: 750, margin: "8px 0" }}>Classes &amp; Timetable</h1>
        <p style={{ color: "#6b7280", margin: 0 }}>
          {role === "Faculty" ? "View the weekly teaching timetable." : "Create classes, schedule sessions, and manage weekly teaching hours."}
        </p>
      </header>

      {message && (
        <div role="status" style={{ padding: 13, borderRadius: 9, background: "#ecfdf5", color: "#166534", marginBottom: 16 }}>
          {message}
        </div>
      )}
      {error && (
        <div role="alert" style={{ padding: 13, borderRadius: 9, background: "#fef2f2", color: "#b91c1c", marginBottom: 16 }}>
          {error}
        </div>
      )}

      {role === "Administrator" && (
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 20 }}>
        <section style={{ border: "1px solid #e5e7eb", borderRadius: 16, padding: 22 }}>
          <h2 style={{ fontSize: 20, margin: "0 0 6px" }}>Create a class</h2>
          <p style={{ color: "#6b7280", fontSize: 13, marginBottom: 20 }}>Add the class before scheduling its timetable.</p>
          <form onSubmit={createClass} style={{ display: "grid", gap: 13 }}>
            {([
              ["class_name", "Class name", "e.g. CSE-A"],
              ["department", "Department", "e.g. Computer Science"],
              ["section", "Section", "e.g. A"],
              ["academic_year", "Academic year", "e.g. 2026-2027"],
            ] as const).map(([field, label, placeholder]) => (
              <label key={field} style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 600 }}>
                {label}
                <input
                  required
                  maxLength={field === "department" ? 100 : field === "section" ? 30 : field === "class_name" ? 50 : 20}
                  placeholder={placeholder}
                  value={classForm[field]}
                  onChange={(event) => setClassForm((old) => ({ ...old, [field]: event.target.value }))}
                  style={inputStyle}
                />
              </label>
            ))}
            <button type="submit" disabled={busy} style={{ ...buttonStyle, marginTop: 5, opacity: busy ? 0.65 : 1 }}>
              {busy ? "Saving…" : "Create class"}
            </button>
          </form>

          <h3 style={{ fontSize: 15, marginTop: 25 }}>Existing classes ({classes.length})</h3>
          {classes.length === 0 ? (
            <p style={{ color: "#6b7280", fontSize: 13 }}>No classes yet. Create your first class above.</p>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {classes.map((item) => (
                <div key={item.id} style={{ border: "1px solid #e5e7eb", borderRadius: 9, padding: 11 }}>
                  <strong>{item.class_name}</strong>
                  <div style={{ color: "#6b7280", fontSize: 12, marginTop: 4 }}>
                    {item.department} · Section {item.section} · {item.academic_year}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section style={{ border: "1px solid #e5e7eb", borderRadius: 16, padding: 22 }}>
          <h2 style={{ fontSize: 20, margin: "0 0 6px" }}>Schedule a session</h2>
          <p style={{ color: "#6b7280", fontSize: 13, marginBottom: 20 }}>
            Conflicts in class, faculty, or room schedules are checked by the backend.
          </p>
          {classes.length === 0 ? (
            <p style={{ padding: 15, borderRadius: 9, background: "#fffbeb", color: "#92400e", fontSize: 14 }}>
              Create a class first, then return here to schedule a session.
            </p>
          ) : (
            <form onSubmit={createEntry} style={{ display: "grid", gap: 13 }}>
              <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 600 }}>
                Class
                <select required value={entryForm.class_name} onChange={(event) => setEntryForm((old) => ({ ...old, class_name: event.target.value }))} style={inputStyle}>
                  {classes.map((item) => <option key={item.id} value={item.class_name}>{item.class_name}</option>)}
                </select>
              </label>
              {([
                ["subject", "Subject", "e.g. Data Structures"],
                ["faculty_name", "Faculty name", "e.g. Dr. Sharma"],
                ["room", "Room / Lab", "e.g. Room 204"],
              ] as const).map(([field, label, placeholder]) => (
                <label key={field} style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 600 }}>
                  {label}
                  <input required maxLength={field === "subject" || field === "faculty_name" ? 120 : 50} placeholder={placeholder} value={entryForm[field]} onChange={(event) => setEntryForm((old) => ({ ...old, [field]: event.target.value }))} style={inputStyle} />
                </label>
              ))}
              <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 600 }}>
                Day
                <select value={entryForm.day_of_week} onChange={(event) => setEntryForm((old) => ({ ...old, day_of_week: event.target.value }))} style={inputStyle}>
                  {DAYS.map((day) => <option key={day}>{day}</option>)}
                </select>
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 600 }}>
                  Start time
                  <input type="time" required value={entryForm.start_time} onChange={(event) => setEntryForm((old) => ({ ...old, start_time: event.target.value }))} style={inputStyle} />
                </label>
                <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 600 }}>
                  End time
                  <input type="time" required value={entryForm.end_time} onChange={(event) => setEntryForm((old) => ({ ...old, end_time: event.target.value }))} style={inputStyle} />
                </label>
              </div>
              <button type="submit" disabled={busy} style={{ ...buttonStyle, marginTop: 5, opacity: busy ? 0.65 : 1 }}>
                {busy ? "Saving…" : "Add timetable entry"}
              </button>
            </form>
          )}
        </section>
      </div>
      )}

      <section style={{ border: "1px solid #e5e7eb", borderRadius: 16, padding: 22, marginTop: 22 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 20, margin: 0 }}>Weekly timetable</h2>
            <p style={{ color: "#6b7280", fontSize: 13 }}>Saved entries from the CampusIQ backend.</p>
          </div>
          <button type="button" onClick={() => void loadData()} style={{ ...buttonStyle, background: "#374151" }}>Refresh</button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "14px 0 18px" }}>
          <select aria-label="Filter by class" value={selectedClass} onChange={(event) => setSelectedClass(event.target.value)} style={{ ...inputStyle, width: "auto", minWidth: 160 }}>
            <option value="">All classes</option>
            {classes.map((item) => <option key={item.id} value={item.class_name}>{item.class_name}</option>)}
          </select>
          <select aria-label="Filter by day" value={selectedDay} onChange={(event) => setSelectedDay(event.target.value)} style={{ ...inputStyle, width: "auto", minWidth: 160 }}>
            <option value="">All days</option>
            {DAYS.map((day) => <option key={day}>{day}</option>)}
          </select>
        </div>

        {visibleEntries.length === 0 ? (
          <p style={{ color: "#6b7280", padding: "16px 0" }}>No timetable entries match these filters.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "#f9fafb" }}>
                  {(role === "Administrator" || role === "Faculty" ? ["Day", "Time", "Class", "Subject", "Faculty", "Room", "Action"] : ["Day", "Time", "Class", "Subject", "Faculty", "Room"]).map((heading) => (
                    <th key={heading} style={{ padding: 12, borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap" }}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td style={{ padding: 12, borderBottom: "1px solid #e5e7eb" }}>{entry.day_of_week}</td>
                    <td style={{ padding: 12, borderBottom: "1px solid #e5e7eb", whiteSpace: "nowrap" }}>{entry.start_time.slice(0, 5)}–{entry.end_time.slice(0, 5)}</td>
                    <td style={{ padding: 12, borderBottom: "1px solid #e5e7eb" }}>{entry.class_name}</td>
                    <td style={{ padding: 12, borderBottom: "1px solid #e5e7eb" }}>{entry.subject}</td>
                    <td style={{ padding: 12, borderBottom: "1px solid #e5e7eb" }}>{entry.faculty_name}</td>
                    <td style={{ padding: 12, borderBottom: "1px solid #e5e7eb" }}>{entry.room}</td>
                    {role === "Administrator" && (
                    <td style={{ padding: 12, borderBottom: "1px solid #e5e7eb" }}>
                      <button type="button" onClick={() => void deleteEntry(entry.id)} style={{ ...buttonStyle, background: "#b91c1c", padding: "7px 10px" }}>Delete</button>
                    </td>
                    )}
                    {role === "Faculty" && (
                    <td style={{ padding: 12, borderBottom: "1px solid #e5e7eb" }}>
                      <button
                        type="button"
                        disabled={attendanceStartingId !== null}
                        onClick={() => void startAttendance(entry)}
                        style={{ ...buttonStyle, padding: "7px 10px", opacity: attendanceStartingId !== null ? 0.65 : 1 }}
                      >
                        {attendanceStartingId === entry.id ? "Opening..." : "Start Attendance"}
                      </button>
                    </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
