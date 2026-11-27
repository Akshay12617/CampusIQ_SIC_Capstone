"use client";

import { STUDENTS_API_URL as API, AI_SERVICE_URL as AI_API } from "@/lib/api";

import { useCallback, useEffect, useState } from "react";

type Student = {
  id: number;
  roll_number: string;
  full_name: string;
  email: string | null;
  department: string;
  class_name: string;
};

type Enrollment = {
  roll_number: string;
  source_count: number;
  created_at: string;
};

type StudentForm = {
  roll_number: string;
  full_name: string;
  email: string;
  department: string;
  class_name: string;
};


const emptyForm: StudentForm = {
  roll_number: "",
  full_name: "",
  email: "",
  department: "",
  class_name: "",
};

const inputClass =
  "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

function normalizeRoll(roll: string) {
  return roll.trim().toUpperCase();
}

export default function StudentsPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [form, setForm] = useState<StudentForm>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [aiError, setAiError] = useState("");
  const [notice, setNotice] = useState("");

  const loadStudents = useCallback(async () => {
    setLoading(true);
    setError("");
    setAiError("");

    const [studentResult, enrollmentResult] = await Promise.allSettled([
      fetch(API),
      fetch(`${AI_API}/enrollments`),
    ]);

    if (studentResult.status === "fulfilled") {
      try {
        const response = studentResult.value;

        if (!response.ok) {
          throw new Error("Unable to load student records.");
        }

        setStudents(await response.json());
      } catch {
        setError(
          "Cannot load student records. Check that the main backend is running on port 8001."
        );
      }
    } else {
      setError(
        "Cannot connect to the main backend. Check that port 8001 is running."
      );
    }

    if (enrollmentResult.status === "fulfilled") {
      try {
        const response = enrollmentResult.value;

        if (!response.ok) {
          throw new Error("AI enrollment request failed.");
        }

        const data: Enrollment[] = await response.json();
        setEnrollments(data);
      } catch {
        setAiError(
          "Face enrollment service could not provide its records. Check the AI service on port 8002."
        );
        setEnrollments([]);
      }
    } else {
      setAiError(
        "Face enrollment service is unavailable. Student profiles are still loaded independently."
      );
      setEnrollments([]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  function changeField(field: keyof StudentForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function editStudent(student: Student) {
    setEditingId(student.id);
    setForm({
      roll_number: student.roll_number,
      full_name: student.full_name,
      email: student.email ?? "",
      department: student.department,
      class_name: student.class_name,
    });
    setNotice("");
    setError("");
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
    setError("");
  }

  async function saveStudent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");

    const payload = {
      roll_number: form.roll_number.trim(),
      full_name: form.full_name.trim(),
      email: form.email.trim() || null,
      department: form.department.trim(),
      class_name: form.class_name.trim(),
    };

    try {
      const response = await fetch(
        editingId === null ? API : `${API}/${editingId}`,
        {
          method: editingId === null ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(
          typeof data?.detail === "string"
            ? data.detail
            : "Unable to save student. Check the details and try again."
        );
      }

      setNotice(
        editingId === null
          ? "Student added successfully."
          : "Student updated successfully."
      );

      setForm(emptyForm);
      setEditingId(null);
      await loadStudents();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save student."
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteStudent(student: Student) {
    if (
      !window.confirm(
        `Delete ${student.full_name} (${student.roll_number})?`
      )
    ) {
      return;
    }

    setError("");
    setNotice("");

    try {
      const response = await fetch(`${API}/${student.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(
          typeof data?.detail === "string"
            ? data.detail
            : "Unable to delete student."
        );
      }

      if (editingId === student.id) {
        cancelEdit();
      }

      setNotice("Student deleted successfully.");
      await loadStudents();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete student."
      );
    }
  }

  const enrollmentMap = new Map(
    enrollments.map((item) => [
      normalizeRoll(item.roll_number),
      item,
    ])
  );

  const rosterRolls = new Set(
    students.map((student) => normalizeRoll(student.roll_number))
  );

  const unmatchedEnrollments = enrollments.filter(
    (item) => !rosterRolls.has(normalizeRoll(item.roll_number))
  );

  const filtered = students.filter((student) =>
    [
      student.roll_number,
      student.full_name,
      student.email ?? "",
      student.department,
      student.class_name,
      enrollmentMap.has(normalizeRoll(student.roll_number))
        ? "enrolled"
        : "not enrolled",
    ]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  );

  const enrolledCount = students.filter((student) =>
    enrollmentMap.has(normalizeRoll(student.roll_number))
  ).length;

  const notEnrolledCount = students.length - enrolledCount;
  const departments = new Set(students.map((s) => s.department)).size;
  const classes = new Set(students.map((s) => s.class_name)).size;

  return (
    <main className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <a href="/" className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-lg font-bold text-white">
              C
            </div>
            <div>
              <p className="text-lg font-bold text-slate-900">CampusIQ</p>
              <p className="text-xs text-slate-500">
                Smart Campus Management
              </p>
            </div>
          </a>

          <a
            href="/"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
          >
            ← Dashboard
          </a>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
        <p className="mb-2 text-sm font-semibold text-indigo-600">
          ADMINISTRATION / STUDENTS
        </p>

        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Student Management
        </h1>

        <p className="mt-2 text-sm text-slate-500 sm:text-base">
          Manage student profiles and monitor their AI face-enrollment status.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {aiError && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
          >
            {aiError}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
          >
            {notice}
          </div>
        )}

        <section className="my-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              label: "Total students",
              value: students.length,
              description: "Main student database",
            },
            {
              label: "Face enrolled",
              value: enrolledCount,
              description: "Matching AI enrollments",
            },
            {
              label: "Not face enrolled",
              value: notEnrolledCount,
              description: "Students without AI enrollment",
            },
            {
              label: "Unmatched AI records",
              value: unmatchedEnrollments.length,
              description: "AI enrollments without a profile",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <p className="text-sm text-slate-500">{item.label}</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">
                {loading ? "—" : item.value}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {item.description}
              </p>
            </div>
          ))}
        </section>

        <section className="mb-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <h2 className="text-lg font-bold text-slate-900">
            {editingId === null ? "Add a student" : "Edit student"}
          </h2>

          <p className="mb-5 mt-1 text-sm text-slate-500">
            Fields marked * are required.
          </p>

          <form
            onSubmit={saveStudent}
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <label className="text-sm font-medium">
              Roll number *
              <input
                className={inputClass}
                value={form.roll_number}
                disabled={editingId !== null}
                onChange={(e) => changeField("roll_number", e.target.value)}
                placeholder="e.g. CSE002"
                required
                maxLength={30}
              />
            </label>

            <label className="text-sm font-medium">
              Full name *
              <input
                className={inputClass}
                value={form.full_name}
                onChange={(e) => changeField("full_name", e.target.value)}
                placeholder="Student full name"
                required
                maxLength={120}
              />
            </label>

            <label className="text-sm font-medium">
              Email
              <input
                className={inputClass}
                type="email"
                value={form.email}
                onChange={(e) => changeField("email", e.target.value)}
                placeholder="student@example.com"
                maxLength={150}
              />
            </label>

            <label className="text-sm font-medium">
              Department *
              <input
                className={inputClass}
                value={form.department}
                onChange={(e) => changeField("department", e.target.value)}
                placeholder="Computer Science"
                required
                maxLength={100}
              />
            </label>

            <label className="text-sm font-medium">
              Class *
              <input
                className={inputClass}
                value={form.class_name}
                onChange={(e) => changeField("class_name", e.target.value)}
                placeholder="CSE-A"
                required
                maxLength={50}
              />
            </label>

            <div className="flex flex-wrap items-end gap-2">
              <button
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving
                  ? "Saving..."
                  : editingId === null
                    ? "+ Add student"
                    : "Save changes"}
              </button>

              {editingId !== null && (
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm hover:bg-slate-50"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Student directory
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {filtered.length} of {students.length} students
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                className={`${inputClass} sm:w-72`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search students..."
                aria-label="Search students"
              />

              <button
                type="button"
                onClick={() => void loadStudents()}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
              >
                ↻ Refresh
              </button>
            </div>
          </div>

          {loading ? (
            <p className="p-10 text-center text-sm text-slate-500">
              Loading student and face-enrollment records...
            </p>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center">
              <p className="font-semibold text-slate-700">
                No students found
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Try another search or add a student above.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-4">Student</th>
                    <th className="px-5 py-4">Roll number</th>
                    <th className="px-5 py-4">Department</th>
                    <th className="px-5 py-4">Class</th>
                    <th className="px-5 py-4">Face enrollment</th>
                    <th className="px-5 py-4">Images used</th>
                    <th className="px-5 py-4 text-right">Actions</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {filtered.map((student) => {
                    const enrollment = enrollmentMap.get(
                      normalizeRoll(student.roll_number)
                    );

                    return (
                      <tr key={student.id} className="hover:bg-slate-50">
                        <td className="px-5 py-4">
                          <p className="font-semibold">
                            {student.full_name}
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            {student.email || "No email"}
                          </p>
                        </td>

                        <td className="px-5 py-4">
                          <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700">
                            {student.roll_number}
                          </span>
                        </td>

                        <td className="px-5 py-4 text-slate-600">
                          {student.department}
                        </td>

                        <td className="px-5 py-4 text-slate-600">
                          {student.class_name}
                        </td>

                        <td className="px-5 py-4">
                          {enrollment ? (
                            <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                              ✓ Enrolled
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                              Not enrolled
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4 text-slate-600">
                          {enrollment
                            ? enrollment.source_count
                            : "—"}
                        </td>

                        <td className="px-5 py-4">
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => editStudent(student)}
                              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-indigo-50"
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => void deleteStudent(student)}
                              className="rounded-lg border border-red-100 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="mt-8 overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm">
          <div className="border-b border-amber-100 bg-amber-50 p-5 sm:p-6">
            <h2 className="text-lg font-bold text-slate-900">
              AI enrollments without student profiles
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              These roll numbers exist in the face-enrollment database but
              have no matching profile in the main student database.
            </p>
          </div>

          {loading ? (
            <p className="p-6 text-sm text-slate-500">
              Checking unmatched enrollments...
            </p>
          ) : unmatchedEnrollments.length === 0 ? (
            <p className="p-6 text-sm text-emerald-700">
              ✓ All AI enrollment records have matching student profiles.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[500px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Roll number</th>
                    <th className="px-5 py-3">Images used</th>
                    <th className="px-5 py-3">Enrollment date</th>
                    <th className="px-5 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {unmatchedEnrollments.map((item) => (
                    <tr key={item.roll_number}>
                      <td className="px-5 py-4 font-semibold text-indigo-700">
                        {item.roll_number}
                      </td>
                      <td className="px-5 py-4">
                        {item.source_count}
                      </td>
                      <td className="px-5 py-4 text-slate-600">
                        {item.created_at
                          ? new Date(item.created_at).toLocaleString()
                          : "Not available"}
                      </td>
                      <td className="px-5 py-4">
                        <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                          Profile missing
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="mt-5 text-center text-xs text-slate-400">
          CampusIQ · Student profiles and face enrollment matched by roll number
        </p>
      </div>
    </main>
  );
}
