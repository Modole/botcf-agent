import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  DSH_ACCOUNT_CREDENTIAL_REF,
  DSH_ACCOUNT_OPENAI_ROUTE_ID,
  DSH_ACCOUNT_ROUTE_ID,
  DSH_TOKEN_CREDENTIAL_PREFIX,
  LoginProfileStore,
  NewApiReasoningOverrideStore,
  authorizeNewApiAccount,
  configureDshAccountRoute,
  configureDshTokenRoutes,
  dshTokenOpenAiRouteId,
  getNewApiAccountUsage,
  isOpenAiNativeModel,
  newApiModelCapability,
  newApiModelCatalog,
  newApiModelProfile,
  selectNewApiToken,
} from "../desktop/domains/auth.mjs";
import { startDshRuntime } from "../desktop/dsh-runtime.mjs";
import { assertTrustedDesktopSender } from "../desktop/ipc-security.mjs";

function newApiResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

test("NewAPI authorization fails over, selects the newest enabled token, and loads models", async () => {
  const calls = [];
  const fetchImpl = async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://primary.example")) throw new Error("offline");
    if (url.endsWith("/api/user/login")) {
      return newApiResponse(
        {
          success: true,
          data: {
            id: 42,
            username: "laobos-user",
            display_name: "劳用户",
            group: "default",
          },
        },
        { headers: { "Set-Cookie": "session=session-cookie; Path=/; HttpOnly" } },
      );
    }
    if (url.includes("/api/token/?")) {
      return newApiResponse({
        success: true,
        data: {
          items: [
            { id: 3, name: "disabled", status: 2, key: "old" },
            { id: 7, name: "active", status: 1, key: "full-key" },
          ],
          total: 2,
        },
      });
    }
    if (url.endsWith("/api/user/models")) {
      return newApiResponse({
        success: true,
        data: ["deepseek-chat", { id: "gpt-5" }, "vendor/model-skipped"],
      });
    }
    if (url.endsWith("/v1/models")) {
      return newApiResponse({
        object: "list",
        data: [
          { id: "deepseek-chat" },
          { id: "gpt-5", reasoning: { supported_efforts: ["low", "high"] } },
        ],
      });
    }
    throw new Error(`unexpected request: ${url}`);
  };

  const authorized = await authorizeNewApiAccount({
    routes: ["https://primary.example", "https://backup.example"],
    username: "laobos-user",
    password: "test-password",
    fetchImpl,
  });

  assert.equal(authorized.platformUrl, "https://backup.example");
  assert.equal(authorized.user.displayName, "劳用户");
  assert.equal(authorized.selectedToken.id, 7);
  assert.equal(authorized.apiKey, "sk-full-key");
  assert.deepEqual(authorized.models, ["deepseek-chat", "gpt-5"]);
  assert.deepEqual(authorized.modelMetadata, [{
    id: "gpt-5",
    reasoningDeclared: true,
    reasoningEfforts: ["low", "high"],
  }]);
  assert.deepEqual(authorized.modelDiscovery, {
    available: true,
    catalogModelCount: 2,
    declaredModelCount: 1,
  });
  assert.ok(calls.some((url) => url.startsWith("https://primary.example")));
});

test("saved enabled NewAPI token wins over the newest fallback", () => {
  const tokens = [
    { id: 4, name: "saved", status: 1 },
    { id: 8, name: "newest", status: 1 },
  ];
  assert.equal(selectNewApiToken(tokens, 4)?.id, 4);
  assert.equal(selectNewApiToken(tokens, 99)?.id, 8);
});

