import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const MAX_REQUEST_BYTES = 32 * 1024 * 1024;
const PROMPT_CACHE_PREFIX_BYTES = 8192;
const CODEX_INCLUDE = "reasoning.encrypted_content";
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const FORWARDED_RESPONSE_HEADERS = Object.freeze([
  "content-type",
  "x-request-id",
  "x-oneapi-request-id",
  "openai-processing-ms",
  "retry-after",
  "retry-after-ms",
  "x-ratelimit-limit-requests",
  "x-ratelimit-limit-tokens",
  "x-ratelimit-remaining-requests",
  "x-ratelimit-remaining-tokens",
  "x-ratelimit-reset-requests",
  "x-ratelimit-reset-tokens",
]);

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

function cleanText(value, limit = 512) {
  return typeof value === "string" && value.trim() && value.length <= limit &&
      !/[\r\n\0]/u.test(value)
    ? value.trim()
    : "";
}

function normalizedTarget(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim().replace(/\/+$/u, ""));
    if (!["http:", "https:"].includes(url.protocol)) return "";
    if (url.username || url.password || url.search || url.hash) return "";
    return url.href.replace(/\/+$/u, "");
  } catch {
    return "";
  }
}

function responseEndpoint(target) {
  return `${target}${/\/v1$/iu.test(target) ? "" : "/v1"}/responses`;
}

function contentText(content) {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      const item = record(part);
      return ["input_text", "text"].includes(item?.type) && typeof item.text === "string"
        ? item.text.trim()
        : "";
    })
    .filter(Boolean)
    .join("\n");
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(
      (key) => `${JSON.stringify(key)}:${stableJson(value[key])}`,
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}

function truncatedUtf8(value, maxBytes = PROMPT_CACHE_PREFIX_BYTES) {
  const text = typeof value === "string" ? value : stableJson(value);
  const bytes = Buffer.from(text || "", "utf8");
  return bytes.length <= maxBytes
    ? text
    : bytes.subarray(0, maxBytes).toString("utf8");
}

function promptCacheKey(body, sessionId) {
  const tools = Array.isArray(body.tools)
    ? [...body.tools].sort((left, right) => {
        const leftItem = record(left);
        const rightItem = record(right);
        const leftName = String(leftItem?.name || record(leftItem?.function)?.name || leftItem?.type || "");
        const rightName = String(rightItem?.name || record(rightItem?.function)?.name || rightItem?.type || "");
        return leftName.localeCompare(rightName, "en");
      })
    : [];
  const instructions = typeof body.instructions === "string" ? body.instructions.trim() : "";
  const firstInput = Array.isArray(body.input) ? body.input[0] : body.input;
  const identity = instructions || tools.length
    ? ["prefix", instructions, tools]
    : ["session", body.model, cleanText(sessionId, 512) || truncatedUtf8(firstInput)];
  return `zlink-${createHash("sha256")
    .update(stableJson(identity))
    .digest("hex")
    .slice(0, 40)}`;
}

function splitInstructions(input) {
  if (!Array.isArray(input)) return { input: [], instructions: "" };
  const instructions = [];
  let boundary = 0;
  for (; boundary < input.length; boundary += 1) {
    const item = record(input[boundary]);
    if (!item || !["system", "developer"].includes(item.role)) break;
    const value = contentText(item.content);
    if (value) instructions.push(value);
  }
  return {
    input: input.slice(boundary),
    instructions: instructions.join("\n\n"),
  };
}

export function codexNewApiRequestBody(value, { sessionId = "" } = {}) {
  const body = record(value);
  if (!body || typeof body.model !== "string" || !body.model.trim()) {
    throw new Error("NewAPI OpenAI 请求缺少模型");
  }
  const separated = splitInstructions(body.input);
  const declaredInstructions = typeof body.instructions === "string"
    ? body.instructions.trim()
    : "";
  const instructions = [declaredInstructions, separated.instructions]
    .filter(Boolean)
    .join("\n\n") || "You are a helpful assistant.";
  const include = [...new Set([
    ...(Array.isArray(body.include) ? body.include.filter((item) => typeof item === "string") : []),
    CODEX_INCLUDE,
  ])];
  const request = {
    ...body,
    model: body.model.trim(),
    store: false,
    stream: true,
    instructions,
    input: separated.input,
    text: record(body.text) || { verbosity: "low" },
    include,
    tool_choice: body.tool_choice ?? "auto",
    parallel_tool_calls: body.parallel_tool_calls ?? true,
  };
  return {
    ...request,
    prompt_cache_key: promptCacheKey(request, sessionId),
  };
}

