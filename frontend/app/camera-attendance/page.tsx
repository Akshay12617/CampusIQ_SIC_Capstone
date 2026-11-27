"use client";

import {
  BACKEND_URL as API,
  AI_SERVICE_URL as AI_API,
} from "@/lib/api";
import { useEffect, useRef, useState } from "react";

type CameraDevice = {
  deviceId: string;
  label: string;
};

type Session = {
  id: number;
  class_name: string;
  subject: string;
  session_date: string;
  start_time: string;
  end_time: string;
};

type CapturedCheckpoint = {
  file: File;
  seconds: number;
  capturedAt: string;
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
}: {
  title: string;
  rolls: string[];
}) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-700">{title}</p>
        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold">
          {rolls.length}
        </span>
      </div>

      {rolls.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {rolls.map((roll) => (
            <span
              key={roll}
              className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs"
            >
              {roll}
            </span>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-xs text-slate-500">None</p>
      )}
    </div>
  );
}

export default function CameraAttendancePage() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraStartedAtRef = useRef<number | null>(null);
  const lastCaptureAtRef = useRef<number | null>(null);

  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [selectedCamera, setSelectedCamera] = useState("");
  const [cameraRunning, setCameraRunning] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);

  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [loadingSessions, setLoadingSessions] = useState(true);

  const [captures, setCaptures] = useState<CapturedCheckpoint[]>([]);
  const [processing, setProcessing] = useState(false);
  const [aiReport, setAiReport] = useState<AIReport | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);

  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const selectedSession = sessions.find(
    (session) => String(session.id) === sessionId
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

        if (data.length > 0) {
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

    void loadSessions();

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  async function loadCameras() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();

      const available = devices
        .filter((device) => device.kind === "videoinput")
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `Camera ${index + 1}`,
        }));

      setCameras(available);

      if (
        available.length > 0 &&
        !available.some((camera) => camera.deviceId === selectedCamera)
      ) {
        setSelectedCamera(available[0].deviceId);
      }
    } catch {
      setError("Could not list available cameras.");
    }
  }

  async function startCamera() {
    setError("");
    setMessage("");
    setCameraLoading(true);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Camera access is unavailable. Open this page using localhost or HTTPS."
        );
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());

      const stream = await navigator.mediaDevices.getUserMedia({
        video: selectedCamera
          ? { deviceId: { exact: selectedCamera } }
          : true,
        audio: false,
      });

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      cameraStartedAtRef.current = performance.now();
      lastCaptureAtRef.current = null;

      setCameraRunning(true);
      setMessage("Camera started. Capture three separate checkpoints.");
      await loadCameras();
    } catch (err) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraRunning(false);

      setError(
        err instanceof Error
          ? err.message
          : "Could not start the camera. Check browser permissions."
      );
    } finally {
      setCameraLoading(false);
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraRunning(false);
    setMessage("Camera stopped. Your captured checkpoints are preserved.");
  }

  function resetCaptures() {
    setCaptures([]);
    setAiReport(null);
    setComparison(null);
    lastCaptureAtRef.current = null;
    setError("");
    setMessage("Checkpoints cleared. You can start a new capture sequence.");
  }

  function handleSessionChange(value: string) {
    setSessionId(value);
    setCaptures([]);
    setAiReport(null);
    setComparison(null);
    lastCaptureAtRef.current = null;
    setError("");
    setMessage("Session changed. Capture three new checkpoints.");
  }

  async function captureCheckpoint() {
    const video = videoRef.current;

    if (!selectedSession) {
      setError("Select an attendance session first.");
      return;
    }

    if (!video || !video.videoWidth || !video.videoHeight) {
      setError("Camera frame is not ready. Please wait and try again.");
      return;
    }

    if (captures.length >= 3) {
      setError("All three checkpoints have already been captured.");
      return;
    }

    const now = performance.now();

    if (
      lastCaptureAtRef.current !== null &&
      now - lastCaptureAtRef.current < 1000
    ) {
      setError("Wait at least one second between checkpoint captures.");
      return;
    }

    setError("");

    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;

      const context = canvas.getContext("2d");

      if (!context) {
        throw new Error("Could not prepare the camera snapshot.");
      }

      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (value) => {
            if (value) resolve(value);
            else reject(new Error("Could not capture the camera image."));
          },
          "image/jpeg",
          0.85
        );
      });

      const startedAt = cameraStartedAtRef.current ?? now;
      const seconds = Math.floor((now - startedAt) / 1000);

      const file = new File(
        [blob],
        `camera-checkpoint-${captures.length + 1}.jpg`,
        { type: "image/jpeg" }
      );

      const checkpoint: CapturedCheckpoint = {
        file,
        seconds,
        capturedAt: new Date().toLocaleTimeString(),
      };

      setCaptures((previous) => [...previous, checkpoint]);
      lastCaptureAtRef.current = now;

      const nextCount = captures.length + 1;

      setMessage(
        nextCount === 3
          ? "All three checkpoints captured. You can now process and compare."
          : `Checkpoint ${nextCount} captured. Wait and capture the next checkpoint.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not capture the checkpoint."
      );
    }
  }

  async function processAndCompare() {
    if (!selectedSession) {
      setError("Select an attendance session first.");
      return;
    }

    if (captures.length !== 3) {
      setError("Capture all three checkpoints before processing.");
      return;
    }

    if (
      captures[0].seconds >= captures[1].seconds ||
      captures[1].seconds >= captures[2].seconds
    ) {
      setError(
        "The three checkpoint timestamps must be different and chronological. Reset and capture them again."
      );
      return;
    }

    setProcessing(true);
    setError("");
    setMessage("Step 1 of 2: Processing the three camera checkpoints...");

    setAiReport(null);
    setComparison(null);

    try {
      const formData = new FormData();

      formData.append("checkpoint1", captures[0].file);
      formData.append("checkpoint2", captures[1].file);
      formData.append("checkpoint3", captures[2].file);

      formData.append("class_name", selectedSession.class_name);
      formData.append("subject", selectedSession.subject);
      formData.append("session_date", selectedSession.session_date);
      formData.append("start_time", selectedSession.start_time.slice(0, 5));
      formData.append("end_time", selectedSession.end_time.slice(0, 5));

      formData.append("checkpoint1_seconds", String(captures[0].seconds));
      formData.append("checkpoint2_seconds", String(captures[1].seconds));
      formData.append("checkpoint3_seconds", String(captures[2].seconds));

      const aiResponse = await fetch(
        `${AI_API}/process-camera-three-checkpoints`,
        {
          method: "POST",
          body: formData,
        }
      );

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
        "Step 2 of 2: Comparing AI observations with the selected attendance session..."
      );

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
        "Three-checkpoint analysis and attendance comparison completed successfully."
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Camera processing or attendance comparison failed."
      );
      setMessage("");
    } finally {
      setProcessing(false);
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

            <h1 className="mt-3 text-3xl font-bold tracking-tight">
              AI Camera Attendance
            </h1>

            <p className="mt-2 max-w-2xl text-sm text-slate-600">
              Capture three classroom snapshots, generate a saved AI report,
              and compare observations with an existing attendance session.
            </p>
          </div>

          <span className="rounded-full bg-indigo-100 px-3 py-2 text-xs font-semibold text-indigo-800">
            Three-checkpoint camera mode
          </span>
        </header>

        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Faculty review required:</strong> AI recognition is supporting
          evidence, not verified attendance. Non-recognition does not prove
          absence. This workflow does not automatically mark, approve, or
          finalize attendance.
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

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold">1. Select attendance session</h2>

          <label
            htmlFor="session-select"
            className="mt-4 block text-sm font-semibold text-slate-700"
          >
            Existing class session
          </label>

          <select
            id="session-select"
            value={sessionId}
            onChange={(event) => handleSessionChange(event.target.value)}
            disabled={loadingSessions || processing || sessions.length === 0}
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-sm disabled:bg-slate-100"
          >
            <option value="">
              {loadingSessions
                ? "Loading sessions..."
                : "Select an attendance session"}
            </option>

            {sessions.map((session) => (
              <option key={session.id} value={session.id}>
                {session.class_name} — {session.subject} —{" "}
                {session.session_date} — {session.start_time.slice(0, 5)} to{" "}
                {session.end_time.slice(0, 5)}
              </option>
            ))}
          </select>

          {selectedSession && (
            <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
              <strong className="text-slate-800">
                {selectedSession.class_name}
              </strong>
              {" · "}
              {selectedSession.subject}
              {" · "}
              {selectedSession.session_date}
              {" · "}
              {selectedSession.start_time.slice(0, 5)}– 
              {selectedSession.end_time.slice(0, 5)}
              <p className="mt-1 text-xs">
                Session ID: {selectedSession.id}
              </p>
            </div>
          )}

          {!loadingSessions && sessions.length === 0 && (
            <p className="mt-3 text-sm text-amber-700">
              No attendance sessions are available. Create or import a session
              before using camera attendance.
            </p>
          )}
        </section>

        <section className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">2. Classroom camera</h2>

              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  cameraRunning
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {cameraRunning ? "Camera active" : "Camera stopped"}
              </span>
            </div>

            <div className="overflow-hidden rounded-xl bg-slate-950">
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="aspect-video w-full object-contain"
              />

              {!cameraRunning && (
                <div className="flex aspect-video items-center justify-center text-sm text-slate-400">
                  Camera preview will appear here
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="camera-select"
                className="block text-sm font-semibold text-slate-700"
              >
                Select camera
              </label>

              <select
                id="camera-select"
                value={selectedCamera}
                onChange={(event) => setSelectedCamera(event.target.value)}
                disabled={cameraRunning || cameraLoading}
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-sm disabled:bg-slate-100"
              >
                {cameras.length === 0 && (
                  <option value="">No camera detected yet</option>
                )}

                {cameras.map((camera, index) => (
                  <option key={camera.deviceId} value={camera.deviceId}>
                    {camera.label || `Camera ${index + 1}`}
                  </option>
                ))}
              </select>

              <button
                onClick={() => void loadCameras()}
                disabled={cameraRunning || cameraLoading}
                className="mt-2 text-sm font-semibold text-indigo-700 hover:underline disabled:opacity-40"
              >
                Refresh camera list
              </button>
            </div>

            <div className="flex flex-wrap gap-3">
              {!cameraRunning ? (
                <button
                  onClick={() => void startCamera()}
                  disabled={
                    cameraLoading ||
                    !selectedSession ||
                    loadingSessions ||
                    processing
                  }
                  className="rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {cameraLoading ? "Starting camera..." : "Start camera"}
                </button>
              ) : (
                <>
                  <button
                    onClick={() => void captureCheckpoint()}
                    disabled={processing || captures.length >= 3}
                    className="rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Capture checkpoint {captures.length + 1} of 3
                  </button>

                  <button
                    onClick={stopCamera}
                    disabled={processing}
                    className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50"
                  >
                    Stop camera
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-semibold">3. Captured checkpoints</h2>

            <div className="space-y-3">
              {[0, 1, 2].map((index) => {
                const capture = captures[index];

                return (
                  <div
                    key={index}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        Checkpoint {index + 1}
                      </p>
                      <p className="text-xs text-slate-500">
                        {capture
                          ? `${capture.capturedAt} · ${capture.seconds}s`
                          : "Waiting for capture"}
                      </p>
                    </div>

                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        capture
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {capture ? "Captured" : "Pending"}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
              <p className="font-semibold text-slate-800">
                {captures.length} of 3 checkpoints captured
              </p>
              <p className="mt-1 text-xs">
                Capture each checkpoint at least one second apart. Three
                separate images are required.
              </p>
            </div>

            <button
              onClick={() => void processAndCompare()}
              disabled={processing || captures.length !== 3 || !selectedSession}
              className="w-full rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {processing ? "Processing and comparing..." : "Process & compare attendance"}
            </button>

            <button
              onClick={resetCaptures}
              disabled={processing || captures.length === 0}
              className="w-full rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              Reset checkpoints
            </button>
          </div>
        </section>

        {aiReport && (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <h2 className="text-lg font-semibold">4. Saved AI report</h2>
              <p className="mt-1 text-sm text-slate-500">
                Report ID: {aiReport.report_id} · {aiReport.class_name} ·{" "}
                {aiReport.subject}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              {aiReport.checkpoints.map((checkpoint) => (
                <div
                  key={checkpoint.checkpoint}
                  className="rounded-lg bg-slate-50 p-4"
                >
                  <p className="text-sm font-semibold">
                    Checkpoint {checkpoint.checkpoint}
                  </p>
                  <p className="mt-2 text-2xl font-bold">
                    {checkpoint.faces_detected}
                  </p>
                  <p className="text-xs text-slate-500">Faces detected</p>
                  <p className="mt-2 text-sm text-emerald-700">
                    {checkpoint.unique_recognized_students} unique identities
                  </p>
                  <p className="text-xs text-slate-500">
                    {checkpoint.unidentified_faces} unidentified faces
                  </p>
                </div>
              ))}
            </div>

            <p className="text-sm text-slate-600">
              {aiReport.recognized_unique_student_count} unique identities
              recognized across all checkpoints out of{" "}
              {aiReport.enrollment_count} AI enrollments.
            </p>

            <p className="text-xs text-slate-500">{aiReport.note}</p>
          </section>
        )}

        {comparison && (
          <section className="space-y-5 rounded-xl border border-indigo-200 bg-white p-5">
            <div>
              <h2 className="text-xl font-bold">
                5. Attendance comparison
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {comparison.class_name} · {comparison.subject} ·{" "}
                {comparison.session_date}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-4">
                <p className="text-xs text-slate-500">Roster size</p>
                <p className="mt-1 text-2xl font-bold">
                  {comparison.roster_size}
                </p>
              </div>

              <div className="rounded-lg bg-emerald-50 p-4">
                <p className="text-xs text-emerald-700">Manual present</p>
                <p className="mt-1 text-2xl font-bold text-emerald-800">
                  {comparison.manual_attendance.present}
                </p>
              </div>

              <div className="rounded-lg bg-red-50 p-4">
                <p className="text-xs text-red-700">Manual absent</p>
                <p className="mt-1 text-2xl font-bold text-red-800">
                  {comparison.manual_attendance.absent}
                </p>
              </div>

              <div className="rounded-lg bg-amber-50 p-4">
                <p className="text-xs text-amber-700">Pending review</p>
                <p className="mt-1 text-2xl font-bold text-amber-800">
                  {comparison.manual_attendance.pending_review}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4">
              <p className="text-sm text-slate-600">
                Unique roster students recognized across checkpoints
              </p>
              <p className="mt-1 text-2xl font-bold">
                {comparison.unique_roster_students_recognized_across_checkpoints}
              </p>
            </div>

            <RollList
              title="Roster students not recognized across checkpoints"
              rolls={comparison.roster_students_not_recognized_across_checkpoints}
            />

            <div>
              <h3 className="mb-3 font-semibold">Checkpoint comparison details</h3>

              <div className="space-y-4">
                {comparison.checkpoints.map((checkpoint, index) => (
                  <div
                    key={index}
                    className="space-y-3 rounded-xl border border-slate-200 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold">
                        Checkpoint {index + 1}
                      </h4>
                      <span className="text-xs text-slate-500">
                        {checkpoint.seconds}s · {checkpoint.faces_detected}{" "}
                        faces detected · {checkpoint.recognized_students}{" "}
                        recognized
                      </span>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <RollList
                        title="Manual present and AI recognized"
                        rolls={checkpoint.manual_present_confirmed_by_ai}
                      />
                      <RollList
                        title="Manual present, not recognized"
                        rolls={checkpoint.manual_present_not_recognized}
                      />
                      <RollList
                        title="Manual absent but AI recognized — review"
                        rolls={checkpoint.manual_absent_but_recognized_review}
                      />
                      <RollList
                        title="Pending students recognized"
                        rolls={checkpoint.pending_students_recognized}
                      />
                      <RollList
                        title="Recognized identities outside this class"
                        rolls={checkpoint.recognized_roll_numbers_outside_class}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <strong>Important:</strong> {comparison.important_note}
              <p className="mt-2">
                This comparison is read-only. Review discrepancies in Manual
                Attendance and explicitly finalize attendance there.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <a
                href="/manual-attendance"
                className="rounded-lg bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Open Manual Attendance
              </a>

              <a
                href="/attendance-comparison"
                className="rounded-lg border border-slate-300 px-5 py-3 text-sm font-semibold hover:bg-slate-50"
              >
                Open Attendance Comparison
              </a>
            </div>
          </section>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          <strong className="text-slate-800">Current prototype scope:</strong>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>Built-in and connected USB webcams through the browser.</li>
            <li>Three separate live camera snapshots per session.</li>
            <li>Saved AI report using the existing three-checkpoint format.</li>
            <li>Read-only comparison with the selected attendance session.</li>
            <li>Faculty review and explicit finalization remain mandatory.</li>
            <li>Direct CCTV stream integration remains a separate step.</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