test("DSH route configuration stores the key separately and selects a default model", async () => {
  const requests = [];
  const fetchImpl = async (_input, init) => {
    const request = JSON.parse(String(init.body));
    requests.push({ method: request.method, payload: request.payload });
    const values = {
      "settings.describe": {
        writable: true,
        hasDocument: true,
        namespaces: [
          {
            ns: "llm-pi-ai",
            value: { providers: {} },
            applies: "live",
            revision: 2,
            secrets: [],
          },
        ],
      },
      "credentials.set": {},
      "settings.mutate": {
        ns: "llm-pi-ai",
        value: {},
        applies: "live",
        revision: 3,
        secrets: [],
      },
      "llm.models": {
        groups: [
          {
            id: DSH_ACCOUNT_ROUTE_ID,
            name: "BOTCF NewAPI",
            models: [{ id: "model-b", name: "model-b" }],
          },
          {
            id: DSH_ACCOUNT_OPENAI_ROUTE_ID,
            name: "BOTCF NewAPI · OpenAI",
            models: [{ id: "gpt-5", name: "gpt-5" }],
          },
        ],
        failures: [],
      },
      "session.list": { items: [] },
      "session.create": { sessionId: "session-after-login" },
      "session.selectModel": {
        selected: { provider: DSH_ACCOUNT_ROUTE_ID, model: "model-a" },
      },
    };
    return newApiResponse({
      type: "server-response",
      rpcId: request.rpcId,
      result: { ok: true, value: values[request.method] },
    });
  };

  const result = await configureDshAccountRoute({
    dshUrl: "http://127.0.0.1:39123",
    platformUrl: "https://edge-cn.botcf.com",
    openAiBaseUrl: "http://127.0.0.1:39124/targets/account/v1",
    apiKey: "test-secret-key",
    models: ["gpt-5", "model-b"],
    fetchImpl,
  });

  assert.deepEqual(result, {
    provider: DSH_ACCOUNT_OPENAI_ROUTE_ID,
    model: "gpt-5",
    modelCount: 2,
    sessionId: "session-after-login",
  });
  assert.deepEqual(
    requests.find((request) => request.method === "credentials.set")?.payload,
    { ref: DSH_ACCOUNT_CREDENTIAL_REF, value: "test-secret-key" },
  );
  const routeMutation = requests.find((request) => request.method === "settings.mutate");
  const route = routeMutation?.payload.ops.find(
    (op) => op.path.at(-1) === DSH_ACCOUNT_ROUTE_ID,
  ).value;
  const openAiRoute = routeMutation?.payload.ops.find(
    (op) => op.path.at(-1) === DSH_ACCOUNT_OPENAI_ROUTE_ID,
  ).value;
  assert.equal(route.baseURL, "https://edge-cn.botcf.com/v1");
  assert.equal(route.api, "openai-completions");
  assert.deepEqual(route.models, [{ id: "model-b" }]);
  assert.equal(openAiRoute.api, "openai-responses");
  assert.equal(openAiRoute.baseURL, "http://127.0.0.1:39124/targets/account/v1");
  assert.deepEqual(openAiRoute.models[0].id, "gpt-5");
  assert.equal(openAiRoute.models[0].compat, undefined);
  assert.equal(JSON.stringify(route).includes("test-secret-key"), false);
  assert.deepEqual(
    requests.find((request) => request.method === "session.selectModel")?.payload,
    {
      sessionId: "session-after-login",
      provider: DSH_ACCOUNT_OPENAI_ROUTE_ID,
      model: "gpt-5",
    },
  );
});

