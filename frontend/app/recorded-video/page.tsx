"use client";

import { AI_SERVICE_URL as AI_URL, BACKEND_URL as API } from "@/lib/api";

import { useEffect, useState } from "react";


type Candidate = {
  id: number;
  roll_number: string;
  class_name: string;
  subject: string;
  session_date: string;
  start_time: string;
  end_time: string;
  first_score: number;
  second_score: number;
  observations: number;
  status: string;
  notes?: string | null;
};

export default function RecordedVideoAttendance() {
  const [videoPath, setVideoPath] = useState("");
  const [className, setClassName] = useState("");
  const [subject, setSubject] = useState("");
  const [sessionDate, setSessionDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [firstCheck, setFirstCheck] = useState("10");
  const [secondCheck, setSecondCheck] = useState("45");
  const [sessionLoaded, setSessionLoaded] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const field =
    "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100";

  useEffect(() => {
    let cancelled = false;

    async function loadSession() {
      const requestedId = new URLSearchParams(window.location.search).get("sessionId");
      if (!requestedId) {
        setSessionError("Open this page from the selected Manual Attendance session.");
        setSessionLoading(false);
        return;
      }

      try {
        const response = await fetch(`${API}/api/attendance/sessions`);
        if (!response.ok) throw new Error("Could not load attendance sessions.");
        const sessions = await response.json();
        const session = sessions.find(
          (item: { id: number }) => String(item.id) === requestedId
        );
        if (!session) throw new Error(`Attendance session #${requestedId} was not found.`);

        if (!cancelled) {
          setClassName(session.class_name);
          setSubject(session.subject);
          setSessionDate(session.session_date);
          setStartTime(session.start_time.slice(0, 5));
          setEndTime(session.end_time.slice(0, 5));
          setSessionLoaded(true);
          setSessionError("");
        }
      } catch (error) {
        if (!cancelled) {
          setSessionError(error instanceof Error ? error.message : "Could not load the selected session.");
        }
      } finally {
        if (!cancelled) setSessionLoading(false);
      }
    }

    loadSession();
    return () => { cancelled = true; };
  }, []);

  async function processVideo(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (!sessionLoaded) {
      setMessage("Load a valid attendance session before processing video.");
      return;
    }

    if (!videoPath.trim() || !className.trim() || !subject.trim()) {
      setMessage("Enter a video path, class, and subject.");
      return;
    }
    if (Number(firstCheck) < 0 || Number(secondCheck) < 0 ||
        Number(firstCheck) === Number(secondCheck)) {
      setMessage("Checkpoint times must be different and non-negative.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(`${AI_URL}/process-video`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          video_path: videoPath.trim(),
          class_name: className.trim(),
          subject: subject.trim(),
          session_date: sessionDate,
          start_time: startTime,
          end_time: endTime,
          first_check_seconds: Number(firstCheck),
          second_check_seconds: Number(secondCheck),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || "Video processing failed.");
      }

      setMessage(
        `${data.message} Faces detected: ${data.faces_detected.first_checkpoint} at checkpoint 1 and ${data.faces_detected.second_checkpoint} at checkpoint 2.`
      );
      await loadCandidates();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `${error.message} Check that the AI service is running and browser access is allowed.`
          : "Could not process the video."
      );
    } finally {
      setBusy(false);
    }
  }

  async function loadCandidates() {
    if (!sessionLoaded) {
      setMessage("Load a valid attendance session first.");
      return;
    }
    try {
      const params = new URLSearchParams({
        class_name: className,
        session_date: sessionDate,
      });
      const response = await fetch(
        `${AI_URL}/attendance-candidates?${params.toString()}`
      );
      if (!response.ok) throw new Error("Could not load candidates.");
      setCandidates(await response.json());
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not load candidates."
      );
    }
  }

  async function reviewCandidate(id: number, status: string) {
    const notes = window.prompt(
      `Add a review note for candidate #${id}:`,
      "Reviewed by a human against the original classroom evidence."
    );
    if (notes === null) return;

    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `${AI_URL}/attendance-candidates/${id}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, notes }),
        }
      );
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || "Candidate review failed.");
      }
      setMessage(
        data.message ||
          `Review submitted for candidate #${id}. Check official attendance before relying on it.`
      );
      await loadCandidates();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not submit the review."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <a href="/" className="text-sm font-semibold text-indigo-600 hover:underline">
          ← CampusIQ home
        </a>

        <header className="mt-6">
          <p className="text-sm font-semibold uppercase tracking-widest text-indigo-600">
            CampusIQ · Attendance
          </p>
          <h1 className="mt-2 text-3xl font-bold sm:text-4xl">
            Recorded Video Attendance
          </h1>
          <p className="mt-3 max-w-3xl leading-7 text-slate-600">
            Process two checkpoints from a classroom video, inspect the AI
            candidates, and submit a human review. Similarity scores are not
            proof of identity.
          </p>
        </header>

        <form
          onSubmit={processVideo}
          className="mt-8 space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"
        >
          <h2 className="text-lg font-semibold">Video and class details</h2>
          {sessionLoading && <p className="text-sm text-slate-500">Loading selected attendance session…</p>}
          {sessionError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{sessionError}</p>}
          {sessionLoaded && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">Attendance session loaded successfully from Manual Attendance.</p>}

          <div>
            <label htmlFor="videoPath" className="text-sm font-medium">
              Video path on the AI service computer
            </label>
            <input id="videoPath" className={field} value={videoPath}
              onChange={(e) => setVideoPath(e.target.value)} required />
            <p className="mt-1 text-xs text-slate-500">
              This must be a file path readable by the computer running the AI service.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="className" className="text-sm font-medium">Class</label>
              <input id="className" className={field} value={className}
                readOnly required />
            </div>
            <div>
              <label htmlFor="subject" className="text-sm font-medium">Subject</label>
              <input id="subject" className={field} value={subject}
                readOnly required />
            </div>
            <div>
              <label htmlFor="sessionDate" className="text-sm font-medium">Session date</label>
              <input id="sessionDate" type="date" className={field} value={sessionDate}
                readOnly required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="startTime" className="text-sm font-medium">Start time</label>
                <input id="startTime" type="time" className={field} value={startTime}
                  readOnly required />
              </div>
              <div>
                <label htmlFor="endTime" className="text-sm font-medium">End time</label>
                <input id="endTime" type="time" className={field} value={endTime}
                  readOnly required />
              </div>
            </div>
            <div>
              <label htmlFor="firstCheck" className="text-sm font-medium">
                First checkpoint (seconds)
              </label>
              <input id="firstCheck" type="number" min="0" step="1" className={field}
                value={firstCheck} onChange={(e) => setFirstCheck(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="secondCheck" className="text-sm font-medium">
                Second checkpoint (seconds)
              </label>
              <input id="secondCheck" type="number" min="0" step="1" className={field}
                value={secondCheck} onChange={(e) => setSecondCheck(e.target.value)} required />
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button disabled={busy || !sessionLoaded || sessionLoading} type="submit"
              className="rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              {busy ? "Working…" : "Process recorded video"}
            </button>
            <button disabled={busy || !sessionLoaded || sessionLoading} type="button" onClick={loadCandidates}
              className="rounded-xl border border-slate-300 px-5 py-3 font-semibold hover:bg-slate-50 disabled:opacity-50">
              Load candidates
            </button>
          </div>
        </form>

        {message && (
          <div role="status" className="mt-5 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-sm leading-6 text-indigo-950">
            {message}
          </div>
        )}

        <section className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">Candidate review</h2>
              <p className="mt-1 text-sm text-slate-500">
                Candidates are not official attendance until reviewed and correctly linked.
              </p>
            </div>
            <span className="rounded-full bg-slate-200 px-3 py-1 text-sm">
              {candidates.length} candidates
            </span>
          </div>

          <div className="mt-4 space-y-4">
            {candidates.map((candidate) => (
              <article key={candidate.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold">{candidate.roll_number}</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      {candidate.class_name} · {candidate.subject} · {candidate.session_date}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-50 px-3 py-1 text-sm font-medium text-amber-800">
                    {candidate.status}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Checkpoint 1 score</p>
                    <p className="mt-1 font-semibold">{candidate.first_score.toFixed(4)}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Checkpoint 2 score</p>
                    <p className="mt-1 font-semibold">{candidate.second_score.toFixed(4)}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Observations</p>
                    <p className="mt-1 font-semibold">{candidate.observations} / 2</p>
                  </div>
                </div>

                {candidate.notes && (
                  <p className="mt-3 text-sm leading-6 text-slate-600">{candidate.notes}</p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  {["Present", "Absent", "Pending Review"].map((status) => (
                    <button key={status} type="button" disabled={busy}
                      onClick={() => reviewCandidate(candidate.id, status)}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:border-indigo-400 hover:bg-indigo-50 disabled:opacity-50">
                      Review as {status}
                    </button>
                  ))}
                </div>
              </article>
            ))}

            {candidates.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm leading-6 text-slate-500">
                No candidates loaded yet. Process a video or select “Load candidates”.
              </div>
            )}
          </div>
        </section>

        <p className="mt-8 text-xs leading-5 text-slate-500">
          Prototype notice: verify every decision against the original evidence.
          Do not use similarity scores alone to determine attendance. Use only
          authorised classroom footage and follow your institution's privacy policies.
        </p>
      </div>
    </main>
  );
}
