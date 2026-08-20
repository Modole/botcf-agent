import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const DEFAULT_NEWAPI_ROUTES = Object.freeze([
  "https://edge-cn.botcf.com",
  "https://botcf.com",
]);
export const DSH_ACCOUNT_ROUTE_ID = "botcf-newapi";
export const DSH_ACCOUNT_OPENAI_ROUTE_ID = `${DSH_ACCOUNT_ROUTE_ID}-openai`;
export const DSH_ACCOUNT_CREDENTIAL_REF = "BOTCF_NEWAPI_KEY";
export const DSH_TOKEN_ROUTE_PREFIX = "botcf-token-";
export const DSH_OPENAI_ROUTE_SUFFIX = "-openai";
export const DSH_TOKEN_CREDENTIAL_PREFIX = "BOTCF_NEWAPI_TOKEN_";
export const DEFAULT_MANAGED_NEWAPI_TOKEN_NAME = "BOTCF 客户端专属";
export const DEFAULT_MANAGED_NEWAPI_GROUP = "codex-pro";
export const DEFAULT_MANAGED_NEWAPI_GROUP_LABEL = "🚀codex-pro";

const NEWAPI_TIMEOUT_MS = 8_000;
const NEWAPI_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const AUTH_VERIFY_INTERVAL_MS = 3 * 60_000;
const AUTH_VERIFY_FAILURE_LIMIT = 3;
const DSH_TIMEOUT_MS = 10_000;
const DSH_SETTINGS_NAMESPACE = "llm-pi-ai";
export const BOTCF_STANDARD_CONTEXT_WINDOW = 200_000;

export class NewApiError extends Error {
  constructor(message, reason = "unknown", retryable = false) {
    super(message);
    this.name = "NewApiError";
    this.reason = reason;
    this.retryable = retryable;
  }
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value
    : null;
}

function text(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function integer(value, fallback = 0) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

function boolean(value) {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function normalizeNewApiUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const normalized = value.trim().replace(/\/+$/u, "");
    const parsed = new URL(normalized);
    if (!["http:", "https:"].includes(parsed.protocol)) return "";
    if (parsed.username || parsed.password || parsed.search || parsed.hash) return "";
    return normalized;
  } catch {
    return "";
  }
}

function responseMessage(body, fallback) {
  const source = record(body);
  const data = record(source?.data);
  const message = text(
    source?.message,
    source?.msg,
    source?.error,
    data?.message,
    data?.msg,
    data?.error,
  );
  return message && message.length <= 160 && !message.includes("\n")
    ? message
    : fallback;
}

function responseError(response, fallback) {
  const credentials = response.status === 401 || response.status === 403;
  const retryable =
    response.status === 408 || response.status === 429 || response.status >= 500;
  return new NewApiError(
    responseMessage(
      response.body,
      retryable ? "BOTCF 暂时不可用，请稍后重试" : fallback,
    ),
    credentials ? "credentials" : retryable ? "network" : "unknown",
    retryable,
  );
}

async function jsonRequest(
  url,
  init,
  {
    fetchImpl = fetch,
    timeoutMs = NEWAPI_TIMEOUT_MS,
    maxResponseBytes = NEWAPI_MAX_RESPONSE_BYTES,
  } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      ...init,
      redirect: "error",
      signal: controller.signal,
    });
    const declaredLength = Number(response.headers?.get?.("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
      throw new NewApiError("BOTCF 响应数据过大，请稍后重试", "network", true);
    }
    const responseBuffer = Buffer.from(await response.arrayBuffer());
    if (responseBuffer.byteLength > maxResponseBytes) {
      throw new NewApiError("BOTCF 响应数据过大，请稍后重试", "network", true);
    }
    const responseText = responseBuffer.toString("utf8");
    let body = null;
    if (responseText) {
      try {
        body = JSON.parse(responseText);
      } catch {
        body = responseText;
      }
    }
    return {
      ok: response.ok,
      status: response.status,
      body,
      headers: response.headers,
    };
  } catch (error) {
    if (error instanceof NewApiError) throw error;
    throw new NewApiError("网络未连接，请检查网络后重试", "network", true);
  } finally {
    clearTimeout(timer);
  }
}

function successData(response, fallback) {
  if (!response.ok) throw responseError(response, fallback);
  const source = record(response.body);
  if (!source) throw new NewApiError("BOTCF 响应无效");
  if (source.success !== true) {
    throw new NewApiError(
      responseMessage(source, fallback),
      "credentials",
      false,
    );
  }
  return source.data;
}

function sessionCookie(headers) {
  const getSetCookie = headers?.getSetCookie;
  const values =
    typeof getSetCookie === "function"
      ? getSetCookie.call(headers)
      : [headers?.get?.("set-cookie") || ""];
  for (const value of values) {
    const match = /(?:^|,\s*)(session=[^;,\r\n]+)/iu.exec(value);
    if (match?.[1]) return match[1];
  }
  return "";
}

function sessionHeaders(session, json = false) {
  return {
    Accept: "application/json",
    Cookie: session.cookie,
    "New-Api-User": session.userId,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

async function sessionRequest(
  baseUrl,
  session,
  pathname,
  init = {},
  options = {},
) {
  const response = await jsonRequest(
    `${baseUrl}${pathname}`,
    {
      ...init,
      headers: {
        ...sessionHeaders(session, typeof init.body === "string"),
        ...(init.headers || {}),
      },
    },
    options,
  );
  return successData(response, "BOTCF 请求失败");
}

export async function loginToNewApi(
  baseUrl,
  username,
  password,
  options = {},
) {
  const normalized = normalizeNewApiUrl(baseUrl);
  if (!normalized) throw new NewApiError("BOTCF 地址无效");
  const normalizedUsername = typeof username === "string" ? username.trim() : "";
  if (!normalizedUsername || !password) {
    throw new NewApiError("请填写用户名和密码", "credentials", false);
  }
  const response = await jsonRequest(
    `${normalized}/api/user/login`,
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ username: normalizedUsername, password }),
    },
    options,
  );
  const data = record(successData(response, "账号或密码错误"));
  if (!data) throw new NewApiError("登录响应无效");
  if (data.require_2fa === true) {
    throw new NewApiError(
      "该账号已启用两步验证，当前客户端暂不支持",
      "credentials",
      false,
    );
  }
  const cookie = sessionCookie(response.headers);
  const userId = text(data.id, data.user_id);
  if (!cookie || !userId) {
    throw new NewApiError("登录响应缺少会话凭据", "credentials", false);
  }
  return {
    platformUrl: normalized,
    session: Object.freeze({ cookie, userId }),
    user: Object.freeze({
      userId,
      username: text(data.username, normalizedUsername),
      displayName: text(
        data.display_name,
        data.displayName,
        data.nickname,
        data.name,
        data.username,
        normalizedUsername,
      ),
      role: text(data.role),
      group: text(data.group),
    }),
  };
}

function publicToken(value) {
  const source = record(value);
  const id = integer(source?.id);
  if (id <= 0) return null;
  return Object.freeze({
    id,
    name: text(source?.name) || `令牌 ${id}`,
    status: integer(source?.status),
    usedQuota: integer(source?.used_quota),
    remainQuota: integer(source?.remain_quota),
    unlimitedQuota: boolean(source?.unlimited_quota),
    expiredTime: integer(source?.expired_time, -1),
    modelLimitsEnabled: boolean(source?.model_limits_enabled),
    modelLimits: text(source?.model_limits),
    allowIps: text(source?.allow_ips),
    group: text(source?.group),
    crossGroupRetry: boolean(source?.cross_group_retry),
  });
}

export function isManagedNewApiToken(value) {
  return text(record(value)?.name, value) === DEFAULT_MANAGED_NEWAPI_TOKEN_NAME;
}

function managedGroupAnchor(value) {
  return text(value)
    .replace(/^🚀/u, "")
    .trim()
    .toLocaleLowerCase("en-US");
}

export function managedNewApiTokenSpecs(groups) {
  const source = record(groups) || {};
  const defaultAnchor = managedGroupAnchor(DEFAULT_MANAGED_NEWAPI_GROUP_LABEL);
  const defaultGroup = Object.entries(source).find(([group, metadata]) =>
    [group, text(record(metadata)?.desc, metadata)]
      .some((value) => managedGroupAnchor(value) === defaultAnchor),
  )?.[0] || DEFAULT_MANAGED_NEWAPI_GROUP;
  return Object.freeze([Object.freeze({
    name: DEFAULT_MANAGED_NEWAPI_TOKEN_NAME,
    group: defaultGroup,
  })]);
}

function legacyManagedNewApiTokens(tokens, groups) {
  const source = record(groups) || {};
  const legacySpecs = Object.entries(source).flatMap(([group, metadata]) => {
    const values = [group, text(record(metadata)?.desc, metadata)];
    const name = values.find((value) => text(value).startsWith("🚀"));
    return name ? [{ name, group }] : [];
  });
  return Object.freeze(tokens.filter((token) =>
    !isManagedNewApiToken(token) && legacySpecs.some(
      (spec) => token.name === spec.name && token.group === spec.group,
    ),
  ));
}

function tokenInput(value) {
  const source = record(value);
  const name = text(source?.name);
  const remainQuota = integer(source?.remainQuota, -1);
  const expiredTime = integer(source?.expiredTime, Number.NaN);
  const modelLimits = text(source?.modelLimits);
  const allowIps = text(source?.allowIps);
  if (!name || name.length > 50 || /[\r\n\0]/u.test(name)) {
    throw new NewApiError("令牌名称必须为 1–50 个字符");
  }
  if (!Number.isSafeInteger(remainQuota) || remainQuota < 0) {
    throw new NewApiError("令牌额度必须为非负整数");
  }
  if (!Number.isSafeInteger(expiredTime) || (expiredTime !== -1 && expiredTime <= 0)) {
    throw new NewApiError("令牌有效期无效");
  }
  if (modelLimits.length > 10_000 || /[\r\n\0]/u.test(modelLimits)) {
    throw new NewApiError("模型限制无效");
  }
  if (allowIps.length > 4_000 || /[\r\n\0]/u.test(allowIps)) {
    throw new NewApiError("IP 白名单无效");
  }
  return {
    name,
    remain_quota: remainQuota,
    expired_time: expiredTime,
    unlimited_quota: source?.unlimitedQuota === true,
    model_limits_enabled: source?.modelLimitsEnabled === true,
    model_limits: modelLimits,
    allow_ips: allowIps,
  };
}

