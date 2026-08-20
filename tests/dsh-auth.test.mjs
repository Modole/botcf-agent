import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  DEFAULT_MANAGED_NEWAPI_TOKEN_NAME,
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
  ensureManagedNewApiTokens,
  getNewApiAccountUsage,
  isOpenAiNativeModel,
  isManagedNewApiToken,
  loadNewApiAccountAuthorization,
  managedNewApiTokenSpecs,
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
            {
              id: 7,
              name: DEFAULT_MANAGED_NEWAPI_TOKEN_NAME,
              status: 1,
              key: "full-key",
              group: "codex-pro",
              unlimited_quota: true,
            },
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

test("one managed BOTCF key is bound to codex-pro without overriding an explicit key", async () => {
  const created = [];
  let tokenItems = [
    { id: 5, name: "日常开发", status: 1, key: "ordinary-key" },
  ];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("/api/token/?")) {
      return newApiResponse({
        success: true,
        data: { items: tokenItems, total: tokenItems.length },
      });
    }
    if (url.endsWith("/api/user/self/groups")) {
      return newApiResponse({
        success: true,
        data: {
          "codex-pro": { desc: "🚀codex-pro" },
          "claude-pro": { desc: "🚀claude-pro" },
          default: { desc: "默认分组" },
        },
      });
    }
    if (url.endsWith("/api/token/") && init.method === "POST") {
      const body = JSON.parse(String(init.body));
      created.push(body);
      tokenItems = [
        ...tokenItems,
        {
          id: 10 + created.length,
          name: body.name,
          status: 1,
          key: `managed-${created.length}`,
          group: body.group,
          unlimited_quota: true,
          expired_time: -1,
        },
      ];
      return newApiResponse({ success: true, data: null });
    }
    throw new Error(`unexpected request: ${url}`);
  };

  assert.deepEqual(managedNewApiTokenSpecs({
    "codex-pro": { desc: "🚀codex-pro" },
    "claude-pro": { desc: "🚀claude-pro" },
  }), [
    { name: DEFAULT_MANAGED_NEWAPI_TOKEN_NAME, group: "codex-pro" },
  ]);
  const repaired = await ensureManagedNewApiTokens(
    "https://botcf.example",
    { cookie: "session=x", userId: "1" },
    { fetchImpl },
  );
  assert.deepEqual(created.map(({ name, group }) => ({ name, group })), [
    { name: DEFAULT_MANAGED_NEWAPI_TOKEN_NAME, group: "codex-pro" },
  ]);
  assert.equal(repaired.defaultToken.name, DEFAULT_MANAGED_NEWAPI_TOKEN_NAME);
  assert.equal(repaired.managedTokens.every(isManagedNewApiToken), true);
  assert.equal(isManagedNewApiToken("🚀codex-pro"), false);
  assert.equal(
    selectNewApiToken(repaired.tokens, 5, {
      fallbackName: DEFAULT_MANAGED_NEWAPI_TOKEN_NAME,
    })?.id,
    5,
  );
  assert.equal(
    selectNewApiToken(repaired.tokens, 999, {
      fallbackName: DEFAULT_MANAGED_NEWAPI_TOKEN_NAME,
    })?.name,
    DEFAULT_MANAGED_NEWAPI_TOKEN_NAME,
  );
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
            models: [{ id: "gpt-5", name: "gpt-5" }, { id: "model-b", name: "model-b" }],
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
    apiKey: "test-secret-key",
    models: ["gpt-5", "model-b"],
    fetchImpl,
  });

  assert.deepEqual(result, {
    provider: DSH_ACCOUNT_ROUTE_ID,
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
  assert.equal(route.baseURL, "https://edge-cn.botcf.com/v1");
  assert.equal(route.api, "openai-completions");
  assert.deepEqual(route.models.map((model) => model.id), ["gpt-5", "model-b"]);
  assert.equal(routeMutation?.payload.ops.some(
    (op) => op.op === "set" && op.path.at(-1) === DSH_ACCOUNT_OPENAI_ROUTE_ID,
  ), false);
  assert.equal(JSON.stringify(route).includes("test-secret-key"), false);
  assert.deepEqual(
    requests.find((request) => request.method === "session.selectModel")?.payload,
    {
      sessionId: "session-after-login",
      provider: DSH_ACCOUNT_ROUTE_ID,
      model: "gpt-5",
    },
  );
});

