const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");

export const BACKEND_URL = trimTrailingSlash(
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8001"
);

export const BACKEND_API_URL = `${BACKEND_URL}/api`;

export const STUDENTS_API_URL = `${BACKEND_API_URL}/students`;

export const AI_SERVICE_URL = trimTrailingSlash(
  process.env.NEXT_PUBLIC_AI_SERVICE_URL || "http://127.0.0.1:8002"
);
