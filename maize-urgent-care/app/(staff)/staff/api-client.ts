export async function sendJson(
  url: string,
  method: "POST" | "PATCH",
  body: unknown,
): Promise<void> {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as {
    message?: string;
    error?: string;
  } | null;
  if (!response.ok) {
    const error = new Error(payload?.message ?? "Request failed.");
    (error as Error & { code?: string }).code = payload?.error;
    throw error;
  }
}
