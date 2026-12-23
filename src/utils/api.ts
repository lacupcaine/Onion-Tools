const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || "";
const API_BASE = RAW_API_BASE.trim().replace(/\/+$/, "");

export function apiUrl(path: string): string {
  if (!path.startsWith("/")) return path;
  return API_BASE ? `${API_BASE}${path}` : path;
}

export class StaticHostError extends Error {
  constructor(
    message = "Running in static GitHub Pages mode. Using local Browser Voice and offline utilities — deploy the Node server and set VITE_API_BASE_URL for full AI & MP3 studio features.",
  ) {
    super(message);
    this.name = "StaticHostError";
  }
}

export function isStaticHostError(err: unknown): boolean {
  return (
    err instanceof StaticHostError ||
    (err instanceof Error &&
      (err.name === "StaticHostError" ||
        err.message.toLowerCase().includes("static hosting") ||
        err.message.toLowerCase().includes("static github pages")))
  );
}

export async function parseApiJson<T>(
  response: Response,
  fallbackError: string,
): Promise<T> {
  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    if (
      response.status === 404 ||
      response.status === 405 ||
      contentType.includes("text/html")
    ) {
      throw new StaticHostError();
    }
    throw new Error(fallbackError);
  }

  const payload = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || fallbackError);
  }

  return payload;
}