test("all enabled NewAPI tokens become isolated DSH routes with reasoning metadata", async () => {
  const requests = [];
  const fetchImpl = async (_input, init) => {
    const request = JSON.parse(String(init.body));
    requests.push({ method: request.method, payload: request.payload });
    const values = {
      "settings.describe": {
        writable: true,
        namespaces: [{
          ns: "llm-pi-ai",
          value: {
            providers: {
              [DSH_ACCOUNT_ROUTE_ID]: { displayName: "legacy" },
              [DSH_ACCOUNT_OPENAI_ROUTE_ID]: { displayName: "legacy-openai" },
              "botcf-token-99": { displayName: "stale" },
              "botcf-token-12": { displayName: "old-completions-route" },
              local: { displayName: "keep" },
            },
          },
          revision: 9,
        }],
      },
      "credentials.set": {},
      "credentials.unset": {},
      "settings.mutate": { revision: 10 },
      "llm.models": {
        groups: [
          { id: "botcf-token-11", models: [{ id: "deepseek-reasoner" }, { id: "plain-chat" }] },
          { id: "botcf-token-11-openai", models: [{ id: "gpt-5" }] },
          { id: "botcf-token-12-openai", models: [{ id: "gpt-5" }] },
        ],
        failures: [],
      },
      "session.list": { items: [{ sessionId: "blank-session", blank: true }] },
      "session.selectModel": { selected: {} },
    };
    return newApiResponse({
      type: "server-response",
      rpcId: request.rpcId,
      result: { ok: true, value: values[request.method] },
    });
  };

  const result = await configureDshTokenRoutes({
    dshUrl: "http://127.0.0.1:39123",
    platformUrl: "https://edge-cn.botcf.com",
    openAiBaseUrl: "http://127.0.0.1:39124/targets/token/v1",
    tokenAuthorizations: [
      {
        token: { id: 11, name: "primary", status: 1, modelLimitsEnabled: false },
        apiKey: "test-primary-key",
      },
      {
        token: { id: 12, name: "limited", status: 1, modelLimitsEnabled: true, modelLimits: "gpt-5" },
        apiKey: "test-limited-key",
      },
      {
        token: { id: 13, name: "disabled", status: 2 },
        apiKey: "test-disabled-key",
      },
    ],
    models: ["gpt-5", "deepseek-reasoner", "plain-chat"],
    selectedTokenId: 12,
    fetchImpl,
  });

  assert.equal(result.provider, "botcf-token-12-openai");
  assert.equal(result.tokenCount, 2);
  assert.equal(result.routeCount, 3);
  assert.equal(result.modelCount, 4);
  assert.equal(result.uniqueModelCount, 3);
  assert.equal(result.reasoningModelCount, 2);
  const mutation = requests.find((request) => request.method === "settings.mutate");
  assert.ok(mutation.payload.ops.some((op) => op.op === "unset" && op.path.at(-1) === DSH_ACCOUNT_ROUTE_ID));
  assert.ok(mutation.payload.ops.some((op) => op.op === "unset" && op.path.at(-1) === DSH_ACCOUNT_OPENAI_ROUTE_ID));
  assert.ok(mutation.payload.ops.some((op) => op.op === "unset" && op.path.at(-1) === "botcf-token-99"));
  assert.ok(mutation.payload.ops.some((op) => op.op === "unset" && op.path.at(-1) === "botcf-token-12"));
  assert.equal(mutation.payload.ops.some((op) => op.path.at(-1) === "local"), false);
  const primary = mutation.payload.ops.find((op) => op.path.at(-1) === "botcf-token-11").value;
  const primaryOpenAi = mutation.payload.ops.find(
    (op) => op.path.at(-1) === "botcf-token-11-openai",
  ).value;
  assert.equal(primary.apiKeyEnv, `${DSH_TOKEN_CREDENTIAL_PREFIX}11`);
  assert.equal(primary.api, "openai-completions");
  assert.deepEqual(primary.models.map((model) => model.id), ["deepseek-reasoner", "plain-chat"]);
  assert.equal(primaryOpenAi.apiKeyEnv, `${DSH_TOKEN_CREDENTIAL_PREFIX}11`);
  assert.equal(primaryOpenAi.api, "openai-responses");
  assert.equal(primaryOpenAi.baseURL, "http://127.0.0.1:39124/targets/token/v1");
  assert.deepEqual(primaryOpenAi.models.map((model) => model.id), ["gpt-5"]);
  assert.deepEqual(primaryOpenAi.models[0].reasoningEfforts, {
    off: null,
    minimal: "minimal",
    low: "low",
    medium: "medium",
    high: "high",
    xhigh: "xhigh",
  });
  assert.equal(primaryOpenAi.models[0].compat, undefined);
  assert.equal(JSON.stringify(mutation).includes("test-primary-key"), false);
  const unsetCredentialRefs = requests
    .filter((request) => request.method === "credentials.unset")
    .map((request) => request.payload.ref);
  assert.deepEqual(unsetCredentialRefs.sort(), [
    DSH_ACCOUNT_CREDENTIAL_REF,
    `${DSH_TOKEN_CREDENTIAL_PREFIX}99`,
  ].sort());
  assert.deepEqual(
    requests.find((request) => request.method === "session.selectModel").payload,
    { sessionId: "blank-session", provider: "botcf-token-12-openai", model: "gpt-5" },
  );
});

