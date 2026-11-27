"use client";

import { BACKEND_URL as API, AI_SERVICE_URL as AI_API } from "@/lib/api";

import { useEffect, useMemo, useState } from "react";


type Session = {
  id: number;
  class_name: string;
  subject: string;
  session_date: string;
  start_time: string;
  end_time: string;
};

type AIStudent = {
  roll_number: string;
  score: number;
};

type AICheckpoint = {
  checkpoint: number;
  timestamp_seconds: number;
  faces_detected: number;
  recognized_faces: number;
  unidentified_faces: number;
  unique_recognized_students: number;
  recognized_students: AIStudent[];
};

type AIReport = {
  message: string;
  report_id: number;
  class_name: string;
  subject: string;
  session_date: string;
  checkpoints: AICheckpoint[];
  all_recognized_roll_numbers: string[];
  recognized_unique_student_count: number;
  enrollment_count: number;
  threshold: number;
  note: string;
};

type ComparisonCheckpoint = {
  seconds: number;
  faces_detected: number;
  unidentified_faces: number;
  recognized_students: number;
  manual_present_confirmed_by_ai: string[];
  manual_present_not_recognized: string[];
  manual_absent_but_recognized_review: string[];
  pending_students_recognized: string[];
  recognized_roll_numbers_outside_class: string[];
};

type Comparison = {
  session_id: number;
  ai_report_id: number;
  class_name: string;
  subject: string;
  session_date: string;
  roster_size: number;
  manual_attendance: {
    present: number;
    absent: number;
    pending_review: number;
  };
  unique_roster_students_recognized_across_checkpoints: number;
  roster_students_not_recognized_across_checkpoints: string[];
  checkpoints: ComparisonCheckpoint[];
  important_note: string;
};

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const detail =
      body?.detail ||
      body?.message ||
      `Request failed (${response.status})`;
    throw new Error(
      typeof detail === "string" ? detail : JSON.stringify(detail)
    );
  }

  return body as T;
}

