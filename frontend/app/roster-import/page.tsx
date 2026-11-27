"use client";

import { BACKEND_API_URL as API, AI_SERVICE_URL as AI } from "@/lib/api";

import { useEffect, useMemo, useState } from "react";


type Student = {
  id?: number;
  roll_number: string;
  full_name: string;
  email?: string | null;
  department: string;
  class_name: string;
};

type Enrollment = {
  roll_number: string;
  source_count?: number;
  created_at?: string;
};

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  text = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i++) {
    const c = text[i];

    if (c === '"' && quoted && text[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (c === '"') {
      quoted = !quoted;
    } else if (c === "," && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += c;
    }
  }

  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function message(data: any, fallback: string) {
  if (typeof data?.detail === "string") return data.detail;
  if (typeof data?.message === "string") return data.message;
  return fallback;
}

function normalizeRoll(value: string) {
  return value.trim().toUpperCase();
}

export default function RosterImportPage() {
  const [students, setStudents] = useState<Student[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [preview, setPreview] = useState<Student[]>([]);
  const [fileName, setFileName] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  const [roll, setRoll] = useState("");
  const [selectedImages, setSelectedImages] = useState<File[]>([]);
  const [imagePaths, setImagePaths] = useState("");
  const [enrollMessage, setEnrollMessage] = useState("");
  const [enrollmentMode, setEnrollmentMode] = useState<"upload" | "paths">("upload");

  async function loadData() {
    setLoading(true);
    setError("");

    try {
      const [studentsRes, enrollmentsRes] = await Promise.all([
        fetch(`${API}/students`),
        fetch(`${AI}/enrollments`),
      ]);

      if (!studentsRes.ok) {
        throw new Error("Could not load students from the main backend.");
      }

      const studentData = await studentsRes.json();
      setStudents(
        Array.isArray(studentData)
          ? studentData
          : studentData.students ?? []
      );

      if (enrollmentsRes.ok) {
        const data = await enrollmentsRes.json();
        setEnrollments(
          Array.isArray(data) ? data : data.enrollments ?? []
        );
      } else {
        setEnrollments([]);
        throw new Error("Could not load AI enrollment records.");
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? `${e.message} Make sure the backend (8001) and AI service (8002) are running.`
          : "Could not connect to CampusIQ services."
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  const enrolled = useMemo(
    () =>
      new Set(enrollments.map((e) => normalizeRoll(e.roll_number))),
    [enrollments]
  );

  const rosterRolls = useMemo(
    () => new Set(students.map((s) => normalizeRoll(s.roll_number))),
    [students]
  );

  const filtered = students.filter((s) =>
    `${s.roll_number} ${s.full_name} ${s.class_name} ${s.department}`
      .toLowerCase()
      .includes(filter.toLowerCase())
  );

  async function readCSV(file?: File) {
    setNotice("");
    setError("");
    setPreview([]);

    if (!file) return;

    setFileName(file.name);

    try {
      const rows = parseCSV(await file.text());

      if (rows.length < 2) {
        throw new Error(
          "The CSV needs a header row and at least one student."
        );
      }

      const headers = rows[0].map((h) =>
        h.toLowerCase().trim().replace(/[\s-]+/g, "_")
      );

      const findColumn = (...names: string[]) =>
        headers.findIndex((h) => names.includes(h));

      const rollCol = findColumn(
        "roll_number",
        "roll_no",
        "roll",
        "student_id"
      );
      const nameCol = findColumn("full_name", "name", "student_name");
      const emailCol = findColumn("email", "email_address");
      const deptCol = findColumn("department", "dept");
      const classCol = findColumn("class_name", "class", "section");

      if ([rollCol, nameCol, deptCol, classCol].some((i) => i < 0)) {
        throw new Error(
          "Missing required columns. Use: roll_number, full_name, department, class_name. Email is optional."
        );
      }

      const parsed: Student[] = rows.slice(1).map((r) => ({
        roll_number: (r[rollCol] ?? "").trim(),
        full_name: (r[nameCol] ?? "").trim(),
        email: emailCol >= 0 ? (r[emailCol] ?? "").trim() || null : null,
        department: (r[deptCol] ?? "").trim(),
        class_name: (r[classCol] ?? "").trim(),
      }));

      const incomplete = parsed.filter(
        (s) =>
          !s.roll_number ||
          !s.full_name ||
          !s.department ||
          !s.class_name
      );

      const seen = new Set<string>();
      const duplicates: string[] = [];

      for (const s of parsed) {
        const key = normalizeRoll(s.roll_number);
        if (seen.has(key)) duplicates.push(s.roll_number);
        seen.add(key);
      }

      if (incomplete.length) {
        throw new Error(
          `${incomplete.length} row(s) have missing required values. Correct the CSV and upload it again.`
        );
      }

      if (duplicates.length) {
        throw new Error(
          `Duplicate roll numbers in the CSV: ${[...new Set(duplicates)].join(", ")}`
        );
      }

      setPreview(parsed);
      setNotice(
        `Read ${parsed.length} student row(s). Review the preview before importing.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read CSV.");
    }
  }

  async function importRoster() {
    setBusy("import");
    setError("");
    setNotice("");

    const seen = new Set<string>();

    const toImport = preview.filter((s) => {
      const key = normalizeRoll(s.roll_number);

      if (rosterRolls.has(key) || seen.has(key)) return false;

      seen.add(key);
      return true;
    });

    if (!toImport.length) {
      setNotice(
        "There are no new students to import. Existing roll numbers were skipped."
      );
      setBusy("");
      return;
    }

    let success = 0;
    const failures: string[] = [];

    try {
      for (const student of toImport) {
        try {
          const res = await fetch(`${API}/students`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(student),
          });

          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            failures.push(
              `${student.roll_number}: ${message(data, `HTTP ${res.status}`)}`
            );
          } else {
            success++;
          }
        } catch {
          failures.push(`${student.roll_number}: connection failed`);
        }
      }

      await loadData();
      setPreview([]);
      setNotice(
        `Import finished: ${success} added, ${failures.length} failed. Existing students were not overwritten.`
      );

      if (failures.length) {
        setError(failures.slice(0, 12).join("\n"));
      }
    } finally {
      setBusy("");
    }
  }

  function selectImages(files: FileList | null) {
    setError("");
    setEnrollMessage("");

    if (!files) {
      setSelectedImages([]);
      return;
    }

    const chosen = Array.from(files);
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    const invalid = chosen.filter((file) => !allowed.includes(file.type));

    if (invalid.length) {
      setSelectedImages([]);
      setError("Only JPG, PNG and WebP image files are accepted.");
      return;
    }

    if (chosen.length < 1 || chosen.length > 20) {
      setSelectedImages([]);
      setError("Select between 1 and 20 photographs.");
      return;
    }

    const oversized = chosen.find((file) => file.size > 5 * 1024 * 1024);

    if (oversized) {
      setSelectedImages([]);
      setError(`${oversized.name} exceeds the 5 MB per-image limit.`);
      return;
    }

    setSelectedImages(chosen);
  }

  async function uploadFaceImages() {
    setError("");
    setEnrollMessage("");

    if (!roll.trim()) {
      setError("Enter the student's exact roll number.");
      return;
    }

    if (!rosterRolls.has(normalizeRoll(roll))) {
      setError("This roll number is not in the imported student roster.");
      return;
    }

    if (!selectedImages.length) {
      setError("Choose at least one face photograph.");
      return;
    }

    setBusy("upload");

    try {
      const formData = new FormData();
      formData.append("roll_number", roll.trim());

      for (const image of selectedImages) {
        formData.append("files", image);
      }

      const res = await fetch(`${AI}/enroll-upload`, {
        method: "POST",
        body: formData,
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(
          message(data, `Upload failed (HTTP ${res.status}).`)
        );
      }

      setEnrollMessage(
        `Successfully enrolled ${data.roll_number} using ${data.images_used} photograph(s).`
      );

      setSelectedImages([]);
      await loadData();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Photograph upload and enrollment failed."
      );
    } finally {
      setBusy("");
    }
  }

  async function enrollUsingPaths() {
    const paths = imagePaths
      .split(/\r?\n|,/)
      .map((p) => p.trim())
      .filter(Boolean);

    setEnrollMessage("");
    setError("");

    if (!roll.trim()) {
      setError("Enter the student's exact roll number.");
      return;
    }

    if (!rosterRolls.has(normalizeRoll(roll))) {
      setError("This roll number is not in the imported student roster.");
      return;
    }

    if (!paths.length) {
      setError("Enter at least one image path accessible to the AI service.");
      return;
    }

    setBusy("paths");

    try {
      const res = await fetch(`${AI}/enroll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roll_number: roll.trim(),
          image_paths: paths,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(
          message(data, `Enrollment failed (HTTP ${res.status}).`)
        );
      }

      setEnrollMessage(
        `Enrollment completed for ${roll.trim()} using ${data.images_used} image(s).`
      );

      setImagePaths("");
      await loadData();
    } catch (e) {
      setError(
        e instanceof Error
          ? `${e.message} Check that each image path exists on the AI service computer.`
          : "Face enrollment failed."
      );
    } finally {
      setBusy("");
    }
  }

  const notEnrolled = students.filter(
    (s) => !enrolled.has(normalizeRoll(s.roll_number))
  ).length;

  return (
    <main className="min-h-screen bg-slate-50 p-5 text-slate-900 sm:p-8">
      <div className="mx-auto max-w-7xl space-y-7">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-indigo-600">
              CampusIQ / Students
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">
              Roster & Face Enrollment
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Import student records and enroll authorized face photographs.
            </p>
          </div>

          <button
            onClick={() => void loadData()}
            disabled={loading}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh data"}
          </button>
        </header>

        <div className="grid gap-4 sm:grid-cols-3">
          {[
            ["Roster students", students.length],
            ["Face-enrolled identities", enrollments.length],
            ["Not yet face-enrolled", notEnrolled],
          ].map(([label, value]) => (
            <section
              key={label}
              className="rounded-2xl border border-slate-200 bg-white p-5"
            >
              <p className="text-sm text-slate-500">{label}</p>
              <p className="mt-2 text-3xl font-bold">{value}</p>
            </section>
          ))}
        </div>

        {error && (
          <pre className="whitespace-pre-wrap rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error}
          </pre>
        )}

        {notice && (
          <p
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          >
            {notice}
          </p>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-bold">1. Import student roster</h2>
          <p className="mt-2 text-sm text-slate-600">
            Upload a CSV file. Required columns: roll_number, full_name,
            department, class_name. Optional: email. Existing roll numbers
            are skipped, not overwritten.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="cursor-pointer rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700">
              Choose CSV file
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => void readCSV(e.target.files?.[0])}
              />
            </label>

            <span className="text-sm text-slate-500">
              {fileName || "No file selected"}
            </span>

            <a
              className="text-sm font-semibold text-indigo-700 underline"
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(
                "roll_number,full_name,email,department,class_name\nCSE002,Student Two,student2@example.edu,CSE,CSE-A\nCSE003,Student Three,,CSE,CSE-A\n"
              )}`}
              download="campusiq_roster_template.csv"
            >
              Download CSV template
            </a>
          </div>

          {preview.length > 0 && (
            <>
              <p className="mt-5 text-sm font-medium">
                Preview: {preview.length} row(s),{" "}
                {
                  preview.filter(
                    (s) => !rosterRolls.has(normalizeRoll(s.roll_number))
                  ).length
                }{" "}
                new student(s)
              </p>

              <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-slate-100">
                    <tr>
                      {[
                        "Roll number",
                        "Name",
                        "Department",
                        "Class",
                        "Email",
                      ].map((h) => (
                        <th key={h} className="p-3">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((s) => (
                      <tr
                        key={s.roll_number}
                        className="border-t border-slate-100"
                      >
                        <td className="p-3 font-medium">{s.roll_number}</td>
                        <td className="p-3">{s.full_name}</td>
                        <td className="p-3">{s.department}</td>
                        <td className="p-3">{s.class_name}</td>
                        <td className="p-3">{s.email || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <button
                disabled={busy === "import"}
                onClick={() => void importRoster()}
                className="mt-4 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy === "import" ? "Importing..." : "Import new students"}
              </button>
            </>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-bold">2. Enroll a student's face</h2>
          <p className="mt-2 text-sm text-slate-600">
            Select an existing student and upload clear photographs. Each
            photograph must contain exactly one face. Obtain appropriate
            permission before enrolling biometric data.
          </p>

          <div className="mt-5 max-w-xl">
            <label className="block text-sm font-semibold">
              Student roll number
              <input
                value={roll}
                onChange={(e) => setRoll(e.target.value)}
                list="roster-rolls"
                placeholder="Select or enter a roll number"
                className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal"
              />
              <datalist id="roster-rolls">
                {students.map((s) => (
                  <option key={s.roll_number} value={s.roll_number}>
                    {s.full_name}
                  </option>
                ))}
              </datalist>
            </label>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setEnrollmentMode("upload")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                enrollmentMode === "upload"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-300 bg-white text-slate-700"
              }`}
            >
              Upload from computer
            </button>

            <button
              type="button"
              onClick={() => setEnrollmentMode("paths")}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${
                enrollmentMode === "paths"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-300 bg-white text-slate-700"
              }`}
            >
              Use existing image paths
            </button>
          </div>

          {enrollmentMode === "upload" ? (
            <div className="mt-5 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 p-5">
              <label className="block text-sm font-semibold">
                Choose face photographs
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => selectImages(e.target.files)}
                  className="mt-3 block w-full text-sm text-slate-700 file:mr-4 file:rounded-lg file:border-0 file:bg-indigo-600 file:px-4 file:py-2 file:font-semibold file:text-white hover:file:bg-indigo-700"
                />
              </label>

              <p className="mt-3 text-xs text-slate-500">
                JPG, PNG or WebP · Maximum 20 photographs · Maximum 5 MB each
              </p>

              {selectedImages.length > 0 && (
                <div className="mt-4 rounded-lg bg-white p-3">
                  <p className="text-sm font-semibold">
                    {selectedImages.length} photograph(s) selected
                  </p>
                  <ul className="mt-2 space-y-1 text-sm text-slate-600">
                    {selectedImages.map((file, index) => (
                      <li key={`${file.name}-${index}`} className="flex justify-between gap-3">
                        <span className="break-all">{file.name}</span>
                        <span className="shrink-0">
                          {(file.size / (1024 * 1024)).toFixed(2)} MB
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => setSelectedImages([])}
                    className="mt-3 text-sm font-semibold text-red-600 underline"
                  >
                    Clear selected photographs
                  </button>
                </div>
              )}

              <button
                disabled={busy === "upload" || selectedImages.length === 0}
                onClick={() => void uploadFaceImages()}
                className="mt-5 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy === "upload" ? "Uploading and processing..." : "Upload and enroll face"}
              </button>
            </div>
          ) : (
            <div className="mt-5">
              <label className="block text-sm font-semibold">
                Image paths (one per line)
                <textarea
                  value={imagePaths}
                  onChange={(e) => setImagePaths(e.target.value)}
                  placeholder={"/Users/yourname/Downloads/CSE002_1.jpg\n/Users/yourname/Downloads/CSE002_2.jpg"}
                  rows={4}
                  className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal"
                />
              </label>

              <button
                disabled={busy === "paths"}
                onClick={() => void enrollUsingPaths()}
                className="mt-4 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                {busy === "paths" ? "Enrolling..." : "Enroll using image paths"}
              </button>
            </div>
          )}

          {enrollMessage && (
            <p
              role="status"
              className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
            >
              {enrollMessage}
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">3. Student roster</h2>
              <p className="mt-1 text-sm text-slate-500">
                Face enrollment is tracked separately from roster registration.
              </p>
            </div>

            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search students..."
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {loading ? (
            <p className="mt-5 text-sm text-slate-500">Loading...</p>
          ) : (
            <div className="mt-4 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100">
                  <tr>
                    {[
                      "Roll number",
                      "Name",
                      "Class",
                      "Department",
                      "Face status",
                    ].map((h) => (
                      <th key={h} className="p-3">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {filtered.map((s) => {
                    const hasFace = enrolled.has(normalizeRoll(s.roll_number));
                    const enrollment = enrollments.find(
                      (e) =>
                        normalizeRoll(e.roll_number) ===
                        normalizeRoll(s.roll_number)
                    );

                    return (
                      <tr
                        key={s.roll_number}
                        className="border-t border-slate-100"
                      >
                        <td className="p-3 font-semibold">{s.roll_number}</td>
                        <td className="p-3">{s.full_name}</td>
                        <td className="p-3">{s.class_name}</td>
                        <td className="p-3">{s.department}</td>
                        <td className="p-3">
                          <span
                            className={`rounded-full px-2 py-1 text-xs font-semibold ${
                              hasFace
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {hasFace
                              ? `Enrolled (${enrollment?.source_count ?? 1} source(s))`
                              : "Not enrolled"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}

                  {filtered.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="p-5 text-center text-slate-500"
                      >
                        No matching students.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="text-xs text-slate-500">
          Security note: face enrollment stores biometric embeddings. Restrict
          access, secure the machine and database, define retention and deletion
          procedures, and use only authorized student data. AI matches must be
          reviewed before official attendance is finalized.
        </p>
      </div>
    </main>
  );
}