test("NewAPI OpenAI model detection follows DSH native Responses families", () => {
  for (const id of ["gpt-4o", "gpt-5.4", "o1", "o4-mini", "chatgpt-4o-latest", "codex-mini-latest"]) {
    assert.equal(isOpenAiNativeModel(id), true, id);
  }
  for (const id of ["deepseek-chat", "claude-sonnet-4-6", "gemini-3-pro", "qwen3-235b"]) {
    assert.equal(isOpenAiNativeModel(id), false, id);
  }
  assert.equal(dshTokenOpenAiRouteId(12), "botcf-token-12-openai");
});

test("NewAPI reasoning profiles stay capability-aware", () => {
  assert.equal(newApiModelProfile("plain-chat").reasoningEfforts, undefined);
  assert.equal(newApiModelProfile("deepseek-reasoner").compat.thinkingFormat, "deepseek");
  assert.equal(newApiModelProfile("qwen3-235b").compat.thinkingFormat, "qwen");
  assert.equal(newApiModelProfile("gpt-5.4").compat.supportsReasoningEffort, true);
});

test("NewAPI model capabilities prefer manual overrides, then upstream declarations, then rules", () => {
  const catalog = newApiModelCatalog([
    {
      id: "gpt-5.4",
      reasoning: {
        supported_efforts: ["none", "low", "high"],
        default_effort: "high",
      },
    },
    { id: "plain-chat", capabilities: { reasoning: false } },
    { id: "no-metadata" },
  ]);
  assert.deepEqual(catalog.models, ["gpt-5.4", "plain-chat", "no-metadata"]);
  assert.deepEqual(catalog.metadata, [
    {
      id: "gpt-5.4",
      reasoningDeclared: true,
      reasoningEfforts: ["off", "low", "high"],
      defaultEffort: "high",
    },
    {
      id: "plain-chat",
      reasoningDeclared: true,
      reasoningEfforts: [],
    },
  ]);

  const upstream = newApiModelCapability("gpt-5.4", { metadata: catalog.metadata[0] });
  assert.equal(upstream.source, "upstream");
  assert.deepEqual(upstream.efforts, ["off", "low", "high"]);
  assert.equal(upstream.defaultEffort, "high");

  const manual = newApiModelCapability("gpt-5.4", {
    metadata: catalog.metadata[0],
    override: ["off", "medium", "max"],
  });
  assert.equal(manual.source, "manual");
  assert.deepEqual(manual.efforts, ["off", "medium", "max"]);
  assert.equal(newApiModelProfile("plain-chat", { override: [] }).reasoningEfforts, false);
  assert.equal(newApiModelCapability("deepseek-reasoner").source, "rule");
  assert.equal(newApiModelCapability("no-metadata").source, "unknown");
});

test("NewAPI account usage reports total, used, remaining and requests", async () => {
  const usage = await getNewApiAccountUsage(
    "https://edge-cn.botcf.com",
    { cookie: "session=test", userId: "42" },
    {
      fetchImpl: async () => newApiResponse({
        success: true,
        data: { quota: 750_000, used_quota: 250_000, request_count: 21 },
      }),
    },
  );
  assert.deepEqual(
    { used: usage.usedQuota, remaining: usage.remainingQuota, total: usage.totalQuota, requests: usage.requestCount },
    { used: 250_000, remaining: 750_000, total: 1_000_000, requests: 21 },
  );
});