function RollList({
  title,
  rolls,
  emptyText = "None",
}: {
  title: string;
  rolls: string[];
  emptyText?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-slate-800">{title}</h4>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
          {rolls.length}
        </span>
      </div>
      {rolls.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {rolls.map((roll) => (
            <span
              key={roll}
              className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-xs text-slate-700"
            >
              {roll}
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-slate-400">{emptyText}</p>
      )}
    </div>
  );
}

export default function AttendanceComparisonPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [videoPath, setVideoPath] = useState(
    "/Users/akshay/Downloads/test_video2.MOV"
  );
  const [videoMode, setVideoMode] = useState<"path" | "upload">("path");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [checkpoint1, setCheckpoint1] = useState("5");
  const [checkpoint2, setCheckpoint2] = useState("35");
  const [checkpoint3, setCheckpoint3] = useState("68");

  const [loadingSessions, setLoadingSessions] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [aiReport, setAiReport] = useState<AIReport | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);

  const selectedSession = useMemo(
    () => sessions.find((session) => String(session.id) === sessionId),
    [sessions, sessionId]
  );

  useEffect(() => {
    let active = true;

    async function loadSessions() {
      setLoadingSessions(true);
      setError("");

      try {
        const response = await fetch(`${API}/api/attendance/sessions`);
        const data = await readResponse<Session[]>(response);

        if (!active) return;

        setSessions(data);

        const demoSession = data.find(
          (session) =>
            session.class_name === "SIC02" &&
            session.session_date === "2026-11-24"
        );

        if (demoSession) {
          setSessionId(String(demoSession.id));
        } else if (data.length > 0) {
          setSessionId(String(data[0].id));
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load attendance sessions."
          );
        }
      } finally {
        if (active) setLoadingSessions(false);
      }
    }

    loadSessions();

    return () => {
      active = false;
    };
  }, []);

  function clearResults() {
    setAiReport(null);
    setComparison(null);
    setMessage("");
    setError("");
  }

  async function processAndCompare() {
    clearResults();

    if (!selectedSession) {
      setError("Please select an attendance session.");
      return;
    }

    if (videoMode === "path" && !videoPath.trim()) {
      setError("Please enter the classroom video path.");
      return;
    }

    if (videoMode === "upload" && !videoFile) {
      setError("Please select a classroom video to upload.");
      return;
    }

    if (videoMode === "upload" && videoFile && videoFile.size > 500 * 1024 * 1024) {
      setError("The selected video exceeds the 500 MB upload limit.");
      return;
    }

    const timestamps = [
      Number(checkpoint1),
      Number(checkpoint2),
      Number(checkpoint3),
    ];

    if (
      timestamps.some((value) => !Number.isFinite(value) || value < 0) ||
      !(timestamps[0] < timestamps[1] &&
        timestamps[1] < timestamps[2])
    ) {
      setError(
        "Enter three valid timestamps in strictly increasing order."
      );
      return;
    }

    setProcessing(true);
    setMessage("Step 1 of 2: AI is processing the classroom video...");

    try {
      // Step 1: Process video using the AI service.
      let aiResponse: Response;

      if (videoMode === "path") {
        aiResponse = await fetch(`${AI_API}/process-video-three-checkpoints`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            video_path: videoPath.trim(),
            class_name: selectedSession.class_name,
            subject: selectedSession.subject,
            session_date: selectedSession.session_date,
            start_time: selectedSession.start_time.slice(0, 5),
            end_time: selectedSession.end_time.slice(0, 5),
            checkpoint_seconds: timestamps,
          }),
        });
      } else {
        const formData = new FormData();
        formData.append("file", videoFile as File);
        formData.append("class_name", selectedSession.class_name);
        formData.append("subject", selectedSession.subject);
        formData.append("session_date", selectedSession.session_date);
        formData.append("start_time", selectedSession.start_time.slice(0, 5));
        formData.append("end_time", selectedSession.end_time.slice(0, 5));
        formData.append("checkpoint1_seconds", String(timestamps[0]));
        formData.append("checkpoint2_seconds", String(timestamps[1]));
        formData.append("checkpoint3_seconds", String(timestamps[2]));

        aiResponse = await fetch(
          `${AI_API}/process-video-three-checkpoints-upload`,
          { method: "POST", body: formData }
        );
      }

      const aiData = await readResponse<AIReport>(aiResponse);

      if (
        !aiData.report_id ||
        !Array.isArray(aiData.checkpoints) ||
        aiData.checkpoints.length !== 3
      ) {
        throw new Error("The AI service returned an incomplete report.");
      }

      setAiReport(aiData);
      setMessage(
        "Step 2 of 2: Comparing AI observations with faculty manual attendance..."
      );

      // Step 2: Compare only against the selected official class session.
      const comparisonResponse = await fetch(
        `${API}/api/attendance/compare-ai`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            session_id: selectedSession.id,
            ai_report_id: aiData.report_id,
          }),
        }
      );

      const comparisonData =
        await readResponse<Comparison>(comparisonResponse);

      setComparison(comparisonData);
      setMessage(
        "Analysis and attendance comparison completed successfully."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Video processing or comparison failed."
      );
      setMessage("");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <a
              href="/"
              className="text-sm font-medium text-indigo-600 hover:text-indigo-800"
            >
              ← CampusIQ Dashboard
            </a>
            <p className="mt-5 text-xs font-bold uppercase tracking-[0.2em] text-indigo-600">
              CampusIQ · Attendance Intelligence
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              Attendance Comparison
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
              Compare faculty-recorded attendance with AI observations
              from three classroom video checkpoints.
            </p>
          </div>

          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700">
            Read-only comparison
          </span>
        </div>

        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900">
            Important attendance safeguard
          </p>
          <p className="mt-1 text-sm leading-6 text-amber-800">
            A student not recognized in sampled video frames is not
            automatically absent. AI observations identify records that
            may need human review. This page does not modify official
            attendance.
          </p>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-5">
            <h2 className="text-lg font-bold">1. Select attendance session</h2>
            <p className="mt-1 text-sm text-slate-500">
              Sessions are loaded from the official CampusIQ backend.
            </p>
          </div>

          <label className="mb-2 block text-sm font-semibold text-slate-700">
            Attendance session
          </label>

          <select
            value={sessionId}
            onChange={(event) => {
              setSessionId(event.target.value);
              clearResults();
            }}
            disabled={loadingSessions || sessions.length === 0}
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
          >
            {loadingSessions && <option value="">Loading sessions...</option>}
            {!loadingSessions && sessions.length === 0 && (
              <option value="">No attendance sessions available</option>
            )}
            {sessions.map((session) => (
              <option key={session.id} value={String(session.id)}>
                #{session.id} · {session.class_name} · {session.subject} ·{" "}
                {session.session_date} · {session.start_time.slice(0, 5)}
              </option>
            ))}
          </select>

          {selectedSession && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Class", selectedSession.class_name],
                ["Subject", selectedSession.subject],
                ["Date", selectedSession.session_date],
                [
                  "Class timing",
                  `${selectedSession.start_time.slice(0, 5)} – ${selectedSession.end_time.slice(0, 5)}`,
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-xl bg-slate-50 p-3"
                >
                  <p className="text-xs text-slate-500">{label}</p>
                  <p className="mt-1 text-sm font-semibold">{value}</p>
                </div>
              ))}
            </div>
          )}

          <div className="my-7 border-t border-slate-100" />

          <h2 className="text-lg font-bold">2. Classroom video input</h2>
          <p className="mt-1 text-sm text-slate-500">
            Choose a local path or upload a video from this device.
          </p>

          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button"
              onClick={() => { setVideoMode("path"); clearResults(); }}
              className={`rounded-xl border px-4 py-3 text-sm font-semibold ${videoMode === "path" ? "border-indigo-500 bg-indigo-50" : "border-slate-200"}`}>
              Local file path
            </button>
            <button type="button"
              onClick={() => { setVideoMode("upload"); clearResults(); }}
              className={`rounded-xl border px-4 py-3 text-sm font-semibold ${videoMode === "upload" ? "border-indigo-500 bg-indigo-50" : "border-slate-200"}`}>
              Upload from this device
            </button>
          </div>

          {videoMode === "path" ? (
            <div className="mt-5">
              <label className="mb-2 block text-sm font-semibold">Video file path</label>
              <input value={videoPath ?? ""}
                onChange={(event) => { setVideoPath(event.target.value); clearResults(); }}
                placeholder="/Users/akshay/Downloads/test_video2.MOV"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm" />
              <p className="mt-2 text-xs text-slate-500">
                The path must be accessible to the AI service computer.
              </p>
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-indigo-300 p-5">
              <label className="mb-2 block text-sm font-semibold">Choose classroom video</label>
              <input type="file" accept=".mp4,.mov,.m4v,.mkv,.avi,.webm,video/*"
                onChange={(event) => { setVideoFile(event.target.files?.[0] ?? null); clearResults(); }}
                className="block w-full text-sm" />
              {videoFile && (
                <p className="mt-3 text-sm text-slate-700">
                  {videoFile.name} · {(videoFile.size / (1024 * 1024)).toFixed(1)} MB
                </p>
              )}
              <p className="mt-2 text-xs text-slate-500">
                MP4, MOV, M4V, MKV, AVI or WEBM. Maximum 500 MB.
                The temporary server copy is deleted after processing.
              </p>
            </div>
          )}

          <div className="my-7 border-t border-slate-100" />

          <h2 className="text-lg font-bold">3. Three video checkpoints</h2>
          <p className="mt-1 text-sm text-slate-500">
            Enter timestamps in seconds. They must be distinct and
            chronological.
          </p>

          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            {[
              {
                label: "Checkpoint 1",
                value: checkpoint1,
                set: setCheckpoint1,
              },
              {
                label: "Checkpoint 2",
                value: checkpoint2,
                set: setCheckpoint2,
              },
              {
                label: "Checkpoint 3",
                value: checkpoint3,
                set: setCheckpoint3,
              },
            ].map((item) => (
              <div key={item.label}>
                <label className="mb-2 block text-sm font-semibold text-slate-700">
                  {item.label} (seconds)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={item.value}
                  onChange={(event) => {
                    item.set(event.target.value);
                    clearResults();
                  }}
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                />
              </div>
            ))}
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <button
              onClick={processAndCompare}
              disabled={processing || loadingSessions || !selectedSession}
              className="rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {processing
                ? "Processing video..."
                : "Process video & compare attendance"}
            </button>

            <button
              onClick={clearResults}
              disabled={processing}
              className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              Clear results
            </button>
          </div>

          {processing && (
            <p className="mt-4 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-800">
              {message}
            </p>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <strong>Processing error:</strong> {error}
            </div>
          )}

          {!processing && message && comparison && (
            <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">
              {message}
            </p>
          )}
        </section>

        {aiReport && (
          <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">
                  AI video analysis
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  AI report #{aiReport.report_id} ·{" "}
                  {aiReport.class_name} · {aiReport.session_date}
                </p>
              </div>
              <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">
                Match threshold: {aiReport.threshold}
              </span>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs text-slate-500">
                  Unique AI identities
                </p>
                <p className="mt-1 text-2xl font-bold">
                  {aiReport.recognized_unique_student_count}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs text-slate-500">
                  Total AI enrollments
                </p>
                <p className="mt-1 text-2xl font-bold">
                  {aiReport.enrollment_count}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs text-slate-500">
                  Checkpoints processed
                </p>
                <p className="mt-1 text-2xl font-bold">
                  {aiReport.checkpoints.length}
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-3">
              {aiReport.checkpoints.map((checkpoint) => (
                <div
                  key={checkpoint.checkpoint}
                  className="rounded-xl border border-slate-200 p-4"
                >
                  <h3 className="font-semibold">
                    Checkpoint {checkpoint.checkpoint}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Video time: {checkpoint.timestamp_seconds}s
                  </p>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-slate-50 p-2">
                      <p className="text-xs text-slate-500">Faces</p>
                      <p className="text-lg font-bold">
                        {checkpoint.faces_detected}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2">
                      <p className="text-xs text-slate-500">Unidentified</p>
                      <p className="text-lg font-bold">
                        {checkpoint.unidentified_faces}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2">
                    {checkpoint.recognized_students.map((student) => (
                      <div
                        key={student.roll_number}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2"
                      >
                        <span className="font-mono text-xs font-semibold text-emerald-800">
                          {student.roll_number}
                        </span>
                        <span className="text-xs text-emerald-700">
                          Similarity: {student.score.toFixed(4)}
                        </span>
                      </div>
                    ))}
                    {checkpoint.recognized_students.length === 0 && (
                      <p className="text-sm text-slate-400">
                        No identities recognized.
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800">
              Similarity scores measure embedding similarity; they are
              not probabilities or confidence percentages. AI-wide
              enrollment totals may include students from other classes.
              The class-roster comparison below uses only the selected
              session's roster.
            </p>
          </section>
        )}

        {comparison && (
          <section className="mt-7 space-y-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-indigo-600">
                Faculty attendance comparison
              </p>
              <h2 className="mt-2 text-2xl font-bold">
                Manual attendance vs AI observations
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Session #{comparison.session_id} ·{" "}
                {comparison.class_name} · {comparison.subject}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Class roster", comparison.roster_size],
                ["Manual Present", comparison.manual_attendance.present],
                ["Manual Absent", comparison.manual_attendance.absent],
                [
                  "Pending review",
                  comparison.manual_attendance.pending_review,
                ],
              ].map(([label, value]) => (
                <div
                  key={String(label)}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <p className="text-sm text-slate-500">{label}</p>
                  <p className="mt-2 text-3xl font-bold">{value}</p>
                </div>
              ))}
            </div>

            {comparison.manual_attendance.pending_review > 0 && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
                <h3 className="font-bold text-amber-950">
                  Faculty manual attendance is incomplete
                </h3>
                <p className="mt-2 text-sm leading-6 text-amber-900">
                  {comparison.manual_attendance.pending_review} student(s)
                  still have pending attendance status. Treat this comparison
                  as preliminary until faculty attendance has been completed.
                  AI recognition or non-recognition does not automatically
                  change anyone's attendance.
                </p>
              </div>
            )}

            <div className="rounded-2xl border border-indigo-100 bg-indigo-50 p-5">
              <p className="text-sm font-medium text-indigo-900">
                Unique students from this class roster recognized
                across all three checkpoints
              </p>
              <p className="mt-2 text-3xl font-bold text-indigo-950">
                {
                  comparison
                    .unique_roster_students_recognized_across_checkpoints
                }{" "}
                <span className="text-lg font-medium text-indigo-700">
                  / {comparison.roster_size}
                </span>
              </p>
            </div>

            <div className="space-y-5">
              {comparison.checkpoints.map((checkpoint, index) => (
                <div
                  key={checkpoint.seconds}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold">
                        Checkpoint {index + 1} · {checkpoint.seconds}s
                      </h3>
                      <p className="mt-1 text-sm text-slate-500">
                        {checkpoint.faces_detected} faces detected ·{" "}
                        {checkpoint.recognized_students} roster identities
                        recognized · {checkpoint.unidentified_faces}{" "}
                        unidentified faces
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 grid gap-3 md:grid-cols-2">
                    <RollList
                      title="Manual Present — AI recognized"
                      rolls={checkpoint.manual_present_confirmed_by_ai}
                      emptyText="No manually present students recognized at this checkpoint."
                    />
                    <RollList
                      title="Manual Present — not recognized"
                      rolls={checkpoint.manual_present_not_recognized}
                      emptyText="No discrepancies in this category."
                    />
                    <RollList
                      title="Manual Absent — AI recognized (review)"
                      rolls={
                        checkpoint.manual_absent_but_recognized_review
                      }
                      emptyText="No cases in this category."
                    />
                    <RollList
                      title="Pending Review — AI recognized"
                      rolls={checkpoint.pending_students_recognized}
                      emptyText="No pending students recognized."
                    />
                    <RollList
                      title="Recognized identities outside selected class"
                      rolls={
                        checkpoint.recognized_roll_numbers_outside_class
                      }
                      emptyText="No outside-class identities recognized."
                    />
                  </div>
                </div>
              ))}
            </div>

            <RollList
              title="Class roster students not recognized across sampled frames"
              rolls={
                comparison.roster_students_not_recognized_across_checkpoints
              }
              emptyText="Every student in the class roster was recognized at least once."
            />

            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <h3 className="font-bold text-amber-950">
                Human review required
              </h3>
              <p className="mt-2 text-sm leading-6 text-amber-900">
                {comparison.important_note}
              </p>
              <p className="mt-2 text-sm leading-6 text-amber-900">
                This report is observational. Neither faculty manual attendance nor official attendance records were changed by this comparison.
              </p>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