async function listNewApiTokenItems(baseUrl, session, options = {}) {
  const output = new Map();
  const pageSize = 100;
  for (let page = 1; page <= 20; page += 1) {
    const data = await sessionRequest(
      baseUrl,
      session,
      `/api/token/?p=${page}&size=${pageSize}`,
      {},
      options,
    );
    const source = record(data);
    const items = Array.isArray(data)
      ? data
      : Array.isArray(source?.items)
        ? source.items
        : [];
    for (const item of items) {
      const raw = record(item);
      const id = integer(raw?.id);
      if (id > 0) output.set(id, raw);
    }
    const total = integer(source?.total, output.size);
    if (items.length < pageSize || output.size >= total) break;
  }
  return [...output.values()];
}

export async function listNewApiTokens(baseUrl, session, options = {}) {
  return Object.freeze(
    (await listNewApiTokenItems(baseUrl, session, options))
      .map(publicToken)
      .filter(Boolean),
  );
}

export function selectNewApiToken(
  tokens,
  selectedTokenId = 0,
  { fallbackName = "" } = {},
) {
  const enabled = tokens.filter((token) => token.status === 1);
  const saved = enabled.find((token) => token.id === selectedTokenId);
  if (saved) return saved;
  const fallback = enabled.find((token) => token.name === fallbackName);
  if (fallback) return fallback;
  return enabled.reduce(
    (latest, token) => (!latest || token.id > latest.id ? token : latest),
    null,
  );
}

function usableTokenKey(value) {
  const key = text(value);
  if (!key || key.includes("*") || /\s/u.test(key)) return "";
  return key.startsWith("sk-") ? key : `sk-${key}`;
}

async function listedNewApiTokenKey(
  baseUrl,
  session,
  tokenId,
  options = {},
) {
  const items = await listNewApiTokenItems(baseUrl, session, options);
  const token = items.find((item) => integer(item?.id) === tokenId);
  return usableTokenKey(token?.key);
}

export async function getNewApiTokenServiceInfo(baseUrl, options = {}) {
  const response = await jsonRequest(
    `${normalizeNewApiUrl(baseUrl)}/api/status`,
    { method: "GET", headers: { Accept: "application/json" } },
    options,
  );
  const data = record(successData(response, "无法读取 BOTCF 额度配置"));
  const quotaPerUnit = integer(data?.quota_per_unit, 500_000);
  return Object.freeze({
    quotaPerUnit: quotaPerUnit > 0 ? quotaPerUnit : 500_000,
    displayInCurrency: boolean(data?.display_in_currency),
  });
}

export async function getNewApiAccountUsage(baseUrl, session, options = {}) {
  const data = record(
    await sessionRequest(baseUrl, session, "/api/user/self", {}, options),
  );
  if (!data) throw new NewApiError("BOTCF 没有返回账户额度信息");
  const usedQuota = Math.max(0, integer(data.used_quota));
  const remainingQuota = Math.max(0, integer(data.quota, integer(data.remain_quota)));
  return Object.freeze({
    usedQuota,
    remainingQuota,
    totalQuota: usedQuota + remainingQuota,
    requestCount: Math.max(0, integer(data.request_count)),
    updatedAt: Date.now(),
  });
}

export async function createNewApiToken(baseUrl, session, input, options = {}) {
  const body = tokenInput(input);
  const group = text(record(input)?.group);
  await sessionRequest(baseUrl, session, "/api/token/", {
    method: "POST",
    body: JSON.stringify({ ...body, group, cross_group_retry: false }),
  }, options);
}

async function repairManagedNewApiToken(baseUrl, session, token, spec, options = {}) {
  const body = tokenInput({
    name: spec.name,
    remainQuota: 0,
    unlimitedQuota: true,
    expiredTime: -1,
    modelLimitsEnabled: false,
    modelLimits: "",
    allowIps: "",
  });
  await sessionRequest(baseUrl, session, "/api/token/", {
    method: "PUT",
    body: JSON.stringify({
      id: integer(token?.id),
      status: 1,
      ...body,
      group: spec.group,
      cross_group_retry: false,
    }),
  }, options);
}

export async function ensureManagedNewApiTokens(
  baseUrl,
  session,
  options = {},
) {
  let items = await listNewApiTokenItems(baseUrl, session, options);
  const groups = await sessionRequest(
    baseUrl,
    session,
    "/api/user/self/groups",
    {},
    options,
  ).then((value) => record(value) || {}).catch(() => ({}));
  const specs = managedNewApiTokenSpecs(groups);
  let changed = false;
  for (const spec of specs) {
    const existing = items.find((item) => text(item?.name) === spec.name);
    if (!existing) {
      const input = {
        name: spec.name,
        group: spec.group,
        remainQuota: 0,
        unlimitedQuota: true,
        expiredTime: -1,
        modelLimitsEnabled: false,
        modelLimits: "",
        allowIps: "",
      };
      try {
        await createNewApiToken(baseUrl, session, input, options);
      } catch (error) {
        const refreshed = await listNewApiTokenItems(baseUrl, session, options)
          .catch(() => []);
        if (refreshed.some((item) => text(item?.name) === spec.name)) {
          items = refreshed;
        } else {
          throw error;
        }
      }
      changed = true;
    } else if (
      integer(existing.status) !== 1 ||
      text(existing.group) !== spec.group ||
      !boolean(existing.unlimited_quota)
    ) {
      await repairManagedNewApiToken(baseUrl, session, existing, spec, options);
      changed = true;
    }
  }
  if (changed) items = await listNewApiTokenItems(baseUrl, session, options);
  const tokens = Object.freeze(items.map(publicToken).filter(Boolean));
  const managedTokens = Object.freeze(
    tokens.filter((token) => isManagedNewApiToken(token)),
  );
  const legacyTokens = legacyManagedNewApiTokens(tokens, groups);
  const defaultToken = managedTokens.find(
    (token) => token.name === DEFAULT_MANAGED_NEWAPI_TOKEN_NAME,
  );
  if (!defaultToken) {
    throw new NewApiError(
      `无法创建 BOTCF 专属令牌“${DEFAULT_MANAGED_NEWAPI_TOKEN_NAME}”`,
      "credentials",
      false,
    );
  }
  return Object.freeze({ tokens, managedTokens, legacyTokens, defaultToken, specs });
}

export async function updateNewApiToken(baseUrl, session, token, input, options = {}) {
  const body = tokenInput(input);
  await sessionRequest(baseUrl, session, "/api/token/", {
    method: "PUT",
    body: JSON.stringify({
      id: token.id,
      status: token.status,
      ...body,
      group: token.group,
      cross_group_retry: token.crossGroupRetry,
    }),
  }, options);
}

export async function setNewApiTokenEnabled(baseUrl, session, tokenId, enabled, options = {}) {
  if (!Number.isInteger(tokenId) || tokenId <= 0) throw new NewApiError("令牌 ID 无效");
  await sessionRequest(baseUrl, session, "/api/token/?status_only=true", {
    method: "PUT",
    body: JSON.stringify({ id: tokenId, status: enabled ? 1 : 2 }),
  }, options);
}

export async function deleteNewApiToken(baseUrl, session, tokenId, options = {}) {
  if (!Number.isInteger(tokenId) || tokenId <= 0) throw new NewApiError("令牌 ID 无效");
  await sessionRequest(
    baseUrl,
    session,
    `/api/token/${tokenId}`,
    { method: "DELETE" },
    options,
  );
}

export async function getNewApiTokenKey(
  baseUrl,
  session,
  tokenId,
  options = {},
) {
  if (!Number.isInteger(tokenId) || tokenId <= 0) {
    throw new NewApiError("令牌 ID 无效");
  }
  const listedKey = await listedNewApiTokenKey(
    baseUrl,
    session,
    tokenId,
    options,
  );
  if (listedKey) return listedKey;
  return requestNewApiTokenKey(baseUrl, session, tokenId, options);
}

async function requestNewApiTokenKey(baseUrl, session, tokenId, options = {}) {
  const response = await sessionRequest(
    baseUrl,
    session,
    `/api/token/${tokenId}/key`,
    { method: "POST" },
    options,
  );
  const data = record(response);
  const key = usableTokenKey(data?.key || response);
  if (!key) {
    throw new NewApiError(
      "BOTCF 没有返回完整令牌",
      "credentials",
      false,
    );
  }
  return key;
}

function modelId(value) {
  const source = record(value);
  const id = text(value, source?.id, source?.model, source?.name);
  return id.length <= 256 && !/[\r\n\0]/u.test(id) ? id : "";
}

function normalizedModelIds(values) {
  const output = new Set();
  for (const value of values) {
    const id = modelId(value);
    if (id && !id.includes("/")) output.add(id);
  }
  return Object.freeze([...output].slice(0, 200));
}

