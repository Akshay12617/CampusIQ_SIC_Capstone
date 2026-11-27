"use client";

import { BACKEND_URL as API } from "@/lib/api";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";


type Session = {
  id: number;
  class_name: string;
  subject: string;
  session_date: string;
  start_time: string;
  end_time: string;
};

type StudentRecord = {
  id: number;
  session_id: number;
  student_id: number;
  roll_number: string;
  full_name: string;
  class_name: string;
  status: "Present" | "Absent" | "Pending Review";
  notes: string | null;
};

type FinalizationPreview = {
  session_id: number;
  class_name: string;
  subject: string;
  session_date: string;
  roster_count: number;
  present_count: number;
  absent_count: number;
  pending_roll_numbers: string[];
  missing_manual_roll_numbers: string[];
  existing_official_records: number;
  official_discrepancies: {
    roll_number: string;
    official_status: string;
    faculty_status: string;
  }[];
  ready_to_finalize: boolean;
  already_finalized: boolean;
  finalized_at: string | null;
  important_note: string;
};

type AuditRecord = {
  roll_number: string;
  full_name: string;
  old_status: string | null;
  new_status: string;
  action: string;
  source: string;
  actor: string;
  created_at: string;
};

async function readResponse(response: Response) {
  const body = await response.text();
  let data: any = {};

  try {
    data = body ? JSON.parse(body) : {};
  } catch {
    data = { detail: body };
  }

  if (!response.ok) {
    throw new Error(data.detail || `Request failed (${response.status})`);
  }

  return data;
}

export default function ManualAttendancePage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [newClassName, setNewClassName] = useState("SIC02");
  const [newSubject, setNewSubject] = useState("");
  const [newSessionDate, setNewSessionDate] = useState("");

  useEffect(() => {
    const localToday = new Date();
    localToday.setMinutes(
      localToday.getMinutes() - localToday.getTimezoneOffset()
    );
    setNewSessionDate(localToday.toISOString().slice(0, 10));
  }, []);
  const [newStartTime, setNewStartTime] = useState("");
  const [newEndTime, setNewEndTime] = useState("");
  const [creatingSession, setCreatingSession] = useState(false);

  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [search, setSearch] = useState("");
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<FinalizationPreview | null>(null);
  const [auditRecords, setAuditRecords] = useState<AuditRecord[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [confirmFinalization, setConfirmFinalization] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  const selectedSession = sessions.find(
    (session) => String(session.id) === sessionId
  );

  
  async function createAttendanceSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreatingSession(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API}/api/attendance/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          class_name: newClassName.trim(),
          subject: newSubject.trim(),
          session_date: newSessionDate,
          start_time: newStartTime,
          end_time: newEndTime,
        }),
      });

      const created = (await readResponse(response)) as Session;
      setSessions((current) => [
        created,
        ...current.filter((session) => session.id !== created.id),
      ]);
      setSessionId(String(created.id));
      setMessage(
        `Attendance session #${created.id} created. Loading its student roster...`
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not create attendance session."
      );
    } finally {
      setCreatingSession(false);
    }
  }