test("DSH route composer isolates the requested token routes with reasoning metadata", async () => {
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
              "botcf-token-11-openai": { displayName: "stale-protocol-route" },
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
          { id: "botcf-token-11", models: [{ id: "gpt-5" }, { id: "deepseek-reasoner" }, { id: "plain-chat" }] },
          { id: "botcf-token-12", models: [{ id: "gpt-5" }] },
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

  assert.equal(result.provider, "botcf-token-12");
  assert.equal(result.tokenCount, 2);
  assert.equal(result.routeCount, 2);
  assert.equal(result.modelCount, 4);
  assert.equal(result.uniqueModelCount, 3);
  assert.equal(result.reasoningModelCount, 2);
  const mutation = requests.find((request) => request.method === "settings.mutate");
  assert.ok(mutation.payload.ops.some((op) => op.op === "unset" && op.path.at(-1) === DSH_ACCOUNT_ROUTE_ID));
  assert.ok(mutation.payload.ops.some((op) => op.op === "unset" && op.path.at(-1) === DSH_ACCOUNT_OPENAI_ROUTE_ID));
  assert.ok(mutation.payload.ops.some((op) => op.op === "unset" && op.path.at(-1) === "botcf-token-99"));
  assert.ok(mutation.payload.ops.some((op) => op.op === "unset" && op.path.at(-1) === "botcf-token-11-openai"));
  assert.equal(mutation.payload.ops.some((op) => op.path.at(-1) === "local"), false);
  const primary = mutation.payload.ops.find((op) => op.path.at(-1) === "botcf-token-11").value;
  assert.equal(primary.apiKeyEnv, `${DSH_TOKEN_CREDENTIAL_PREFIX}11`);
  assert.equal(primary.api, "openai-completions");
  assert.deepEqual(primary.models.map((model) => model.id), ["gpt-5", "deepseek-reasoner", "plain-chat"]);
  assert.deepEqual(primary.models[0].reasoningEfforts, {
    off: null,
    minimal: "minimal",
    low: "low",
    medium: "medium",
    high: "high",
    xhigh: "xhigh",
  });
  assert.equal(primary.models[0].compat.supportsReasoningEffort, true);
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
    { sessionId: "blank-session", provider: "botcf-token-12", model: "gpt-5" },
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
  const sol = newApiModelCapability("gpt-5.6-sol");
  assert.equal(sol.rule, "openai-gpt-5.6-family");
  assert.deepEqual(sol.efforts, ["off", "low", "medium", "high", "xhigh", "max"]);
  assert.equal(newApiModelProfile("gpt-5.6-sol-openai-compact").reasoningEfforts.max, "max");
  assert.equal(newApiModelCapability("gpt-5.5").efforts.includes("max"), false);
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

test("real DSH runtime accepts isolated token routes and reasoning levels", async () => {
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
    assert.equal(result.routeCount, 2);
    assert.equal(result.reasoningModelCount, 3);
    assert.equal(result.provider, "botcf-token-31");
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

test("automatic-login profile falls back to process memory without writing plaintext", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "botcf-auth-session-profile-"));
  const filePath = path.join(root, "login-profile.json");
  try {
    const store = new LoginProfileStore({
      filePath,
      safeStorage: { isEncryptionAvailable: () => false },
    });
    const saved = await store.save({
      username: "user",
      displayName: "User",
      autoLogin: true,
      password: "test-session-password",
      selectedTokenId: 9,
    });
    assert.equal(saved.autoLoginEnabled, true);
    assert.equal(saved.sessionOnly, true);
    assert.equal((await readFile(filePath, "utf8")).includes("test-session-password"), false);
    assert.deepEqual(await store.load(), {
      username: "user",
      displayName: "User",
      autoLogin: true,
      password: "test-session-password",
      hasPassword: true,
      passwordLocked: false,
      sessionOnly: true,
      selectedTokenId: 9,
    });
    await store.clearSecret();
    assert.equal((await store.load()).password, "");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("NewAPI authorization loads only the explicitly selected token key", async () => {
  const keyRequests = [];
  const tokenItems = Array.from({ length: 7 }, (_, index) => ({
    id: index + 1,
    name: `token-${index + 1}`,
    status: 1,
  }));
  const fetchImpl = async (input) => {
    const url = String(input);
    if (url.includes("/api/token/?")) {
      return newApiResponse({ success: true, data: { items: tokenItems, total: 7 } });
    }
    if (url.endsWith("/api/user/models")) {
      return newApiResponse({ success: true, data: ["deepseek-chat", "account-only-model"] });
    }
    if (/\/api\/token\/\d+\/key$/u.test(url)) {
      keyRequests.push(url);
      return newApiResponse({ success: true, data: { key: `key-${url.match(/\d+/u)[0]}` } });
    }
    if (url.endsWith("/v1/models")) {
      return newApiResponse({ data: [{ id: "deepseek-chat" }] });
    }
    throw new Error(`unexpected request: ${url}`);
  };
  const authorization = await loadNewApiAccountAuthorization({
    platformUrl: "https://botcf.example",
    session: { cookie: "session=x", userId: "1" },
    selectedTokenId: 3,
    fetchImpl,
  });
  assert.deepEqual(
    authorization.tokenAuthorizations.map(({ token }) => token.id),
    [3],
  );
  assert.deepEqual(authorization.models, ["deepseek-chat"]);
  assert.deepEqual(keyRequests, ["https://botcf.example/api/token/3/key"]);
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
