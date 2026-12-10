"use client";

/**
 * POSTs JSON to one of our payment routes and returns the body. A refusal
 * comes back as `{ error: { code, message } }` and is thrown as its
 * sentence, so a button can show it as written.
 */
export async function post(url: string, body?: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as
    | { error?: { message?: string } }
    | Record<string, unknown>
    | null;
  if (!response.ok) {
    const message =
      (data as { error?: { message?: string } } | null)?.error?.message ??
      "That did not work. Try again in a moment.";
    throw new Error(message);
  }
  return data as Record<string, unknown>;
}
