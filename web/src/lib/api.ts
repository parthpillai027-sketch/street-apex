/** fetch wrapper: JSON in, JSON out, server error messages surfaced as Error.message. */
export async function api<T>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? "GET",
      ...(opts.body !== undefined ? { headers: { "content-type": "application/json" }, body: JSON.stringify(opts.body) } : {}),
    });
  } catch {
    throw new Error("Can't reach the server. Check your connection.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}
