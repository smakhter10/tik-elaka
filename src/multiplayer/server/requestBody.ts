export class InvalidMatchBody extends Error {
  constructor(public readonly status: 400 | 413) {
    super(status === 413 ? "Match request exceeds the size limit" : "Request body must be a JSON object");
  }
}

export async function readMatchBody(request: Request, maxBytes = 16_384): Promise<Record<string, unknown>> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null && Number(contentLength) > maxBytes) throw new InvalidMatchBody(413);
  const input = request.body?.getReader();
  if (!input) throw new InvalidMatchBody(400);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  try {
    for (;;) {
      const { done, value } = await input.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        void input.cancel().catch(() => {});
        throw new InvalidMatchBody(413);
      }
      json += decoder.decode(value, { stream: true });
    }
    const value: unknown = JSON.parse(json + decoder.decode());
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new InvalidMatchBody(400);
    return value as Record<string, unknown>;
  } catch (error) {
    throw error instanceof InvalidMatchBody ? error : new InvalidMatchBody(400);
  } finally {
    input.releaseLock();
  }
}
