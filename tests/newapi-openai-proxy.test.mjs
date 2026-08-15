import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import {
  codexNewApiRequestBody,
  startNewApiOpenAiProxy,
} from "../desktop/domains/newapi-openai-proxy.mjs";

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test server failed");
  return `http://127.0.0.1:${address.port}`;
}

async function close(server) {
  if (!server.listening) return;
  await new Promise((resolve) => server.close(resolve));
}

test("Codex NewAPI wrapper separates instructions and keeps a stable cache key", () => {
  const body = codexNewApiRequestBody(
    {
      model: "gpt-5.4",
      input: [
        { role: "developer", content: [{ type: "input_text", text: "system rules" }] },
        { role: "user", content: [{ type: "input_text", text: "hello" }] },
      ],
      tools: [
        { type: "function", name: "lookup", parameters: { type: "object" } },
        { type: "function", name: "fetch", parameters: { type: "object" } },
      ],
      reasoning: { effort: "high", summary: "auto" },
    },
    { sessionId: "stable-session" },
  );

  assert.equal(body.instructions, "system rules");
  assert.deepEqual(body.input, [
    { role: "user", content: [{ type: "input_text", text: "hello" }] },
  ]);
  assert.match(body.prompt_cache_key, /^zlink-[a-f0-9]{40}$/u);
  const anotherSession = codexNewApiRequestBody({
    ...body,
    prompt_cache_key: "different-client-key",
    tools: [...body.tools].reverse(),
  }, { sessionId: "another-session" });
  assert.equal(anotherSession.prompt_cache_key, body.prompt_cache_key);
  assert.equal(body.store, false);
  assert.equal(body.stream, true);
  assert.equal(body.tool_choice, "auto");
  assert.equal(body.parallel_tool_calls, true);
  assert.deepEqual(body.text, { verbosity: "low" });
  assert.deepEqual(body.include, ["reasoning.encrypted_content"]);
});

test("loopback wrapper forwards a Codex-style SSE request only to an allowed NewAPI target", async () => {
  let captured;
  const upstream = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    captured = {
      url: request.url,
      headers: request.headers,
      body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
    };
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "X-Oneapi-Request-Id": "request-from-newapi",
    });
    response.end('data: {"type":"response.completed","response":{"id":"resp_1","status":"completed"}}\n\n');
  });
  const upstreamOrigin = await listen(upstream);
  const proxy = await startNewApiOpenAiProxy({ targets: [upstreamOrigin] });
  try {
    const response = await fetch(`${proxy.baseUrlFor(upstreamOrigin)}/responses`, {
      method: "POST",
      headers: {
        Authorization: "Bearer sk-test-secret",
        "Content-Type": "application/json",
        "session-id": "session-42",
        "x-client-request-id": "request-42",
      },
      body: JSON.stringify({
        model: "gpt-5.4",
        input: [
          { role: "system", content: [{ type: "input_text", text: "be concise" }] },
          { role: "user", content: [{ type: "input_text", text: "ping" }] },
        ],
      }),
    });

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-oneapi-request-id"), "request-from-newapi");
    assert.match(await response.text(), /response\.completed/u);
    assert.equal(captured.url, "/v1/responses");
    assert.equal(captured.headers.authorization, "Bearer sk-test-secret");
    assert.equal(captured.headers.originator, "codex_cli_rs");
    assert.equal(captured.headers["openai-beta"], "responses=experimental");
    assert.equal(captured.headers.session_id, captured.body.prompt_cache_key);
    assert.equal(captured.headers.thread_id, captured.body.prompt_cache_key);
    assert.equal(captured.headers["x-client-request-id"], "request-42");
    assert.equal(captured.body.instructions, "be concise");
    assert.match(captured.body.prompt_cache_key, /^zlink-[a-f0-9]{40}$/u);
    assert.equal(JSON.stringify(captured.body).includes("sk-test-secret"), false);
    assert.throws(
      () => proxy.baseUrlFor("https://unlisted.example"),
      /不在允许列表/u,
    );
  } finally {
    await proxy.close();
    await close(upstream);
  }
});