export const NEWAPI_REASONING_LEVELS = Object.freeze([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

const NEWAPI_REASONING_LEVEL_SET = new Set(NEWAPI_REASONING_LEVELS);

function normalizedReasoningLevel(value) {
  const normalized = text(value).toLowerCase().replace(/[\s_-]+/gu, "");
  if (["off", "none", "disabled", "disable", "false"].includes(normalized)) {
    return "off";
  }
  if (["minimal", "min"].includes(normalized)) return "minimal";
  if (normalized === "low") return "low";
  if (["medium", "med"].includes(normalized)) return "medium";
  if (normalized === "high") return "high";
  if (["xhigh", "extrahigh"].includes(normalized)) return "xhigh";
  if (["max", "maximum", "ultra"].includes(normalized)) return "max";
  return "";
}

function normalizedReasoningLevels(value) {
  const values = Array.isArray(value)
    ? value
    : record(value)
      ? Object.keys(value)
      : [];
  const levels = new Set();
  for (const item of values) {
    const level = normalizedReasoningLevel(item);
    if (level) levels.add(level);
  }
  return Object.freeze(
    NEWAPI_REASONING_LEVELS.filter((level) => levels.has(level)),
  );
}

function explicitReasoningMetadata(value) {
  const source = record(value);
  const reasoning = record(source?.reasoning);
  const capabilities = record(source?.capabilities);
  const capabilityReasoning = record(capabilities?.reasoning);
  const metadata = record(source?.metadata);
  const metadataReasoning = record(metadata?.reasoning);
  const candidates = [
    reasoning?.supported_efforts,
    reasoning?.supportedEfforts,
    reasoning?.efforts,
    source?.reasoning_efforts,
    source?.reasoningEfforts,
    source?.supported_reasoning_efforts,
    source?.supportedReasoningEfforts,
    source?.supported_efforts,
    capabilityReasoning?.supported_efforts,
    capabilityReasoning?.supportedEfforts,
    capabilityReasoning?.efforts,
    capabilities?.reasoning_effort,
    metadataReasoning?.supported_efforts,
    metadataReasoning?.supportedEfforts,
    metadataReasoning?.efforts,
    metadata?.supported_reasoning_efforts,
    metadata?.supportedReasoningEfforts,
  ];
  for (const candidate of candidates) {
    if (!Array.isArray(candidate) && !record(candidate)) continue;
    const candidateSize = Array.isArray(candidate)
      ? candidate.length
      : Object.keys(candidate).length;
    const efforts = normalizedReasoningLevels(candidate);
    if (candidateSize > 0 && efforts.length === 0) continue;
    return Object.freeze({
      declared: true,
      efforts,
      defaultEffort: normalizedReasoningLevel(
        reasoning?.default_effort ??
          reasoning?.defaultEffort ??
          source?.default_reasoning_effort ??
          source?.defaultReasoningEffort ??
          capabilityReasoning?.default_effort ??
          capabilityReasoning?.defaultEffort ??
          metadataReasoning?.default_effort ??
          metadataReasoning?.defaultEffort,
      ),
    });
  }
  if (
    source?.reasoning === false ||
    source?.supports_reasoning === false ||
    source?.supportsReasoning === false ||
    capabilities?.reasoning === false ||
    metadata?.reasoning === false
  ) {
    return Object.freeze({ declared: true, efforts: Object.freeze([]), defaultEffort: "" });
  }
  return Object.freeze({ declared: false, efforts: Object.freeze([]), defaultEffort: "" });
}

export function newApiModelCatalog(values) {
  const models = [];
  const metadata = [];
  const seen = new Set();
  for (const value of Array.isArray(values) ? values : []) {
    const id = modelId(value);
    if (!id || id.includes("/") || seen.has(id) || models.length >= 200) continue;
    seen.add(id);
    models.push(id);
    const reasoning = explicitReasoningMetadata(value);
    if (reasoning.declared) {
      metadata.push(Object.freeze({
        id,
        reasoningDeclared: true,
        reasoningEfforts: reasoning.efforts,
        ...(reasoning.defaultEffort ? { defaultEffort: reasoning.defaultEffort } : {}),
      }));
    }
  }
  return Object.freeze({
    models: Object.freeze(models),
    metadata: Object.freeze(metadata),
  });
}

export async function listNewApiUserModels(baseUrl, session, options = {}) {
  return (await listNewApiUserModelCatalog(baseUrl, session, options)).models;
}

export async function listNewApiUserModelCatalog(baseUrl, session, options = {}) {
  const data = await sessionRequest(
    baseUrl,
    session,
    "/api/user/models",
    {},
    options,
  );
  const source = record(data);
  const models = Array.isArray(data)
    ? data
    : Array.isArray(source?.models)
      ? source.models
      : Array.isArray(source?.data)
        ? source.data
        : [];
  return newApiModelCatalog(models);
}

export async function discoverNewApiModels(baseUrl, apiKey, options = {}) {
  return (await discoverNewApiModelCatalog(baseUrl, apiKey, options)).models;
}

export async function discoverNewApiModelCatalog(baseUrl, apiKey, options = {}) {
  const normalized = normalizeNewApiUrl(baseUrl);
  const endpoint = `${normalized}${/\/v1$/iu.test(normalized) ? "" : "/v1"}/models`;
  const response = await jsonRequest(
    endpoint,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
    },
    options,
  );
  if (!response.ok) throw responseError(response, "无法读取 BOTCF 模型列表");
  const source = record(response.body);
  const models = Array.isArray(source?.data)
    ? source.data
    : Array.isArray(source?.models)
      ? source.models
      : [];
  return newApiModelCatalog(models);
}

export async function loadNewApiAccountAuthorization({
  platformUrl,
  session,
  selectedTokenId = 0,
  fetchImpl = fetch,
  timeoutMs = NEWAPI_TIMEOUT_MS,
}) {
  const requestOptions = { fetchImpl, timeoutMs };
  const tokenItems = await listNewApiTokenItems(platformUrl, session, requestOptions);
  const tokens = Object.freeze(tokenItems.map(publicToken).filter(Boolean));
  const selectedToken = selectNewApiToken(tokens, selectedTokenId, {
    fallbackName: DEFAULT_MANAGED_NEWAPI_TOKEN_NAME,
  });
  if (!selectedToken) {
    throw new NewApiError(
      "账号下没有已启用的 API Token，请在 BOTCF 控制台创建或启用一个 Token",
      "credentials",
      false,
    );
  }
  const selectedItem = tokenItems.find((item) => integer(item?.id) === selectedToken.id);
  const selectedListedKey = usableTokenKey(selectedItem?.key);
  const [apiKey, accountCatalog] = await Promise.all([
    selectedListedKey
      ? Promise.resolve(selectedListedKey)
      : requestNewApiTokenKey(platformUrl, session, selectedToken.id, requestOptions),
    listNewApiUserModelCatalog(platformUrl, session, requestOptions).catch(
      () => Object.freeze({ models: Object.freeze([]), metadata: Object.freeze([]) }),
    ),
  ]);
  const tokenAuthorizations = Object.freeze([
    Object.freeze({ token: selectedToken, apiKey }),
  ]);
  const discoveryAuthorization = tokenAuthorizations[0];
  const discovered = discoveryAuthorization
    ? await discoverNewApiModelCatalog(
        platformUrl,
        discoveryAuthorization.apiKey,
        requestOptions,
      ).then((catalog) => Object.freeze({ ...catalog, available: true }))
        .catch(() => Object.freeze({
          models: Object.freeze([]),
          metadata: Object.freeze([]),
          available: false,
        }))
    : Object.freeze({
        models: Object.freeze([]),
        metadata: Object.freeze([]),
        available: false,
      });
  const models = discovered.models.length ? discovered.models : accountCatalog.models;
  if (!models.length) {
    throw new NewApiError(
      "当前账号没有可加载的模型，请联系 BOTCF 管理员检查模型权限",
      "credentials",
      false,
    );
  }
  const allowedModels = new Set(models);
  const metadataById = new Map(
    [...accountCatalog.metadata, ...discovered.metadata].map((item) => [item.id, item]),
  );
  const modelMetadata = Object.freeze(
    [...metadataById.values()].filter((item) => allowedModels.has(item.id)),
  );
  return Object.freeze({
    apiKey,
    models,
    modelMetadata,
    modelDiscovery: Object.freeze({
      available: discovered.available,
      catalogModelCount: discovered.models.length,
      declaredModelCount: discovered.metadata.length,
    }),
    tokens,
    tokenAuthorizations,
    selectedToken,
  });
}

export async function authorizeNewApiAccount({
  routes = DEFAULT_NEWAPI_ROUTES,
  username,
  password,
  selectedTokenId = 0,
  fetchImpl = fetch,
  timeoutMs = NEWAPI_TIMEOUT_MS,
}) {
  const normalizedRoutes = [
    ...new Set(routes.map(normalizeNewApiUrl).filter(Boolean)),
  ];
  if (!normalizedRoutes.length) {
    throw new NewApiError("没有可用的 BOTCF 服务地址");
  }

  let lastError = new NewApiError("BOTCF 服务不可用", "network", true);
  for (let index = 0; index < normalizedRoutes.length; index += 1) {
    const route = normalizedRoutes[index];
    try {
      const login = await loginToNewApi(route, username, password, {
        fetchImpl,
        timeoutMs,
      });
      const managed = await ensureManagedNewApiTokens(route, login.session, {
        fetchImpl,
        timeoutMs,
      });
      const effectiveSelectedTokenId = managed.legacyTokens.some(
        (token) => token.id === selectedTokenId,
      )
        ? managed.defaultToken.id
        : selectedTokenId;
      const authorization = await loadNewApiAccountAuthorization({
        platformUrl: route,
        session: login.session,
        selectedTokenId: effectiveSelectedTokenId,
        fetchImpl,
        timeoutMs,
      });
      return Object.freeze({
        ...login,
        ...authorization,
      });
    } catch (error) {
      lastError = error;
      const retryable = error instanceof NewApiError && error.retryable;
      if (!retryable || error.reason === "credentials" || index === normalizedRoutes.length - 1) {
        throw error;
      }
    }
  }
  throw lastError;
}

function checkedDshBaseUrl(value) {
  const url = new URL(value);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "::1", "localhost"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname && url.pathname !== "/")
  ) {
    throw new Error("DSH Host 地址无效");
  }
  return url.origin;
}

