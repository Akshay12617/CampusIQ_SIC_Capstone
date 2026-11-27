"use client";

import { AI_SERVICE_URL as AI_API } from "@/lib/api";

import { useCallback, useEffect, useState } from "react";


type Candidate = {
  id: number;
  roll_number: string;
  class_name: string;
  subject: string;
  session_date: string;
  start_time: string;
  end_time: string;
  first_score: number | null;
  second_score: number | null;
  observations: number;
  status: string;
  notes?: string;
  reviewed_at?: string | null;
};

const timeKey = (value: string) => value?.slice(0, 5) ?? "";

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

export default function AIAttendancePage() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("All");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${AI_API}/attendance-candidates`, {
        cache: "no-store",
      });
      const data = await readResponse(response);
      setCandidates(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(
        e instanceof Error
          ? `${e.message}. Check that the AI service (port 8002) is running.`
          : "Could not load AI attendance candidates."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function review(candidate: Candidate, status: "Present" | "Absent" | "Pending Review") {
    setBusyId(candidate.id);
    setError("");
    setMessage("");

    try {
      await readResponse(
        await fetch(`${AI_API}/attendance-candidates/${candidate.id}/review`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status,
            notes: "Human review of AI observation. This does not update faculty manual attendance or official attendance.",
          }),
        })
      );

      setMessage(
        `AI candidate for ${candidate.roll_number} reviewed as ${status}. Faculty and official attendance remain unchanged.`
      );
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI candidate review failed.");
    } finally {
      setBusyId(null);
    }
  }

  const visible = candidates.filter((c) => {
    if (filter === "All") return true;
    if (filter === "Pending Review") return c.status === "Pending Review";
    return c.status === filter;
  });

  const reviewedCount = candidates.filter(
    (c) => c.status !== "Pending Review"
  ).length;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <a href="/" className="text-sm font-medium text-indigo-700 hover:underline">
              ← Back to CampusIQ
            </a>
            <h1 className="mt-3 text-3xl font-bold tracking-tight">
              AI Attendance Review
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              Review AI-generated attendance observations independently. Human verification is required.
            </p>
          </div>
          <button
            onClick={() => void refresh()}
            disabled={loading}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50"
          >
            {loading ? "Refreshing…" : "Refresh data"}
          </button>
        </header>

        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Attendance safety notice:</strong> Similarity scores are not probabilities or proof of identity. Inspect the original evidence before reviewing. Changes here affect only AI candidate review status. They do not update faculty manual attendance or official attendance.</div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">
            {error}
          </div>
        )}
        {message && (
          <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
            {message}
          </div>
        )}

        <section className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">AI candidates</p>
            <p className="mt-2 text-3xl font-bold">{candidates.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">Reviewed AI candidates</p>
            <p className="mt-2 text-3xl font-bold">{reviewedCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-sm text-slate-500">Pending review</p>
            <p className="mt-2 text-3xl font-bold">
              {candidates.filter((c) => c.status === "Pending Review").length}
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <h2 className="text-lg font-semibold">Candidate records</h2>
            <label className="flex items-center gap-2 text-sm">
              Filter
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option>All</option>
                <option>Pending Review</option>
                <option>Present</option>
                <option>Absent</option>
              </select>
            </label>
          </div>

          {loading ? (
            <p className="p-6 text-sm text-slate-500">Loading records…</p>
          ) : visible.length === 0 ? (
            <div className="p-8 text-center">
              <p className="font-semibold">No candidates to display</p>
              <p className="mt-2 text-sm text-slate-500">
                Process a test video using the AI service, then refresh this page.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {visible.map((c) => {
                return (
                  <article key={c.id} className="space-y-4 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold">{c.roll_number}</h3>
                        <p className="mt-1 text-sm text-slate-600">
                          {c.class_name} · {c.subject}
                        </p>
                        <p className="mt-1 text-sm text-slate-500">
                          {c.session_date} · {timeKey(c.start_time)}–{timeKey(c.end_time)}
                        </p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
                        {c.status}
                      </span>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-lg bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">First checkpoint similarity</p>
                        <p className="mt-1 font-semibold">
                          {c.first_score == null ? "N/A" : c.first_score.toFixed(3)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Second checkpoint similarity</p>
                        <p className="mt-1 font-semibold">
                          {c.second_score == null ? "N/A" : c.second_score.toFixed(3)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Observations</p>
                        <p className="mt-1 font-semibold">{c.observations}</p>
                      </div>
                    </div>

                    <div className="text-sm">
                      {c.notes && <p className="text-slate-600">{c.notes}</p>}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {(["Present", "Absent", "Pending Review"] as const).map((status) => (
                        <button
                          key={status}
                          onClick={() => void review(c, status)}
                          disabled={busyId !== null}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                          title={`Review AI candidate as ${status}; official attendance will not change`}
                        >
                          {busyId === c.id ? "Saving…" : status}
                        </button>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