async function jsonBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_REQUEST_BYTES) throw new Error("NewAPI OpenAI 请求内容过大");
    chunks.push(chunk);
  }
  if (!chunks.length) throw new Error("NewAPI OpenAI 请求为空");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("NewAPI OpenAI 请求不是有效 JSON");
  }
}

function jsonError(response, status, message) {
  if (response.headersSent) {
    response.destroy();
    return;
  }
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify({ error: { message, type: "botcf_codex_proxy_error" } }));
}

function upstreamHeaders(request, cacheKey) {
  const authorization = cleanText(request.headers.authorization, 16_384);
  if (!/^Bearer\s+\S+/iu.test(authorization)) {
    throw new Error("NewAPI OpenAI 请求缺少 Bearer Token");
  }
  const requestId = cleanText(request.headers["x-client-request-id"], 512) || cacheKey;
  return {
    Accept: "text/event-stream",
    Authorization: authorization,
    "Content-Type": "application/json",
    "OpenAI-Beta": "responses=experimental",
    originator: "codex_cli_rs",
    "User-Agent": "codex_cli_rs (BOTCF DSH)",
    session_id: cacheKey,
    thread_id: cacheKey,
    "session-id": cacheKey,
    "thread-id": cacheKey,
    ...(requestId ? { "x-client-request-id": requestId } : {}),
  };
}

function copiedResponseHeaders(upstream) {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

export async function startNewApiOpenAiProxy({ targets, fetchImpl = fetch } = {}) {
  const targetById = new Map();
  const idByTarget = new Map();
  for (const value of Array.isArray(targets) ? targets : []) {
    const target = normalizedTarget(value);
    if (!target || idByTarget.has(target)) continue;
    const id = randomUUID();
    idByTarget.set(target, id);
    targetById.set(id, target);
  }
  if (!targetById.size) throw new Error("NewAPI OpenAI 适配层没有可用目标");

  const server = createServer(async (request, response) => {
    try {
      if (!LOOPBACK_ADDRESSES.has(request.socket.remoteAddress || "")) {
        jsonError(response, 403, "禁止访问 NewAPI OpenAI 适配层");
        return;
      }
      const url = new URL(request.url || "/", "http://127.0.0.1");
      if (request.method === "GET" && url.pathname === "/health") {
        response.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "application/json" });
        response.end('{"ok":true}');
        return;
      }
      const match = /^\/targets\/([0-9a-f-]+)\/v1\/responses$/iu.exec(url.pathname);
      const target = match ? targetById.get(match[1]) : "";
      if (request.method !== "POST" || !target) {
        jsonError(response, 404, "NewAPI OpenAI 适配地址无效");
        return;
      }
      if (!/^application\/json(?:\s*;|$)/iu.test(request.headers["content-type"] || "")) {
        jsonError(response, 415, "NewAPI OpenAI 仅接受 JSON 请求");
        return;
      }

      const sessionId = cleanText(
        request.headers.session_id || request.headers["session-id"],
        512,
      );
      const body = codexNewApiRequestBody(await jsonBody(request), { sessionId });
      const headers = upstreamHeaders(request, body.prompt_cache_key);
      const controller = new AbortController();
      request.once("aborted", () => controller.abort());
      const upstream = await fetchImpl(responseEndpoint(target), {
        method: "POST",
        redirect: "error",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      response.writeHead(upstream.status, copiedResponseHeaders(upstream));
      if (!upstream.body) {
        response.end();
        return;
      }
      await pipeline(Readable.fromWeb(upstream.body), response);
    } catch (error) {
      if (request.destroyed || response.destroyed) return;
      jsonError(
        response,
        502,
        error instanceof Error ? error.message : "NewAPI OpenAI 转发失败",
      );
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("NewAPI OpenAI 适配层未能绑定本机端口");
  }
  const origin = `http://127.0.0.1:${address.port}`;
  return Object.freeze({
    origin,
    baseUrlFor(value) {
      const target = normalizedTarget(value);
      const id = idByTarget.get(target);
      if (!id) throw new Error("NewAPI OpenAI 目标不在允许列表中");
      return `${origin}/targets/${id}/v1`;
    },
    async close() {
      if (!server.listening) return;
      await new Promise((resolve) => server.close(resolve));
    },
  });
}
