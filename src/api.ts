// Thin, typed client for the MATSELECT AI FastAPI backend.
// The base URL can be overridden with VITE_API_URL (e.g. in a .env file).
export const API: string = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8000";

const OFFLINE_MESSAGE = `Cannot reach the MATSELECT AI API at ${API}. Start it from the project folder with: uvicorn api.main:app --reload --port 8000`;

type ValidationItem = { loc?: (string | number)[]; msg?: string };

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json();
    const detail = body?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) {
      return (detail as ValidationItem[])
        .map((item) => {
          const field = item.loc?.filter((part) => part !== "body").join(" › ");
          return field ? `${field}: ${item.msg}` : (item.msg ?? "Invalid value");
        })
        .join("; ");
    }
  } catch {
    /* fall through */
  }
  return `Request failed (${response.status}).`;
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, init);
  } catch {
    throw new Error(OFFLINE_MESSAGE);
  }
  if (!response.ok) throw new Error(await errorMessage(response));
  return response;
}

const jsonInit = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function apiGet<T>(path: string): Promise<T> {
  return (await send(path)).json() as Promise<T>;
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return (await send(path, jsonInit(body))).json() as Promise<T>;
}

export async function apiPostBlob(path: string, body: unknown): Promise<Blob> {
  return (await send(path, jsonInit(body))).blob();
}