const refreshRoster = useCallback(async (id: string) => {
    if (!id) {
      setStudents([]);
      return;
    }

    setLoadingRoster(true);
    setError("");
    setMessage("");
    setIsDirty(false);
    setPreview(null);
    setAuditRecords([]);
    setConfirmFinalization(false);

    try {
      const response = await fetch(
        `${API}/api/attendance/sessions/${id}/manual-attendance`,
        { cache: "no-store" }
      );

      const data = await readResponse(response);
      setStudents(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not load the student roster."
      );
      setStudents([]);
    } finally {
      setLoadingRoster(false);
    }
  }, []);

  const refreshFinalization = useCallback(async (id: string) => {
    if (!id) {
      setPreview(null);
      setAuditRecords([]);
      return;
    }

    try {
      const response = await fetch(
        `${API}/api/attendance/sessions/${id}/finalization-preview`,
        { cache: "no-store" }
      );
      const data = await readResponse(response);
      setPreview(data as FinalizationPreview);

      if (data.already_finalized) {
        const auditResponse = await fetch(
          `${API}/api/attendance/sessions/${id}/audit`,
          { cache: "no-store" }
        );
        const auditData = await readResponse(auditResponse);
        setAuditRecords(Array.isArray(auditData.records) ? auditData.records : []);
      } else {
        setAuditRecords([]);
      }
      setConfirmFinalization(false);
    } catch (e) {
      setPreview(null);
      setAuditRecords([]);
      setError(
        e instanceof Error ? e.message : "Could not load finalization preview."
      );
    }
  }, []);

  useEffect(() => {
    async function loadSessions() {
      setLoadingSessions(true);
      setError("");

      try {
        const response = await fetch(`${API}/api/attendance/sessions`, {
          cache: "no-store",
        });
        const data = await readResponse(response);
        const available = Array.isArray(data) ? data : [];

        setSessions(available);

        const requestedSessionId = new URLSearchParams(window.location.search).get("sessionId");
        const requestedSession = available.find(
          (session) => String(session.id) === requestedSessionId
        );

        if (requestedSession) {
          setSessionId(String(requestedSession.id));
        } else if (available.length > 0) {
          setSessionId(String(available[0].id));
        }
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : "Could not load attendance sessions."
        );
      } finally {
        setLoadingSessions(false);
      }
    }

    void loadSessions();
  }, []);

  useEffect(() => {
    if (sessionId) {
      void refreshRoster(sessionId);
    }
  }, [sessionId, refreshRoster]);

  useEffect(() => {
    if (sessionId) {
      void refreshFinalization(sessionId);
    } else {
      setPreview(null);
      setAuditRecords([]);
    }
  }, [sessionId, refreshFinalization]);

  function updateStatus(
    studentId: number,
    status: StudentRecord["status"]
  ) {
    setIsDirty(true);
    setStudents((current) =>
      current.map((student) =>
        student.student_id === studentId
          ? { ...student, status }
          : student
      )
    );
    setMessage("");
  }

  const presentCount = students.filter(
    (student) => student.status === "Present"
  ).length;

  const absentCount = students.filter(
    (student) => student.status === "Absent"
  ).length;

  const pendingCount = students.filter(
    (student) => student.status === "Pending Review"
  ).length;

  const visibleStudents = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return students;

    return students.filter(
      (student) =>
        student.full_name.toLowerCase().includes(term) ||
        student.roll_number.toLowerCase().includes(term)
    );
  }, [students, search]);

  async function saveAttendance() {
    if (!sessionId || students.length === 0) return;

    if (pendingCount > 0) {
      setError(
        `Mark all ${students.length} students Present or Absent before saving. ${pendingCount} are still pending.`
      );
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `${API}/api/attendance/sessions/${sessionId}/manual-attendance`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            records: students.map((student) => ({
              student_id: student.student_id,
              status: student.status,
              notes: student.notes,
            })),
          }),
        }
      );

      const result = await readResponse(response);

      setMessage(
        `${result.students_saved} student attendance records saved successfully. Official attendance was not changed.`
      );

      await refreshRoster(sessionId);
      await refreshFinalization(sessionId);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save faculty attendance."
      );
    } finally {
      setSaving(false);
    }
  }

  async function finalizeAttendance() {
    if (!sessionId || !preview?.ready_to_finalize || isDirty) return;

    setFinalizing(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `${API}/api/attendance/sessions/${sessionId}/finalize`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: true }),
        }
      );
      const result = await readResponse(response);
      setMessage(
        `Official attendance finalized: ${result.present_count} Present, ${result.absent_count} Absent. Audit history has been recorded.`
      );
      await refreshRoster(sessionId);
      await refreshFinalization(sessionId);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not finalize official attendance."
      );
    } finally {
      setFinalizing(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <a
              href="/"
              className="text-sm font-medium text-indigo-700 hover:underline"
            >
              ← Back to CampusIQ
            </a>
            <p className="mt-4 text-xs font-bold uppercase tracking-widest text-indigo-600">
              Faculty workspace
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">
              Manual Attendance
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              Mark each student's attendance using the class roster. These
              faculty entries remain separate from AI observations.
            </p>
          </div>

          <button
            onClick={() => {
              void (async () => {
                await refreshRoster(sessionId);
                await refreshFinalization(sessionId);
              })();
            }}
            disabled={!sessionId || loadingRoster || saving}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50"
          >
            Refresh roster
          </button>
        </header>

        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
          <strong>Attendance safeguard:</strong> Saving faculty attendance
          does not update AI observations or final official attendance.
          Faculty can compare both methods before confirming official records.
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {message && (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900"
          >
            {message}
          </div>
        )}

        <section className="rounded-xl border border-indigo-200 bg-white p-5 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Create a new attendance session</h2>
            <p className="mt-1 text-sm text-slate-600">
              Create a dated session for a class. This is separate from the weekly timetable.
            </p>
          </div>

          <form
            onSubmit={(event) => void createAttendanceSession(event)}
            className="grid gap-4 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="new-class" className="block text-sm font-medium text-slate-700">
                Class / section
              </label>
              <input
                id="new-class"
                value={newClassName}
                onChange={(event) => setNewClassName(event.target.value)}
                required
                maxLength={50}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="new-subject" className="block text-sm font-medium text-slate-700">
                Subject
              </label>
              <input
                id="new-subject"
                value={newSubject}
                onChange={(event) => setNewSubject(event.target.value)}
                required
                maxLength={120}
                placeholder="Enter the subject for this session"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="new-session-date" className="block text-sm font-medium text-slate-700">
                Session date
              </label>
              <input
                id="new-session-date"
                type="date"
                value={newSessionDate}
                onChange={(event) => setNewSessionDate(event.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="new-start-time" className="block text-sm font-medium text-slate-700">
                  Start time
                </label>
                <input
                  id="new-start-time"
                  type="time"
                  value={newStartTime}
                  onChange={(event) => setNewStartTime(event.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="new-end-time" className="block text-sm font-medium text-slate-700">
                  End time
                </label>
                <input
                  id="new-end-time"
                  type="time"
                  value={newEndTime}
                  onChange={(event) => setNewEndTime(event.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={creatingSession}
                className="rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {creatingSession ? "Creating session..." : "Create and select session"}
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <label
            htmlFor="session"
            className="block text-sm font-semibold text-slate-700"
          >
            Attendance session
          </label>

          <select
            id="session"
            value={sessionId}
            onChange={(event) => setSessionId(event.target.value)}
            disabled={loadingSessions || saving}
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-sm outline-none focus:border-indigo-500 sm:max-w-2xl"
          >
            <option value="">
              {loadingSessions ? "Loading sessions..." : "Select a session"}
            </option>
            {sessions.map((session) => (
              <option key={session.id} value={session.id}>
                #{session.id} · {session.class_name} · {session.subject} ·{" "}
                {session.session_date} · {session.start_time.slice(0, 5)}–
                {session.end_time.slice(0, 5)}
              </option>
            ))}
          </select>

          {selectedSession && (
            <>
              <p className="mt-3 text-xs text-slate-500">
                Selected: {selectedSession.class_name} · {selectedSession.subject}
                {" · "}
                {selectedSession.session_date}
              </p>
              <a
                href={`/recorded-video?sessionId=${selectedSession.id}`}
                className="mt-4 inline-flex rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Process Recorded Video for This Session
              </a>
            </>
          )}
        </section>

        <section className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs text-slate-500">Total students</p>
            <p className="mt-2 text-2xl font-bold">{students.length}</p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-white p-4">
            <p className="text-xs text-slate-500">Present</p>
            <p className="mt-2 text-2xl font-bold text-emerald-700">
              {presentCount}
            </p>
          </div>
          <div className="rounded-xl border border-red-200 bg-white p-4">
            <p className="text-xs text-slate-500">Absent</p>
            <p className="mt-2 text-2xl font-bold text-red-700">
              {absentCount}
            </p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-white p-4">
            <p className="text-xs text-slate-500">Pending</p>
            <p className="mt-2 text-2xl font-bold text-amber-700">
              {pendingCount}
            </p>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <div>
              <h2 className="text-lg font-semibold">Student roster</h2>
              <p className="mt-1 text-xs text-slate-500">
                Select Present or Absent for every student.
              </p>
            </div>

            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name or roll number"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 sm:w-72"
            />
          </div>

          {loadingSessions || loadingRoster ? (
            <p className="p-8 text-center text-sm text-slate-500">
              Loading student roster...
            </p>
          ) : !sessionId ? (
            <p className="p-8 text-center text-sm text-slate-500">
              Select an attendance session to load its roster.
            </p>
          ) : visibleStudents.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              No matching students found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-4">#</th>
                    <th className="px-5 py-4">Student</th>
                    <th className="px-5 py-4">Roll number</th>
                    <th className="px-5 py-4">Attendance status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleStudents.map((student, index) => (
                    <tr key={student.student_id}>
                      <td className="px-5 py-4 text-sm text-slate-400">
                        {index + 1}
                      </td>
                      <td className="px-5 py-4 text-sm font-semibold text-slate-800">
                        {student.full_name}
                      </td>
                      <td className="px-5 py-4 text-sm text-slate-600">
                        {student.roll_number}
                      </td>
                      <td className="px-5 py-4">
                        <select
                          value={student.status}
                          disabled={saving || !preview || preview.already_finalized}
                          onChange={(event) =>
                            updateStatus(
                              student.student_id,
                              event.target.value as StudentRecord["status"]
                            )
                          }
                          className={`min-w-40 rounded-lg border px-3 py-2 text-sm font-semibold outline-none disabled:opacity-60 ${
                            student.status === "Present"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                              : student.status === "Absent"
                                ? "border-red-200 bg-red-50 text-red-800"
                                : "border-amber-200 bg-amber-50 text-amber-800"
                          }`}
                        >
                          <option value="Pending Review">Select status</option>
                          <option value="Present">Present</option>
                          <option value="Absent">Absent</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 p-4">
            <p className="text-xs text-slate-500">
              {pendingCount === 0 && students.length > 0
                ? "All students have been marked."
                : `${pendingCount} student(s) still need a status.`}
            </p>

            <button
              onClick={() => void saveAttendance()}
              disabled={
                saving ||
                loadingRoster ||
                students.length === 0 ||
                pendingCount > 0 ||
                !preview || preview.already_finalized
              }
              className="rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? "Saving attendance..." : "Save faculty attendance"}
            </button>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h2 className="text-lg font-semibold">Review and finalize official attendance</h2>
            <p className="mt-1 text-sm text-slate-600">
              Review the saved faculty records and any differences from existing official records before publishing.
            </p>
          </div>

          {!sessionId ? (
            <p className="text-sm text-slate-500">Select a session to view its finalization status.</p>
          ) : !preview ? (
            <p className="text-sm text-slate-500">Loading finalization preview...</p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Faculty Present</p>
                  <p className="mt-1 text-xl font-bold text-emerald-700">{preview.present_count}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Faculty Absent</p>
                  <p className="mt-1 text-xl font-bold text-red-700">{preview.absent_count}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Official differences</p>
                  <p className="mt-1 text-xl font-bold">{preview.official_discrepancies.length}</p>
                </div>
              </div>

              {preview.already_finalized ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                  <p className="font-semibold text-emerald-900">Official attendance finalized</p>
                  <p className="mt-1 text-sm text-emerald-800">
                    Finalized at: {preview.finalized_at ? new Date(preview.finalized_at).toLocaleString() : "Recorded"}
                  </p>
                  <p className="mt-1 text-sm text-emerald-800">
                    This session is locked against further manual edits.
                  </p>
                </div>
              ) : (
                <>
                  {(preview.pending_roll_numbers.length > 0 || preview.missing_manual_roll_numbers.length > 0) && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                      <p className="font-semibold">Finalization is not available yet</p>
                      {preview.pending_roll_numbers.length > 0 && (
                        <p className="mt-1">
                          Pending review: {preview.pending_roll_numbers.join(", ")}
                        </p>
                      )}
                      {preview.missing_manual_roll_numbers.length > 0 && (
                        <p className="mt-1">
                          Missing faculty records: {preview.missing_manual_roll_numbers.join(", ")}
                        </p>
                      )}
                    </div>
                  )}

                  {preview.official_discrepancies.length > 0 && (
                    <div className="rounded-lg border border-amber-200 p-4">
                      <p className="font-semibold text-slate-900">Differences from existing official records</p>
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full min-w-[440px] text-left text-sm">
                          <thead className="text-xs uppercase text-slate-500">
                            <tr>
                              <th className="py-2 pr-4">Roll number</th>
                              <th className="py-2 pr-4">Existing official</th>
                              <th className="py-2">Faculty saved</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {preview.official_discrepancies.map((item) => (
                              <tr key={item.roll_number}>
                                <td className="py-2 pr-4">{item.roll_number}</td>
                                <td className="py-2 pr-4">{item.official_status}</td>
                                <td className="py-2">{item.faculty_status}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <p className="text-xs text-slate-500">{preview.important_note}</p>

                  {isDirty && (
                    <p className="text-sm text-amber-800">
                      You have unsaved changes. Save faculty attendance and refresh this preview before finalizing.
                    </p>
                  )}

                  <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-4 text-sm">
                    <input
                      type="checkbox"
                      checked={confirmFinalization}
                      onChange={(event) => setConfirmFinalization(event.target.checked)}
                      disabled={!preview.ready_to_finalize || isDirty || finalizing}
                      className="mt-1 h-4 w-4"
                    />
                    <span>
                      I have reviewed the faculty attendance and any differences above. I explicitly confirm publishing these faculty records as the official attendance for this session.
                    </span>
                  </label>

                  <button
                    onClick={() => void finalizeAttendance()}
                    disabled={
                      !preview.ready_to_finalize ||
                      isDirty ||
                      !confirmFinalization ||
                      finalizing ||
                      saving
                    }
                    className="rounded-lg bg-emerald-700 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {finalizing ? "Finalizing..." : "Finalize official attendance"}
                  </button>
                </>
              )}

              {preview.already_finalized && auditRecords.length > 0 && (
                <div>
                  <h3 className="font-semibold">Attendance audit history</h3>
                  <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full min-w-[620px] text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-3">Student</th>
                          <th className="px-3 py-3">Previous</th>
                          <th className="px-3 py-3">Published</th>
                          <th className="px-3 py-3">Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {auditRecords.map((record) => (
                          <tr key={record.roll_number}>
                            <td className="px-3 py-3">
                              <span className="font-medium">{record.full_name}</span>
                              <span className="block text-xs text-slate-500">{record.roll_number}</span>
                            </td>
                            <td className="px-3 py-3">{record.old_status ?? "No previous record"}</td>
                            <td className="px-3 py-3">{record.new_status}</td>
                            <td className="px-3 py-3">{record.source}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    Actor label: unverified prototype user. The current prototype does not authenticate faculty identity.
                  </p>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
