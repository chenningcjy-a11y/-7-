export async function fetchJsonSafely<T>(
  url: string,
  options?: RequestInit,
  retries = 1
): Promise<T> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, options);
      const rawText = await resp.text();
      const trimmed = rawText.trim();

      const looksLikeHtml =
        trimmed.startsWith("<") ||
        (resp.headers.get("content-type") || "").toLowerCase().includes("text/html");

      if (looksLikeHtml || !trimmed) {
        const isTransientGateway = resp.status >= 500 || resp.status === 429 || resp.status === 0;
        if (attempt < retries && isTransientGateway) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        throw new Error(
          `服务接口暂时返回了非 JSON 响应（HTTP ${resp.status || 502}），可能是请求耗时较长或服务正在重启，请稍后重试。`
        );
      }

      let parsed: any;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        if (attempt < retries && resp.status >= 500) {
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        throw new Error(`服务端返回数据格式异常（HTTP ${resp.status}），请稍后重试。`);
      }

      if (!resp.ok) {
        const errMsg =
          typeof parsed?.error === "string" && parsed.error.trim()
            ? parsed.error.trim()
            : `请求失败（HTTP ${resp.status}），请稍后重试。`;
        throw new Error(errMsg);
      }

      return parsed as T;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      const msg = lastError.message;
      const isNetworkOrGateway =
        msg.includes("Failed to fetch") ||
        msg.includes("NetworkError") ||
        msg.includes("Load failed") ||
        msg.includes("非 JSON 响应");
      if (attempt < retries && isNetworkOrGateway) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error("网络请求失败，请稍后重试。");
}