async function dshCall(
  baseUrl,
  method,
  payload,
  { fetchImpl = fetch, timeoutMs = DSH_TIMEOUT_MS } = {},
) {
  const rpcId = randomUUID();
  const response = await fetchImpl(
    `${checkedDshBaseUrl(baseUrl)}/api/${encodeURIComponent(method)}`,
    {
      method: "POST",
      redirect: "error",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "client-request",
        rpcId,
        method,
        payload,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  if (!response.ok) throw new Error(`DSH Host 请求失败（HTTP ${response.status}）`);
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error("DSH Host 返回了无效响应");
  }
  const envelope = record(body);
  const result = record(envelope?.result);
  if (
    envelope?.type !== "server-response" ||
    envelope.rpcId !== rpcId ||
    typeof result?.ok !== "boolean"
  ) {
    throw new Error("DSH Host 返回了无效 RPC 响应");
  }
  if (result.ok) return result.value;
  const failure = record(result.error);
  throw new Error(text(failure?.message) || "DSH Host 拒绝了模型配置");
}

export function dshTokenRouteId(tokenId) {
  if (!Number.isInteger(tokenId) || tokenId <= 0) throw new Error("令牌 ID 无效");
  return `${DSH_TOKEN_ROUTE_PREFIX}${tokenId}`;
}

export function dshTokenOpenAiRouteId(tokenId) {
  return `${dshTokenRouteId(tokenId)}${DSH_OPENAI_ROUTE_SUFFIX}`;
}

export function dshTokenCredentialRef(tokenId) {
  if (!Number.isInteger(tokenId) || tokenId <= 0) throw new Error("令牌 ID 无效");
  return `${DSH_TOKEN_CREDENTIAL_PREFIX}${tokenId}`;
}

function managedTokenRouteId(value) {
  return new RegExp(
    `^${DSH_TOKEN_ROUTE_PREFIX.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\d+(?:${DSH_OPENAI_ROUTE_SUFFIX})?$`,
    "u",
  ).test(value);
}

function tokenIdFromRouteId(value) {
  const match = new RegExp(
    `^${DSH_TOKEN_ROUTE_PREFIX.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(\\d+)(?:${DSH_OPENAI_ROUTE_SUFFIX})?$`,
    "u",
  ).exec(value);
  return integer(match?.[1]);
}

const OPENAI_NATIVE_MODEL = /^(?:gpt(?:-|$)|o\d+(?:-|$)|chatgpt(?:-|$)|codex(?:-|$))/iu;

export function isOpenAiNativeModel(modelIdValue) {
  const id = modelId(modelIdValue);
  return Boolean(id) && OPENAI_NATIVE_MODEL.test(id);
}

const OPENAI_GPT_56_REASONING_MODEL = /(?:^|[._-])gpt[._-]?5[._-]?6(?:[._-]|$)/iu;
const OPENAI_REASONING_MODEL = /(?:^|[._-])(?:gpt-5(?:[._-]|$)|o[134](?:[._-]|$))/iu;
const DEEPSEEK_REASONING_MODEL = /(?:deepseek[-_.]?(?:r1|reasoner)|(?:^|[._-])r1(?:[._-]|$))/iu;
const QWEN_REASONING_MODEL = /(?:qwq|qwen3|qwen[-_.].*(?:thinking|reasoning))/iu;
const CLAUDE_REASONING_MODEL = /claude[-_.].*(?:thinking|opus[-_.]4[-_.][678])/iu;
const GEMINI_REASONING_MODEL = /gemini[-_.].*(?:thinking|reasoning)/iu;
const NEWAPI_REASONING_SUFFIX = /-(none|minimal|low|medium|high|xhigh|max)$/iu;

function ruleReasoningCapability(id) {
  if (OPENAI_GPT_56_REASONING_MODEL.test(id)) {
    return Object.freeze({
      efforts: Object.freeze(["off", "low", "medium", "high", "xhigh", "max"]),
      rule: "openai-gpt-5.6-family",
      compat: Object.freeze({ thinkingFormat: "openai", supportsReasoningEffort: true }),
    });
  }
  if (OPENAI_REASONING_MODEL.test(id)) {
    return Object.freeze({
      efforts: Object.freeze(["off", "minimal", "low", "medium", "high", "xhigh"]),
      rule: "openai-family",
      compat: Object.freeze({ thinkingFormat: "openai", supportsReasoningEffort: true }),
    });
  }
  if (DEEPSEEK_REASONING_MODEL.test(id)) {
    return Object.freeze({
      efforts: Object.freeze(["off", "high"]),
      rule: "deepseek-family",
      compat: Object.freeze({ thinkingFormat: "deepseek", supportsReasoningEffort: false }),
    });
  }
  if (QWEN_REASONING_MODEL.test(id)) {
    return Object.freeze({
      efforts: Object.freeze(["off", "high"]),
      rule: "qwen-family",
      compat: Object.freeze({ thinkingFormat: "qwen", supportsReasoningEffort: false }),
    });
  }
  if (CLAUDE_REASONING_MODEL.test(id)) {
    return Object.freeze({
      efforts: Object.freeze(["off", "low", "medium", "high", "xhigh", "max"]),
      rule: "newapi-claude-thinking",
      compat: Object.freeze({ thinkingFormat: "openai", supportsReasoningEffort: true }),
    });
  }
  if (GEMINI_REASONING_MODEL.test(id)) {
    return Object.freeze({
      efforts: Object.freeze(["off", "low", "medium", "high"]),
      rule: "newapi-gemini-thinking",
      compat: Object.freeze({ thinkingFormat: "openai", supportsReasoningEffort: true }),
    });
  }
  const suffix = NEWAPI_REASONING_SUFFIX.exec(id)?.[1];
  const level = normalizedReasoningLevel(suffix);
  if (level && level !== "off") {
    return Object.freeze({
      efforts: Object.freeze([level]),
      rule: "newapi-effort-suffix",
      compat: Object.freeze({ thinkingFormat: "openai", supportsReasoningEffort: true }),
    });
  }
  if (/(?:^|[-_.])thinking(?:$|[-_.])/iu.test(id)) {
    return Object.freeze({
      efforts: Object.freeze(["high"]),
      rule: "newapi-thinking-suffix",
      compat: Object.freeze({ thinkingFormat: "openai", supportsReasoningEffort: true }),
    });
  }
  return null;
}

function metadataReasoningCapability(value) {
  const source = record(value);
  if (source?.reasoningDeclared !== true) return null;
  return Object.freeze({
    efforts: normalizedReasoningLevels(source.reasoningEfforts),
    defaultEffort: normalizedReasoningLevel(source.defaultEffort),
  });
}

function capabilityProfile(id, source, efforts, compat, extras = {}) {
  const normalized = normalizedReasoningLevels(efforts);
  return Object.freeze({
    id,
    source,
    reasoning: normalized.some((level) => level !== "off"),
    efforts: normalized,
    ...(extras.defaultEffort && normalized.includes(extras.defaultEffort)
      ? { defaultEffort: extras.defaultEffort }
      : {}),
    ...(extras.rule ? { rule: extras.rule } : {}),
    ...(compat ? { compat } : {}),
  });
}

export function newApiModelCapability(modelIdValue, options = {}) {
  const id = modelId(modelIdValue);
  if (!id) throw new Error("模型 ID 无效");
  const rule = ruleReasoningCapability(id);
  if (Object.prototype.hasOwnProperty.call(options, "override")) {
    return capabilityProfile(
      id,
      "manual",
      options.override,
      rule?.compat || Object.freeze({ thinkingFormat: "openai", supportsReasoningEffort: true }),
    );
  }
  const upstream = metadataReasoningCapability(options.metadata);
  if (upstream) {
    return capabilityProfile(
      id,
      "upstream",
      upstream.efforts,
      rule?.compat || Object.freeze({ thinkingFormat: "openai", supportsReasoningEffort: true }),
      { defaultEffort: upstream.defaultEffort },
    );
  }
  if (rule) {
    return capabilityProfile(id, "rule", rule.efforts, rule.compat, { rule: rule.rule });
  }
  return capabilityProfile(id, "unknown", [], null);
}

function reasoningEffortMap(efforts) {
  return Object.fromEntries(
    efforts.map((level) => [level, level === "off" ? null : level]),
  );
}

export function newApiModelProfile(modelIdValue, options = {}) {
  const capability = newApiModelCapability(modelIdValue, options);
  const contextWindow = Number.isSafeInteger(options.contextWindow) && options.contextWindow > 0
    ? options.contextWindow
    : undefined;
  const base = {
    id: capability.id,
    ...(contextWindow ? { contextWindow } : {}),
  };
  if (capability.source === "unknown") return base;
  if (!capability.reasoning) {
    return { ...base, reasoningEfforts: false };
  }
  return {
    ...base,
    reasoningEfforts: reasoningEffortMap(capability.efforts),
    ...(capability.compat ? { compat: capability.compat } : {}),
  };
}

async function loadDshContextWindow(
  dshUrl,
  { fetchImpl = fetch, timeoutMs = DSH_TIMEOUT_MS } = {},
) {
  try {
    const response = await fetchImpl(
      `${checkedDshBaseUrl(dshUrl)}/laobos/api/context-window/state`,
      {
        redirect: "error",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!response.ok) return BOTCF_STANDARD_CONTEXT_WINDOW;
    const value = record(await response.json());
    const effective = integer(value?.effectiveContextWindow);
    return Number.isSafeInteger(effective) && effective >= 16_000 && effective <= 2_000_000
      ? effective
      : BOTCF_STANDARD_CONTEXT_WINDOW;
  } catch {
    return BOTCF_STANDARD_CONTEXT_WINDOW;
  }
}

function modelMetadataById(values) {
  return new Map(
    (Array.isArray(values) ? values : [])
      .map((value) => [modelId(value), value])
      .filter(([id]) => Boolean(id)),
  );
}

function reasoningOverridesRecord(value) {
  const source = record(value) || {};
  const output = {};
  for (const [idValue, efforts] of Object.entries(source)) {
    const id = modelId(idValue);
    if (!id || !Array.isArray(efforts) || Object.keys(output).length >= 500) continue;
    output[id] = normalizedReasoningLevels(efforts);
  }
  return Object.freeze(output);
}

export function newApiModelCapabilities(models, modelMetadata = [], reasoningOverrides = {}) {
  const metadata = modelMetadataById(modelMetadata);
  const overrides = reasoningOverridesRecord(reasoningOverrides);
  return Object.freeze(
    normalizedModelIds(models).map((id) => newApiModelCapability(id, {
      ...(metadata.has(id) ? { metadata: metadata.get(id) } : {}),
      ...(Object.prototype.hasOwnProperty.call(overrides, id)
        ? { override: overrides[id] }
        : {}),
    })),
  );
}

function tokenModelIds(token, accountModels) {
  const available = normalizedModelIds(accountModels);
  if (!token?.modelLimitsEnabled) return available;
  const allowed = new Set(
    String(token.modelLimits || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
  return Object.freeze(available.filter((id) => allowed.has(id)));
}

function dshProviderProfile(
  baseUrl,
  models,
  {
    api = "openai-completions",
    credentialRef = DSH_ACCOUNT_CREDENTIAL_REF,
    displayName = "BOTCF NewAPI",
    modelProfiles,
  } = {},
) {
  const responseProtocol = api === "openai-responses";
  return {
    apiKeyEnv: credentialRef,
    displayName,
    api,
    baseURL: `${normalizeNewApiUrl(baseUrl)}${/\/v1$/iu.test(baseUrl) ? "" : "/v1"}`,
    models: models.map((id) => {
      const profile = modelProfiles?.get(id) || newApiModelProfile(id);
      if (!responseProtocol || !profile.compat) return profile;
      const nativeProfile = { ...profile };
      delete nativeProfile.compat;
      return nativeProfile;
    }),
  };
}

function newApiProtocolRoutes(models, {
  baseRouteId,
  credentialRef,
  displayName,
  modelProfiles,
} = {}) {
  return Object.freeze([{
    routeId: baseRouteId,
    credentialRef,
    displayName,
    api: "openai-completions",
    models,
    modelProfiles,
  }]);
}

function settingsNamespace(settings, namespace) {
  return Array.isArray(settings?.namespaces)
    ? settings.namespaces.find((item) => item?.ns === namespace)
    : undefined;
}

export async function configureDshAccountRoute({
  dshUrl,
  platformUrl,
  apiKey,
  models,
  fetchImpl = fetch,
  timeoutMs = DSH_TIMEOUT_MS,
}) {
  const modelIds = normalizedModelIds(models);
  if (!apiKey || !modelIds.length) {
    throw new Error("BOTCF 模型授权缺少 Key 或模型列表");
  }
  const options = { fetchImpl, timeoutMs };
  const settings = await dshCall(dshUrl, "settings.describe", {}, options);
  if (settings?.writable !== true) throw new Error("DSH 模型设置当前为只读");
  const providerNamespace = settingsNamespace(settings, DSH_SETTINGS_NAMESPACE);
  if (!providerNamespace) {
    throw new Error("DSH 缺少模型路由设置能力");
  }
  const existingProviders = record(record(providerNamespace.value)?.providers) || {};

  const preferredModel = modelIds[0];
  const routes = newApiProtocolRoutes(modelIds, {
    baseRouteId: DSH_ACCOUNT_ROUTE_ID,
    credentialRef: DSH_ACCOUNT_CREDENTIAL_REF,
    displayName: "BOTCF NewAPI",
  });
  const preferredRoute = routes.find((route) => route.models.includes(preferredModel));
  if (!preferredRoute) throw new Error("BOTCF 未能识别默认模型协议");

  await dshCall(
    dshUrl,
    "credentials.set",
    { ref: DSH_ACCOUNT_CREDENTIAL_REF, value: apiKey },
    options,
  );
  await dshCall(
    dshUrl,
    "settings.mutate",
    {
      ns: DSH_SETTINGS_NAMESPACE,
      ops: [
        ...routes.map((route) => ({
          op: "set",
          path: ["providers", route.routeId],
          value: dshProviderProfile(
            platformUrl,
            route.models,
            route,
          ),
        })),
        ...[DSH_ACCOUNT_ROUTE_ID, DSH_ACCOUNT_OPENAI_ROUTE_ID]
          .filter(
            (routeId) =>
              Object.prototype.hasOwnProperty.call(existingProviders, routeId) &&
              !routes.some((route) => route.routeId === routeId),
          )
          .map((routeId) => ({ op: "unset", path: ["providers", routeId] })),
      ],
      expectedRevision: providerNamespace.revision,
    },
    options,
  );
  const catalog = await dshCall(dshUrl, "llm.models", {}, options);
  const groups = Array.isArray(catalog?.groups) ? catalog.groups : [];
  for (const route of routes) {
    const group = groups.find((item) => item?.id === route.routeId);
    if (!group || !Array.isArray(group.models) || !group.models.length) {
      const failure = Array.isArray(catalog?.failures)
        ? catalog.failures.find((item) => item?.id === route.routeId)
        : null;
      throw new Error(
        text(failure?.message) || "BOTCF 模型路由尚未在 DSH 中生效",
      );
    }
  }
  const sessionList = await dshCall(dshUrl, "session.list", {}, options);
  const blankSession = Array.isArray(sessionList?.items)
    ? [...sessionList.items]
        .filter((item) => item?.blank === true && typeof item.sessionId === "string")
        .sort((left, right) => integer(right.updatedAt) - integer(left.updatedAt))[0]
    : null;
  const sessionId = blankSession?.sessionId ||
    (await dshCall(dshUrl, "session.create", {}, options))?.sessionId;
  if (!sessionId) throw new Error("DSH 未能准备登录后的默认会话");
  await dshCall(
    dshUrl,
    "session.selectModel",
    {
      sessionId,
      provider: preferredRoute.routeId,
      model: preferredModel,
    },
    options,
  );
  return Object.freeze({
    provider: preferredRoute.routeId,
    model: preferredModel,
    modelCount: modelIds.length,
    sessionId,
  });
}

export async function configureDshTokenRoutes({
  dshUrl,
  platformUrl,
  tokenAuthorizations,
  models,
  modelMetadata = [],
  reasoningOverrides = {},
  selectedTokenId = 0,
  selectDefault = true,
  fetchImpl = fetch,
  timeoutMs = DSH_TIMEOUT_MS,
}) {
  const modelIds = normalizedModelIds(models);
  const authorizations = Array.isArray(tokenAuthorizations)
    ? tokenAuthorizations.filter(
        (item) => item?.token?.status === 1 && typeof item.apiKey === "string" && item.apiKey,
      )
    : [];
  if (!modelIds.length || !authorizations.length) {
    throw new Error("BOTCF 没有可同步的启用令牌或模型");
  }
  const options = { fetchImpl, timeoutMs };
  const contextWindow = await loadDshContextWindow(dshUrl, options);
  const metadata = modelMetadataById(modelMetadata);
  const overrides = reasoningOverridesRecord(reasoningOverrides);
  const modelProfiles = new Map(
    modelIds.map((id) => [id, newApiModelProfile(id, {
      ...(metadata.has(id) ? { metadata: metadata.get(id) } : {}),
      ...(Object.prototype.hasOwnProperty.call(overrides, id)
        ? { override: overrides[id] }
        : {}),
      contextWindow,
    })]),
  );
  const capabilities = newApiModelCapabilities(modelIds, modelMetadata, overrides);
  const desired = authorizations
    .map(({ token, apiKey }) => {
      const routeModels = tokenModelIds(token, modelIds);
      if (!routeModels.length) return null;
      return {
        token,
        apiKey,
        credentialRef: dshTokenCredentialRef(token.id),
        models: routeModels,
      };
    })
    .filter(Boolean);
  if (!desired.length) throw new Error("启用令牌的模型白名单与账号模型没有交集");
  const desiredRoutes = desired.flatMap((item) => newApiProtocolRoutes(item.models, {
    baseRouteId: dshTokenRouteId(item.token.id),
    credentialRef: item.credentialRef,
    displayName: isManagedNewApiToken(item.token)
      ? `BOTCF · ${DEFAULT_MANAGED_NEWAPI_GROUP_LABEL}`
      : `BOTCF · ${text(item.token.name).slice(0, 60) || `令牌 ${item.token.id}`}`,
    modelProfiles,
  }).map((route) => ({ ...route, token: item.token })));

  const settings = await dshCall(dshUrl, "settings.describe", {}, options);
  if (settings?.writable !== true) throw new Error("DSH 模型设置当前为只读");
  const namespace = settingsNamespace(settings, DSH_SETTINGS_NAMESPACE);
  if (!namespace) throw new Error("DSH 缺少模型路由设置能力");
  const existing = record(record(namespace.value)?.providers) || {};
  const desiredIds = new Set(desiredRoutes.map((item) => item.routeId));
  const staleIds = Object.keys(existing).filter(
    (id) =>
      (id === DSH_ACCOUNT_ROUTE_ID ||
        id === DSH_ACCOUNT_OPENAI_ROUTE_ID ||
        managedTokenRouteId(id)) &&
      !desiredIds.has(id),
  );

  for (const item of desired) {
    await dshCall(
      dshUrl,
      "credentials.set",
      { ref: item.credentialRef, value: item.apiKey },
      options,
    );
  }
  const ops = [
    ...desiredRoutes.map((item) => ({
      op: "set",
      path: ["providers", item.routeId],
      value: dshProviderProfile(
        platformUrl,
        item.models,
        {
          api: item.api,
          credentialRef: item.credentialRef,
          displayName: item.displayName,
          modelProfiles,
        },
      ),
    })),
    ...staleIds.map((id) => ({ op: "unset", path: ["providers", id] })),
  ];
  await dshCall(
    dshUrl,
    "settings.mutate",
    { ns: DSH_SETTINGS_NAMESPACE, ops, expectedRevision: namespace.revision },
    options,
  );
  const desiredTokenIds = new Set(desired.map((item) => item.token.id));
  const staleCredentialRefs = new Set();
  for (const id of staleIds) {
    const tokenId = tokenIdFromRouteId(id);
    const ref = id === DSH_ACCOUNT_ROUTE_ID || id === DSH_ACCOUNT_OPENAI_ROUTE_ID
      ? DSH_ACCOUNT_CREDENTIAL_REF
      : tokenId > 0 && !desiredTokenIds.has(tokenId)
        ? dshTokenCredentialRef(tokenId)
        : "";
    if (ref) staleCredentialRefs.add(ref);
  }
  for (const ref of staleCredentialRefs) {
    await dshCall(dshUrl, "credentials.unset", { ref }, options);
  }

  const catalog = await dshCall(dshUrl, "llm.models", {}, options);
  const groups = Array.isArray(catalog?.groups) ? catalog.groups : [];
  for (const item of desiredRoutes) {
    const group = groups.find((candidate) => candidate?.id === item.routeId);
    if (!group || !Array.isArray(group.models) || !group.models.length) {
      const failure = Array.isArray(catalog?.failures)
        ? catalog.failures.find((candidate) => candidate?.id === item.routeId)
        : null;
      throw new Error(text(failure?.message) || `令牌“${item.token.name}”的模型路由未生效`);
    }
  }

  const preferred = desired.find((item) => item.token.id === selectedTokenId) || desired[0];
  const preferredModel = preferred.models[0];
  const preferredRoute = desiredRoutes.find(
    (item) => item.token.id === preferred.token.id && item.models.includes(preferredModel),
  );
  if (!preferredRoute) throw new Error("BOTCF 未能识别默认模型协议");
  let sessionId = null;
  if (selectDefault) {
    const sessionList = await dshCall(dshUrl, "session.list", {}, options);
    const blankSession = Array.isArray(sessionList?.items)
      ? [...sessionList.items]
          .filter((item) => item?.blank === true && typeof item.sessionId === "string")
          .sort((left, right) => integer(right.updatedAt) - integer(left.updatedAt))[0]
      : null;
    sessionId = blankSession?.sessionId ||
      (await dshCall(dshUrl, "session.create", {}, options))?.sessionId;
    if (!sessionId) throw new Error("DSH 未能准备登录后的默认会话");
    await dshCall(
      dshUrl,
      "session.selectModel",
      { sessionId, provider: preferredRoute.routeId, model: preferredModel },
      options,
    );
  }

  const uniqueReasoningModels = new Set(
    desired.flatMap((item) => item.models.filter(
      (id) => capabilities.find((capability) => capability.id === id)?.reasoning === true,
    )),
  );
  return Object.freeze({
    provider: preferredRoute.routeId,
    model: preferredModel,
    modelCount: desiredRoutes.reduce((count, item) => count + item.models.length, 0),
    uniqueModelCount: new Set(desired.flatMap((item) => item.models)).size,
    reasoningModelCount: uniqueReasoningModels.size,
    tokenCount: desired.length,
    routeCount: desiredRoutes.length,
    tokenIds: Object.freeze(desired.map((item) => item.token.id)),
    modelCapabilities: capabilities,
    sessionId,
  });
}

export async function removeDshAccountRoute({
  dshUrl,
  fetchImpl = fetch,
  timeoutMs = DSH_TIMEOUT_MS,
}) {
  const options = { fetchImpl, timeoutMs };
  const settings = await dshCall(dshUrl, "settings.describe", {}, options);
  const namespace = settingsNamespace(settings, DSH_SETTINGS_NAMESPACE);
  const providers = record(record(namespace?.value)?.providers) || {};
  const routeIds = Object.keys(providers).filter(
    (id) =>
      id === DSH_ACCOUNT_ROUTE_ID ||
      id === DSH_ACCOUNT_OPENAI_ROUTE_ID ||
      managedTokenRouteId(id),
  );
  if (namespace && routeIds.length) {
    await dshCall(
      dshUrl,
      "settings.mutate",
      {
        ns: DSH_SETTINGS_NAMESPACE,
        ops: routeIds.map((id) => ({ op: "unset", path: ["providers", id] })),
        expectedRevision: namespace.revision,
      },
      options,
    );
  }
  const refs = new Set([DSH_ACCOUNT_CREDENTIAL_REF]);
  for (const id of routeIds) {
    const tokenId = tokenIdFromRouteId(id);
    if (tokenId > 0) refs.add(dshTokenCredentialRef(tokenId));
  }
  for (const ref of refs) {
    await dshCall(dshUrl, "credentials.unset", { ref }, options);
  }
}

async function writePrivateJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    await chmod(temporary, 0o600);
    await rename(temporary, filePath);
    await chmod(filePath, 0o600);
  } finally {
    await rm(temporary, { force: true });
  }
}

export class LoginProfileStore {
  constructor({ filePath, safeStorage }) {
    this.filePath = filePath;
    this.safeStorage = safeStorage;
    this.sessionCredential = null;
  }

  encryptionAvailable() {
    try {
      return this.safeStorage?.isEncryptionAvailable?.() === true;
    } catch {
      return false;
    }
  }

  async load() {
    let value;
    try {
      value = record(JSON.parse(await readFile(this.filePath, "utf8")));
    } catch (error) {
      if (error?.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
      value = null;
    }
    if (!value && !this.sessionCredential) return null;
    value ||= {};
    const encrypted = value.passwordEncrypted === true && text(value.password);
    let password = "";
    if (encrypted && this.encryptionAvailable()) {
      try {
        password = this.safeStorage.decryptString(Buffer.from(encrypted, "base64"));
      } catch {
        password = "";
      }
    }
    const plaintextStored = Boolean(value.password) && value.passwordEncrypted !== true;
    if (plaintextStored) {
      await this.save({
        username: text(value.username),
        displayName: text(value.displayName, value.username),
        autoLogin: false,
        password: "",
        selectedTokenId: integer(value.selectedTokenId),
      });
    }
    const sessionCredential = this.sessionCredential;
    return {
      username: text(sessionCredential?.username, value.username),
      displayName: text(value.displayName, value.username, sessionCredential?.username),
      autoLogin:
        Boolean(sessionCredential?.password) ||
        (value.autoLogin === true && Boolean(encrypted) && !plaintextStored),
      password: sessionCredential?.password || password,
      hasPassword:
        Boolean(sessionCredential?.password) ||
        (Boolean(encrypted) && !plaintextStored),
      passwordLocked: !sessionCredential && Boolean(encrypted) && !password,
      sessionOnly: Boolean(sessionCredential?.password),
      selectedTokenId: integer(value.selectedTokenId),
    };
  }

  async save({
    username,
    displayName,
    autoLogin,
    password,
    selectedTokenId = 0,
  }) {
    let encryptedPassword = "";
    let warning = "";
    if (autoLogin && password) {
      if (this.encryptionAvailable()) {
        try {
          encryptedPassword = this.safeStorage
            .encryptString(password)
            .toString("base64");
        } catch {
          warning = "系统安全存储不可用，本次运行期间将保持登录";
        }
      } else {
        warning = "系统安全存储不可用，本次运行期间将保持登录";
      }
    }
    this.sessionCredential =
      autoLogin && password && !encryptedPassword
        ? { username: text(username), password }
        : null;
    await writePrivateJson(this.filePath, {
      version: 1,
      username: text(username),
      displayName: text(displayName, username),
      autoLogin: Boolean(encryptedPassword),
      password: encryptedPassword,
      passwordEncrypted: Boolean(encryptedPassword),
      selectedTokenId:
        Number.isInteger(selectedTokenId) && selectedTokenId > 0
          ? selectedTokenId
          : 0,
      updatedAt: Date.now(),
    });
    return {
      autoLoginEnabled: Boolean(encryptedPassword || this.sessionCredential),
      sessionOnly: Boolean(this.sessionCredential),
      ...(warning ? { warning } : {}),
    };
  }

  async clearSecret() {
    this.sessionCredential = null;
    const current = await this.load();
    if (!current) return;
    await this.save({
      username: current.username,
      displayName: current.displayName,
      autoLogin: false,
      password: "",
      selectedTokenId: current.selectedTokenId,
    });
  }

  async setSelectedTokenId(selectedTokenId) {
    let value = {};
    try {
      value = record(JSON.parse(await readFile(this.filePath, "utf8"))) || {};
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    await writePrivateJson(this.filePath, {
      ...value,
      version: 1,
      selectedTokenId:
        Number.isInteger(selectedTokenId) && selectedTokenId > 0
          ? selectedTokenId
          : 0,
      updatedAt: Date.now(),
    });
  }

  publicProfile(value) {
    if (!value) return null;
    return {
      username: value.username,
      displayName: value.displayName,
      autoLogin: value.autoLogin,
      hasPassword: value.hasPassword,
      passwordLocked: value.passwordLocked,
      sessionOnly: value.sessionOnly === true,
    };
  }
}

function reasoningOverrideScope(platformUrl, userId) {
  const route = normalizeNewApiUrl(platformUrl);
  const id = text(userId);
  if (!route || !id || id.length > 128 || /[\r\n\0]/u.test(id)) {
    throw new Error("BOTCF 模型能力作用域无效");
  }
  return `${route}\n${id}`;
}

function reasoningOverrideInput(modelIdValue, efforts) {
  const id = modelId(modelIdValue);
  if (!id || id.includes("/")) throw new Error("模型 ID 无效");
  if (efforts === null) return Object.freeze({ id, efforts: null });
  if (!Array.isArray(efforts) || efforts.length > NEWAPI_REASONING_LEVELS.length) {
    throw new Error("思考等级设置无效");
  }
  const normalized = normalizedReasoningLevels(efforts);
  const invalid = efforts.some((value) => !NEWAPI_REASONING_LEVEL_SET.has(normalizedReasoningLevel(value)));
  if (invalid || new Set(efforts.map(normalizedReasoningLevel)).size !== efforts.length) {
    throw new Error("思考等级设置无效");
  }
  if (normalized.length > 0 && !normalized.some((level) => level !== "off")) {
    throw new Error("“关闭”需要与至少一个思考等级同时启用");
  }
  return Object.freeze({ id, efforts: normalized });
}

export class NewApiReasoningOverrideStore {
  constructor({ filePath }) {
    this.filePath = filePath;
  }

  async document() {
    try {
      const value = record(JSON.parse(await readFile(this.filePath, "utf8")));
      return value || {};
    } catch (error) {
      if (error?.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
      return {};
    }
  }

  async load(scope) {
    const value = await this.document();
    const scoped = record(record(value.scopes)?.[scope]);
    return reasoningOverridesRecord(scoped?.models);
  }

  async set(scope, modelIdValue, efforts) {
    const input = reasoningOverrideInput(modelIdValue, efforts);
    const value = await this.document();
    const scopes = record(value.scopes) || {};
    const current = record(scopes[scope]) || {};
    const models = { ...reasoningOverridesRecord(current.models) };
    if (input.efforts === null) delete models[input.id];
    else models[input.id] = input.efforts;
    const updatedScopes = {
      ...scopes,
      [scope]: { models, updatedAt: Date.now() },
    };
    const retainedScopes = Object.fromEntries(
      Object.entries(updatedScopes)
        .sort((left, right) => integer(record(right[1])?.updatedAt) - integer(record(left[1])?.updatedAt))
        .slice(0, 20),
    );
    await writePrivateJson(this.filePath, {
      version: 1,
      scopes: retainedScopes,
      updatedAt: Date.now(),
    });
    return reasoningOverridesRecord(models);
  }
}

function publicFailure(error, fallback) {
  const message = error instanceof Error && error.message ? error.message : fallback;
  return {
    ok: false,
    error: message,
    reason: error instanceof NewApiError ? error.reason : "unknown",
    retryable: error instanceof NewApiError ? error.retryable : false,
  };
}

export function registerAuthIpc(options) {
  const profileStore = new LoginProfileStore({
    filePath: path.join(options.app.getPath("userData"), "login-profile.json"),
    safeStorage: options.safeStorage,
  });
  const reasoningOverrideStore = new NewApiReasoningOverrideStore({
    filePath: path.join(options.app.getPath("userData"), "newapi-model-capabilities.json"),
  });
  const routes = [
    ...new Set(
      (options.newApiRoutes?.length ? options.newApiRoutes : DEFAULT_NEWAPI_ROUTES)
        .map(normalizeNewApiUrl)
        .filter(Boolean),
    ),
  ];
  let currentUser = null;
  let currentSession = null;
  let activeRoute = "";
  let authStatus = "anonymous";
  let authGeneration = 0;
  let verifyFailureCount = 0;
  let checkInFlight = null;
  let loginTail = Promise.resolve();
  let consoleTail = Promise.resolve();

  const publicUser = () =>
    currentUser
      ? {
          userId: currentUser.userId,
          username: currentUser.username,
          displayName: currentUser.displayName,
          role: currentUser.role,
          group: currentUser.group,
          route: activeRoute,
          tokenName: currentUser.tokenName,
          modelCount: currentUser.modelCount,
          uniqueModelCount: currentUser.uniqueModelCount,
          tokenCount: currentUser.tokenCount,
          routeCount: currentUser.routeCount,
          reasoningModelCount: currentUser.reasoningModelCount,
          defaultModel: currentUser.defaultModel,
          connectionStatus: authStatus,
        }
      : null;

  function assertCurrentLogin(generation) {
    if (generation !== authGeneration) {
      throw new NewApiError("登录请求已被新的操作取代", "superseded", false);
    }
  }

  async function authenticate(input, { persist = true, generation } = {}) {
    authStatus = "authenticating";
    const saved = await profileStore.load();
    const username = typeof input?.username === "string" ? input.username.trim() : "";
    const password = typeof input?.password === "string" ? input.password : "";
    const selectedTokenId =
      saved?.username === username ? saved.selectedTokenId : 0;
    const authorized = await authorizeNewApiAccount({
      routes,
      username,
      password,
      selectedTokenId,
    });
    assertCurrentLogin(generation);
    const reasoningOverrides = await reasoningOverrideStore.load(
      reasoningOverrideScope(authorized.platformUrl, authorized.user.userId),
    );
    const configured = await configureDshTokenRoutes({
      dshUrl: options.getRuntimeUrl(),
      platformUrl: authorized.platformUrl,
      tokenAuthorizations: authorized.tokenAuthorizations,
      models: authorized.models,
      modelMetadata: authorized.modelMetadata,
      reasoningOverrides,
      selectedTokenId: authorized.selectedToken.id,
    });
    assertCurrentLogin(generation);
    currentSession = authorized.session;
    activeRoute = authorized.platformUrl;
    currentUser = {
      ...authorized.user,
      selectedTokenId: authorized.selectedToken.id,
      tokenName: authorized.selectedToken.name,
      modelCount: configured.modelCount,
      uniqueModelCount: configured.uniqueModelCount,
      tokenCount: configured.tokenCount,
      routeCount: configured.routeCount,
      reasoningModelCount: configured.reasoningModelCount,
      defaultModel: configured.model,
      models: authorized.models,
      modelMetadata: authorized.modelMetadata,
      modelDiscovery: authorized.modelDiscovery,
      reasoningOverrides,
      modelCapabilities: configured.modelCapabilities,
      registeredTokenIds: configured.tokenIds,
    };
    authStatus = "authenticated";
    verifyFailureCount = 0;
    let persistence = { autoLoginEnabled: saved?.autoLogin === true };
    if (persist) {
      persistence = await profileStore.save({
        username,
        displayName: currentUser.displayName,
        autoLogin: input?.autoLogin === true,
        password,
        selectedTokenId: authorized.selectedToken.id,
      });
    } else if (saved?.selectedTokenId !== authorized.selectedToken.id) {
      await profileStore.setSelectedTokenId(authorized.selectedToken.id);
    }
    return {
      ok: true,
      user: publicUser(),
      autoLoginEnabled: persistence.autoLoginEnabled,
      ...(persistence.sessionOnly ? { sessionOnly: true } : {}),
      ...(persistence.warning ? { warning: persistence.warning } : {}),
    };
  }

  function queueLogin(action) {
    const generation = ++authGeneration;
    const pending = loginTail.catch(() => {}).then(() => action(generation));
    loginTail = pending;
    return pending;
  }

  function queueConsole(action) {
    const pending = consoleTail.catch(() => {}).then(action);
    consoleTail = pending;
    return pending;
  }

  function requireConsoleSession() {
    if (!currentUser || !currentSession || !activeRoute) {
      throw new NewApiError("请先登录 BOTCF", "credentials", false);
    }
  }

  async function syncCurrentRoutes({
    selectedTokenId = currentUser?.selectedTokenId || 0,
    selectDefault = false,
  } = {}) {
    requireConsoleSession();
    const managed = await ensureManagedNewApiTokens(activeRoute, currentSession);
    const effectiveSelectedTokenId = managed.legacyTokens.some(
      (token) => token.id === selectedTokenId,
    )
      ? managed.defaultToken.id
      : selectedTokenId;
    const authorization = await loadNewApiAccountAuthorization({
      platformUrl: activeRoute,
      session: currentSession,
      selectedTokenId: effectiveSelectedTokenId,
    });
    const reasoningOverrides = await reasoningOverrideStore.load(
      reasoningOverrideScope(activeRoute, currentUser.userId),
    );
    const configured = await configureDshTokenRoutes({
      dshUrl: options.getRuntimeUrl(),
      platformUrl: activeRoute,
      tokenAuthorizations: authorization.tokenAuthorizations,
      models: authorization.models,
      modelMetadata: authorization.modelMetadata,
      reasoningOverrides,
      selectedTokenId: authorization.selectedToken.id,
      selectDefault,
    });
    currentUser = {
      ...currentUser,
      selectedTokenId: authorization.selectedToken.id,
      tokenName: authorization.selectedToken.name,
      modelCount: configured.modelCount,
      uniqueModelCount: configured.uniqueModelCount,
      tokenCount: configured.tokenCount,
      routeCount: configured.routeCount,
      reasoningModelCount: configured.reasoningModelCount,
      defaultModel: configured.model,
      models: authorization.models,
      modelMetadata: authorization.modelMetadata,
      modelDiscovery: authorization.modelDiscovery,
      reasoningOverrides,
      modelCapabilities: configured.modelCapabilities,
      registeredTokenIds: configured.tokenIds,
    };
    await profileStore.setSelectedTokenId(authorization.selectedToken.id);
    return { authorization, configured };
  }

  async function consoleDashboard() {
    requireConsoleSession();
    const [tokens, usage, service] = await Promise.all([
      listNewApiTokens(activeRoute, currentSession),
      getNewApiAccountUsage(activeRoute, currentSession),
      getNewApiTokenServiceInfo(activeRoute).catch(() => ({
        quotaPerUnit: 500_000,
        displayInCurrency: false,
      })),
    ]);
    const registeredIds = new Set(currentUser.registeredTokenIds || []);
    const modelCapabilities = Object.freeze([...(currentUser.modelCapabilities || [])]);
    const capabilitySources = Object.freeze(
      modelCapabilities.reduce(
        (counts, capability) => ({
          ...counts,
          [capability.source]: (counts[capability.source] || 0) + 1,
        }),
        { upstream: 0, rule: 0, manual: 0, unknown: 0 },
      ),
    );
    return Object.freeze({
      user: publicUser(),
      usage,
      service,
      selectedTokenId: currentUser.selectedTokenId,
      tokens: Object.freeze(tokens.map((token) => ({
        ...token,
        managed: isManagedNewApiToken(token),
        registered: token.status === 1 && registeredIds.has(token.id),
      }))),
      models: Object.freeze([...(currentUser.models || [])]),
      modelCapabilities,
      capabilitySources,
      modelDiscovery: Object.freeze({
        available: currentUser.modelDiscovery?.available === true,
        catalogModelCount: integer(currentUser.modelDiscovery?.catalogModelCount),
        declaredModelCount: integer(currentUser.modelDiscovery?.declaredModelCount),
      }),
      sync: Object.freeze({
        registeredTokenCount: currentUser.tokenCount || 0,
        registeredRouteCount: currentUser.routeCount || 0,
        routeModelCount: currentUser.modelCount || 0,
        uniqueModelCount: currentUser.uniqueModelCount || 0,
        reasoningModelCount: currentUser.reasoningModelCount || 0,
      }),
    });
  }

  async function consoleAction(action, fallback) {
    try {
      const value = await queueConsole(action);
      return { ok: true, value };
    } catch (error) {
      return publicFailure(error, fallback);
    }
  }

  function verifySession() {
    if (!currentUser || !currentSession || !activeRoute) return Promise.resolve(null);
    if (checkInFlight) return checkInFlight;
    const generation = authGeneration;
    const route = activeRoute;
    const session = currentSession;
    checkInFlight = getNewApiAccountUsage(route, session)
      .then((usage) => {
        if (generation === authGeneration && currentSession === session) {
          verifyFailureCount = 0;
          authStatus = "authenticated";
        }
        return usage;
      })
      .catch(async () => {
        if (generation !== authGeneration || currentSession !== session) return null;
        verifyFailureCount += 1;
        authStatus = "offline";
        if (verifyFailureCount < AUTH_VERIFY_FAILURE_LIMIT) return null;
        authGeneration += 1;
        await queueConsole(() =>
          removeDshAccountRoute({ dshUrl: options.getRuntimeUrl() }).catch(() => {}),
        );
        if (currentSession === session) {
          currentUser = null;
          currentSession = null;
          activeRoute = "";
          authStatus = "anonymous";
          setTimeout(() => options.openLogin(), 0);
        }
        return null;
      })
      .finally(() => {
        checkInFlight = null;
      });
    return checkInFlight;
  }

  const handlers = {
    "laobos:auth:bootstrap": async (event) => {
      options.authorize(event);
      if (currentUser) return { ok: true, authenticated: true, user: publicUser() };
      const profile = await profileStore.load();
      if (!profile?.autoLogin) {
        return {
          ok: true,
          authenticated: false,
          profile: profileStore.publicProfile(profile),
        };
      }
      if (profile.passwordLocked || !profile.password) {
        return {
          ok: true,
          authenticated: false,
          profile: profileStore.publicProfile(profile),
          warning: "系统安全存储当前不可用，请输入密码登录",
        };
      }
      try {
        const result = await queueLogin((generation) =>
          authenticate(
            {
              username: profile.username,
              password: profile.password,
              autoLogin: true,
            },
            { persist: false, generation },
          ),
        );
        return { ...result, authenticated: true };
      } catch (error) {
        if (!currentUser && error?.reason !== "superseded") authStatus = "anonymous";
        if (error instanceof NewApiError && !error.retryable) {
          await profileStore.clearSecret();
        }
        return {
          ...publicFailure(error, "自动登录失败，请重新输入密码"),
          authenticated: false,
          profile: profileStore.publicProfile(await profileStore.load()),
        };
      }
    },
    "laobos:auth:login": async (event, input = {}) => {
      options.authorize(event);
      try {
        return await queueLogin((generation) =>
          authenticate(input, { generation }),
        );
      } catch (error) {
        if (!currentUser && error?.reason !== "superseded") authStatus = "anonymous";
        return publicFailure(error, "登录失败");
      }
    },
    "laobos:auth:status": (event) => {
      options.authorize(event);
      return { authenticated: Boolean(currentUser), status: authStatus, user: publicUser() };
    },
    "laobos:auth:account": async (event) => {
      options.authorize(event);
      if (!currentUser || !currentSession || !activeRoute) {
        return {
          ok: true,
          authenticated: false,
          status: authStatus,
          user: null,
        };
      }
      try {
        const [usage, service] = await Promise.all([
          getNewApiAccountUsage(activeRoute, currentSession),
          getNewApiTokenServiceInfo(activeRoute).catch(() => ({
            quotaPerUnit: 500_000,
            displayInCurrency: false,
          })),
        ]);
        return {
          ok: true,
          authenticated: true,
          status: authStatus,
          user: publicUser(),
          usage,
          service,
        };
      } catch (error) {
        return {
          ...publicFailure(error, "无法读取 BOTCF 账户余额"),
          authenticated: true,
          status: "offline",
          user: publicUser(),
        };
      }
    },
    "laobos:newapi:dashboard": async (event) => {
      options.authorize(event);
      try {
        await loginTail.catch(() => {});
        return { ok: true, value: await consoleDashboard() };
      } catch (error) {
        return publicFailure(error, "无法读取 BOTCF 控制台");
      }
    },
    "laobos:newapi:sync": async (event) => {
      options.authorize(event);
      return consoleAction(async () => {
        await syncCurrentRoutes();
        return consoleDashboard();
      }, "无法同步令牌模型");
    },
    "laobos:newapi:set-reasoning-override": async (event, input = {}) => {
      options.authorize(event);
      const source = record(input);
      return consoleAction(async () => {
        requireConsoleSession();
        const id = modelId(source?.modelId);
        if (!id || !(currentUser.models || []).includes(id)) {
          throw new Error("模型不在当前 BOTCF 账号中");
        }
        await reasoningOverrideStore.set(
          reasoningOverrideScope(activeRoute, currentUser.userId),
          id,
          Array.isArray(source?.efforts) ? source.efforts : undefined,
        );
        await syncCurrentRoutes();
        return consoleDashboard();
      }, "无法保存模型思考等级");
    },
    "laobos:newapi:reset-reasoning-override": async (event, input = {}) => {
      options.authorize(event);
      const source = record(input);
      return consoleAction(async () => {
        requireConsoleSession();
        const id = modelId(source?.modelId);
        if (!id || !(currentUser.models || []).includes(id)) {
          throw new Error("模型不在当前 BOTCF 账号中");
        }
        await reasoningOverrideStore.set(
          reasoningOverrideScope(activeRoute, currentUser.userId),
          id,
          null,
        );
        await syncCurrentRoutes();
        return consoleDashboard();
      }, "无法恢复模型自动识别");
    },
    "laobos:newapi:select-token": async (event, input = {}) => {
      options.authorize(event);
      const tokenId = integer(record(input)?.id);
      if (tokenId <= 0) return publicFailure(new Error("令牌 ID 无效"), "令牌 ID 无效");
      return consoleAction(async () => {
        await syncCurrentRoutes({ selectedTokenId: tokenId, selectDefault: true });
        return consoleDashboard();
      }, "无法设置默认令牌");
    },
    "laobos:newapi:create-token": async (event, input = {}) => {
      options.authorize(event);
      return consoleAction(async () => {
        requireConsoleSession();
        await createNewApiToken(activeRoute, currentSession, input);
        await syncCurrentRoutes();
        return consoleDashboard();
      }, "无法创建令牌");
    },
    "laobos:newapi:update-token": async (event, input = {}) => {
      options.authorize(event);
      return consoleAction(async () => {
        requireConsoleSession();
        const tokenId = integer(record(input)?.id);
        const tokens = await listNewApiTokens(activeRoute, currentSession);
        const token = tokens.find((item) => item.id === tokenId);
        if (!token) throw new Error("令牌不存在");
        await updateNewApiToken(activeRoute, currentSession, token, input);
        await syncCurrentRoutes();
        return consoleDashboard();
      }, "无法修改令牌");
    },
    "laobos:newapi:set-token-enabled": async (event, input = {}) => {
      options.authorize(event);
      const source = record(input);
      const tokenId = integer(source?.id);
      if (tokenId <= 0 || typeof source?.enabled !== "boolean") {
        return publicFailure(new Error("令牌设置无效"), "令牌设置无效");
      }
      return consoleAction(async () => {
        requireConsoleSession();
        const tokens = await listNewApiTokens(activeRoute, currentSession);
        const target = tokens.find((item) => item.id === tokenId);
        if (source.enabled === false && isManagedNewApiToken(target)) {
          throw new Error("BOTCF 专属兜底令牌需要保持启用，不能停用");
        }
        if (
          source.enabled === false &&
          target?.status === 1 &&
          tokens.filter((item) => item.status === 1).length <= 1
        ) {
          throw new Error("至少需要保留一个已启用令牌供模型调用");
        }
        await setNewApiTokenEnabled(
          activeRoute,
          currentSession,
          tokenId,
          source.enabled,
        );
        await syncCurrentRoutes({
          selectedTokenId: currentUser.selectedTokenId,
          selectDefault: tokenId === currentUser.selectedTokenId && !source.enabled,
        });
        return consoleDashboard();
      }, "无法修改令牌状态");
    },
    "laobos:newapi:delete-token": async (event, input = {}) => {
      options.authorize(event);
      const tokenId = integer(record(input)?.id);
      if (tokenId <= 0) return publicFailure(new Error("令牌 ID 无效"), "令牌 ID 无效");
      return consoleAction(async () => {
        requireConsoleSession();
        const tokens = await listNewApiTokens(activeRoute, currentSession);
        const target = tokens.find((item) => item.id === tokenId);
        if (isManagedNewApiToken(target)) {
          throw new Error("BOTCF 专属兜底令牌不能删除；缺失时系统会自动重建");
        }
        if (
          target?.status === 1 &&
          tokens.filter((item) => item.status === 1).length <= 1
        ) {
          throw new Error("至少需要保留一个已启用令牌供模型调用");
        }
        await deleteNewApiToken(activeRoute, currentSession, tokenId);
        await syncCurrentRoutes({
          selectedTokenId: currentUser.selectedTokenId,
          selectDefault: tokenId === currentUser.selectedTokenId,
        });
        return consoleDashboard();
      }, "无法删除令牌");
    },
    "laobos:auth:open-app": (event) => {
      options.authorize(event);
      if (!currentUser || !currentSession) throw new Error("请先登录 BOTCF");
      setTimeout(() => options.openMainApp(), 0);
      return { ok: true };
    },
    "laobos:auth:logout": async (event) => {
      options.authorize(event);
      authGeneration += 1;
      try {
        await loginTail.catch(() => {});
        await queueConsole(async () => {
          await removeDshAccountRoute({ dshUrl: options.getRuntimeUrl() });
          await profileStore.clearSecret();
          currentUser = null;
          currentSession = null;
          activeRoute = "";
          authStatus = "anonymous";
          verifyFailureCount = 0;
        });
        setTimeout(() => options.openLogin(), 0);
        return { ok: true };
      } catch (error) {
        return publicFailure(error, "退出登录失败");
      }
    },
  };

  for (const [channel, handler] of Object.entries(handlers)) {
    options.ipcMain.handle(channel, handler);
  }
  const verifyTimer = setInterval(
    () => void verifySession(),
    options.authVerifyIntervalMs || AUTH_VERIFY_INTERVAL_MS,
  );
  verifyTimer.unref?.();
  return () => {
    clearInterval(verifyTimer);
    for (const channel of Object.keys(handlers)) options.ipcMain.removeHandler(channel);
  };
}