test("real DSH runtime accepts multi-token routes and reasoning levels", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "laobos-newapi-routes-"));
  const workspace = path.join(root, "workspace");
  await mkdir(workspace);
  const runtime = startDshRuntime({
    nodeExecutable: process.execPath,
    dshBin: path.resolve("node_modules/@deepseek-ai/dsh/lib/bin.js"),
    patchFile: path.resolve("config/laobos.cordis.patch.yml"),
    workspace,
    dshHome: path.join(root, "dsh"),
  });
  try {
    const result = await configureDshTokenRoutes({
      dshUrl: await runtime.ready,
      platformUrl: "https://edge-cn.botcf.com",
      openAiBaseUrl: "http://127.0.0.1:9/targets/runtime/v1",
      tokenAuthorizations: [
        {
          token: { id: 31, name: "runtime-a", status: 1, modelLimitsEnabled: false },
          apiKey: "test-runtime-key-a",
        },
        {
          token: { id: 32, name: "runtime-b", status: 1, modelLimitsEnabled: true, modelLimits: "gpt-5" },
          apiKey: "test-runtime-key-b",
        },
      ],
      models: ["gpt-5", "deepseek-reasoner", "plain-chat"],
      modelMetadata: [{
        id: "gpt-5",
        reasoningDeclared: true,
        reasoningEfforts: ["off", "low", "high"],
      }],
      reasoningOverrides: { "plain-chat": ["off", "medium"] },
      selectedTokenId: 31,
    });
    assert.equal(result.tokenCount, 2);
    assert.equal(result.routeCount, 3);
    assert.equal(result.reasoningModelCount, 3);
    assert.equal(result.provider, "botcf-token-31-openai");
  } finally {
    await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("NewAPI reasoning overrides persist per account scope and support reset", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "laobos-newapi-capabilities-"));
  const filePath = path.join(root, "newapi-model-capabilities.json");
  try {
    const store = new NewApiReasoningOverrideStore({ filePath });
    await store.set("https://edge-cn.botcf.com\n42", "gpt-5", ["off", "low", "high"]);
    await store.set("https://edge-cn.botcf.com\n99", "gpt-5", ["medium"]);
    assert.deepEqual(await store.load("https://edge-cn.botcf.com\n42"), {
      "gpt-5": ["off", "low", "high"],
    });
    assert.deepEqual(await store.load("https://edge-cn.botcf.com\n99"), {
      "gpt-5": ["medium"],
    });
    await store.set("https://edge-cn.botcf.com\n42", "gpt-5", null);
    assert.deepEqual(await store.load("https://edge-cn.botcf.com\n42"), {});
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("automatic-login profile encrypts the password and never stores plaintext", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "laobos-auth-profile-"));
  const filePath = path.join(root, "login-profile.json");
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`encrypted:${value}`, "utf8"),
    decryptString: (value) => value.toString("utf8").replace(/^encrypted:/u, ""),
  };
  try {
    const store = new LoginProfileStore({ filePath, safeStorage });
    const saved = await store.save({
      username: "user",
      displayName: "User",
      autoLogin: true,
      password: "test-password",
      selectedTokenId: 9,
    });
    assert.equal(saved.autoLoginEnabled, true);
    const raw = await readFile(filePath, "utf8");
    assert.equal(raw.includes("test-password"), false);
    assert.equal((await store.load()).password, "test-password");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("desktop sender policy trusts the exact local login page but rejects other files", () => {
  const webContents = { getURL: () => "file:///app/desktop/login/index.html" };
  const window = {
    isDestroyed: () => false,
    webContents,
  };
  const options = {
    getMainWindow: () => window,
    getRuntimeUrl: () => "http://127.0.0.1:31111",
    getLoginUrl: () => "file:///app/desktop/login/index.html",
  };
  assert.doesNotThrow(() =>
    assertTrustedDesktopSender({ sender: webContents, senderFrame: { url: webContents.getURL() } }, options),
  );
  assert.throws(
    () =>
      assertTrustedDesktopSender(
        { sender: webContents, senderFrame: { url: "file:///app/other.html" } },
        options,
      ),
    /来源不受信任/u,
  );
});
