export const DEFAULT_BOTCF_STATUS_ROUTES = Object.freeze([
  Object.freeze({
    id: "botcf-primary",
    name: "BOTCF 主线路",
    baseUrl: "https://edge-cn.botcf.com",
  }),
  Object.freeze({
    id: "botcf-secondary",
    name: "BOTCF 备用线路",
    baseUrl: "https://botcf.com",
  }),
]);
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 12_000;
const DEFAULT_POLL_MS = 150_000;
const MODEL_STATUS_PATH = "/botcf-pricing-group-order-admin";
const VALID_STATUSES = new Set([
  "operational",
  "degraded",
  "failed",
  "validation_failed",
  "maintenance",
  "error",
]);

export function registerRouteStatusIpc({ ipcMain, authorize, fetchImpl = globalThis.fetch }) {
  let cached;
  let pending;

  ipcMain.handle("laobos:route-status:dashboard", async (event, input = {}) => {
    authorize(event);
    if (!pending) {
      pending = loadRouteStatus({
        fetchImpl,
        cached,
        forceRefresh: input.forceRefresh === true,
      }).then((result) => {
        cached = result.dashboard;
        return result.dashboard;
      }).finally(() => {
        pending = undefined;
      });
    }
    return pending;
  });

  return () => ipcMain.removeHandler("laobos:route-status:dashboard");
}

export async function loadRouteStatus({
  fetchImpl = globalThis.fetch,
  cached,
  forceRefresh = false,
  routes = DEFAULT_BOTCF_STATUS_ROUTES,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("当前运行环境不支持状态采集。 ");
  try {
    return {
      dashboard: await loadBotcfModelStatus({
        fetchImpl,
        forceRefresh,
        baseUrl: routes[0]?.baseUrl || DEFAULT_BOTCF_STATUS_ROUTES[0].baseUrl,
      }),
    };
  } catch (modelStatusError) {
    // The model feed is the preferred source. Keep the inexpensive route probe as
    // a useful fallback so the page can still explain whether BOTCF is reachable.
    const fallback = await loadRouteFallback({ fetchImpl, forceRefresh, routes });
    fallback.notice = modelStatusError instanceof Error ? modelStatusError.message : "模型状态读取失败";
    if (cached?.source === "BOTCF model_status" && fallback.operational === 0) return { dashboard: cached };
    return { dashboard: fallback };
  }
}

async function loadBotcfModelStatus({ fetchImpl, forceRefresh, baseUrl }) {
  const startedAt = Date.now();
  const url = new URL(MODEL_STATUS_PATH, baseUrl);
  url.searchParams.set("resource", "model_status");
  if (forceRefresh) url.searchParams.set("v", String(startedAt));
  const payload = await fetchJson(fetchImpl, url);
  return normalizeBotcfModelStatus(payload, { receivedAt: Date.now() });
}

async function loadRouteFallback({ fetchImpl, forceRefresh, routes }) {
  const checkedAt = new Date().toISOString();
  const services = await Promise.all(
    routes.map((route) => checkBotcfRoute(route, {
      fetchImpl,
      forceRefresh,
      checkedAt,
    })),
  );
  const operational = services.filter((service) => service.status === "operational").length;
  const group = {
    name: "BOTCF 服务线路",
    services,
    operational,
    issues: services.length - operational,
  };
  const dashboard = {
    source: "BOTCF NewAPI /api/status",
    generatedAt: Date.now(),
    lastUpdated: checkedAt,
    pollIntervalMs: DEFAULT_POLL_MS,
    trendPeriod: "live",
    total: services.length,
    operational,
    issues: services.length - operational,
    overallStatus: services.length > 0 && operational === services.length
      ? "operational"
      : operational === 0
        ? "outage"
        : "degraded",
    groups: [group],
  };
  return dashboard;
}

async function fetchJson(fetchImpl, url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`模型状态接口返回 HTTP ${response.status}`);
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_RESPONSE_BYTES) throw new Error("模型状态响应超出安全大小限制");
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) throw new Error("模型状态响应超出安全大小限制");
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("模型状态接口返回了无效数据");
    }
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("读取模型状态超时");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeBotcfModelStatus(payload, { receivedAt = Date.now() } = {}) {
  const data = payload?.data;
  if (payload?.success !== true || !data || !Array.isArray(data.models)) {
    throw new Error("BOTCF 模型状态数据结构无效。 ");
  }
  const threshold = clamp(finiteNumber(data.error_threshold, 20), 0, 100);
  const bucketSeconds = clamp(Math.round(finiteNumber(data.bucket_seconds, 60)), 1, 3600);
  const bucketCount = clamp(Math.round(finiteNumber(data.bucket_count, 10)), 1, 120);
  const generatedAt = Math.max(0, finiteNumber(data.generated_at, Math.floor(receivedAt / 1000))) * 1000;
  const services = data.models.slice(0, 1000).map((model, index) => normalizeBotcfModel(model, {
    index,
    threshold,
    bucketCount,
    generatedAt,
  })).filter(Boolean);
  const groupsByName = new Map();
  for (const service of services) {
    if (!groupsByName.has(service.group)) groupsByName.set(service.group, []);
    groupsByName.get(service.group).push(service);
  }
  const groups = [...groupsByName].map(([name, groupServices]) => ({
    name,
    services: groupServices,
    operational: groupServices.filter((service) => service.status === "operational").length,
    issues: groupServices.filter((service) => ["degraded", "failed", "error"].includes(service.status)).length,
  }));
  const operational = services.filter((service) => service.status === "operational").length;
  const issues = services.filter((service) => ["degraded", "failed", "error"].includes(service.status)).length;
  const failed = services.filter((service) => ["failed", "error"].includes(service.status)).length;
  return {
    source: "BOTCF model_status",
    generatedAt,
    lastUpdated: new Date(generatedAt).toISOString(),
    pollIntervalMs: clamp(Math.round(finiteNumber(data.refresh_seconds, 15)) * 1000, 10_000, 300_000),
    trendPeriod: `${bucketCount * bucketSeconds}s`,
    bucketSeconds,
    bucketCount,
    errorThreshold: threshold,
    total: services.length,
    operational,
    idle: services.length - operational - issues,
    issues,
    overallStatus: failed > 0 ? "outage" : issues > 0 ? "degraded" : "operational",
    groups,
  };
}

function normalizeBotcfModel(value, { index, threshold, bucketCount, generatedAt }) {
  if (!value || typeof value !== "object") return undefined;
  const model = cleanText(value.model, 160);
  if (!model) return undefined;
  const requests = clamp(Math.round(finiteNumber(value.requests, 0)), 0, 1_000_000_000);
  const successes = clamp(Math.round(finiteNumber(value.successes, 0)), 0, requests);
  const errors = clamp(Math.round(finiteNumber(value.errors, 0)), 0, requests);
  const successRate = requests ? clamp(finiteNumber(value.success_rate, successes / requests * 100), 0, 100) : null;
  const errorRate = requests ? clamp(finiteNumber(value.error_rate, errors / requests * 100), 0, 100) : null;
  const displayThreshold = clamp(finiteNumber(value.display_error_threshold, threshold), 0, 100);
  const status = modelDisplayStatus(value.display_state, { requests, errorRate, threshold: displayThreshold });
  const ttftSeconds = nullableNumber(value.display_avg_ttft_seconds ?? value.avg_ttft_seconds, 0, 3600);
  const throughputTps = nullableNumber(value.display_throughput_tps ?? value.throughput_tps, 0, 1_000_000);
  const history = (Array.isArray(value.buckets) ? value.buckets : []).slice(-bucketCount).map((bucket) => {
    const bucketRequests = clamp(Math.round(finiteNumber(bucket?.requests, 0)), 0, 1_000_000_000);
    const bucketErrors = clamp(Math.round(finiteNumber(bucket?.errors, 0)), 0, bucketRequests);
    const bucketErrorRate = bucketRequests
      ? clamp(finiteNumber(bucket?.error_rate, bucketErrors / bucketRequests * 100), 0, 100)
      : null;
    return {
      status: bucketRequests === 0 ? "unknown" : bucketErrorRate >= 100 ? "failed" : bucketErrorRate > displayThreshold ? "degraded" : "operational",
      requests: bucketRequests,
      errors: bucketErrors,
      errorRate: bucketErrorRate,
      latencyMs: 0,
      checkedAt: new Date(Math.max(0, finiteNumber(bucket?.start, generatedAt / 1000)) * 1000).toISOString(),
    };
  }).reverse();
  return {
    id: `botcf-model-${index}-${model}`,
    name: model,
    group: modelFamily(model),
    type: modelFamily(model).toLowerCase(),
    model,
    status,
    latencyMs: ttftSeconds === null ? 0 : Math.round(ttftSeconds * 1000),
    pingLatencyMs: 0,
    checkedAt: new Date(generatedAt).toISOString(),
    message: requests ? `${requests} 次请求 · ${errors} 次错误` : "最近窗口暂无请求",
    requests,
    successes,
    errors,
    successRate,
    errorRate,
    ttftSeconds,
    throughputTps,
    availability: [],
    history,
  };
}

function modelDisplayStatus(displayState, { requests, errorRate, threshold }) {
  const override = String(displayState || "").trim().toLowerCase();
  if (["failed", "error", "down", "outage"].includes(override)) return "failed";
  if (["degraded", "warning", "warn"].includes(override)) return "degraded";
  if (["operational", "healthy", "normal", "up"].includes(override)) return "operational";
  if (["maintenance", "maintaining"].includes(override)) return "maintenance";
  if (!requests || errorRate === null) return "unknown";
  if (errorRate >= 100) return "failed";
  return errorRate > threshold ? "degraded" : "operational";
}

function modelFamily(model) {
  if (/^claude-/iu.test(model)) return "Anthropic";
  if (/^(gpt-|o\d|codex-)/iu.test(model)) return "OpenAI";
  if (/^gemini-/iu.test(model)) return "Google";
  if (/^deepseek-/iu.test(model)) return "DeepSeek";
  if (/^grok-/iu.test(model)) return "xAI";
  if (/^(glm-|kimi-)/iu.test(model)) return "国产模型";
  if (/^(seedance|gpt-image)/iu.test(model)) return "图像与视频";
  return "其他模型";
}

function nullableNumber(value, minimum, maximum) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? clamp(number, minimum, maximum) : null;
}

async function checkBotcfRoute(route, { fetchImpl, forceRefresh, checkedAt }) {
  const startedAt = Date.now();
  const url = new URL("/api/status", route.baseUrl);
  if (forceRefresh) url.searchParams.set("_t", String(startedAt));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_RESPONSE_BYTES) throw new Error("响应超出安全大小限制");
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
      throw new Error("响应超出安全大小限制");
    }
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("返回了无效数据");
    }
    if (!payload || payload.success !== true || typeof payload.data !== "object") {
      throw new Error("状态接口未确认可用");
    }
    return routeStatusService(route, {
      status: "operational",
      latencyMs: Date.now() - startedAt,
      checkedAt,
      message: "NewAPI 状态接口响应正常",
    });
  } catch (error) {
    const message = error?.name === "AbortError"
      ? "状态检查超时"
      : error instanceof Error
        ? error.message
        : "状态检查失败";
    return routeStatusService(route, {
      status: "failed",
      latencyMs: Date.now() - startedAt,
      checkedAt,
      message,
    });
  } finally {
    clearTimeout(timer);
  }
}

function routeStatusService(route, { status, latencyMs, checkedAt, message }) {
  const hostname = new URL(route.baseUrl).hostname;
  return {
    id: route.id,
    name: route.name,
    group: "BOTCF 服务线路",
    type: "newapi",
    model: hostname,
    status,
    latencyMs,
    pingLatencyMs: latencyMs,
    checkedAt,
    message,
    availability: [],
    history: [{ status, latencyMs, checkedAt }],
  };
}

export function normalizeRouteStatus(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.providerTimelines)) {
    throw new Error("BOTCF 状态数据结构无效。 ");
  }
  const availability = payload.availabilityStats && typeof payload.availabilityStats === "object"
    ? payload.availabilityStats
    : {};
  const services = payload.providerTimelines.slice(0, 100).map((timeline) => {
    const items = Array.isArray(timeline?.items)
      ? timeline.items.slice(0, 60).map(normalizeSample).filter(Boolean)
      : [];
    if (!items.length) return undefined;
    items.sort((left, right) => Date.parse(right.checkedAt) - Date.parse(left.checkedAt));
    const latest = items[0];
    return {
      id: cleanText(timeline.id || latest.id, 128),
      name: latest.name,
      group: latest.group,
      type: latest.type,
      model: latest.model,
      status: latest.status,
      latencyMs: latest.latencyMs,
      pingLatencyMs: latest.pingLatencyMs,
      checkedAt: latest.checkedAt,
      message: latest.message,
      availability: normalizeAvailability(availability[timeline.id || latest.id]),
      history: items.map((item) => ({
        status: item.status,
        latencyMs: item.latencyMs,
        checkedAt: item.checkedAt,
      })),
    };
  }).filter(Boolean);
  const groupOrder = new Map((Array.isArray(payload.groupInfos) ? payload.groupInfos : [])
    .slice(0, 50)
    .map((group, index) => [cleanText(group?.groupName, 80), finiteNumber(group?.priority, index)]));
  services.sort((left, right) => (groupOrder.get(left.group) ?? 10_000) - (groupOrder.get(right.group) ?? 10_000)
    || left.name.localeCompare(right.name, "zh-CN"));
  const groups = [];
  for (const service of services) {
    let group = groups.find((item) => item.name === service.group);
    if (!group) {
      group = { name: service.group || "其他", services: [], operational: 0, issues: 0 };
      groups.push(group);
    }
    group.services.push(service);
    if (service.status === "operational") group.operational += 1;
    else group.issues += 1;
  }
  const operational = services.filter((item) => item.status === "operational").length;
  return {
    source: "legacy-dashboard",
    generatedAt: finiteNumber(payload.generatedAt, Date.now()),
    lastUpdated: validDate(payload.lastUpdated) || services[0]?.checkedAt || new Date().toISOString(),
    pollIntervalMs: clamp(finiteNumber(payload.pollIntervalMs, DEFAULT_POLL_MS), 30_000, 900_000),
    trendPeriod: "7d",
    total: services.length,
    operational,
    issues: services.length - operational,
    overallStatus: services.length > 0 && operational === services.length ? "operational" : services.some((item) => ["failed", "error"].includes(item.status)) ? "outage" : "degraded",
    groups,
  };
}

function normalizeSample(value) {
  if (!value || typeof value !== "object") return undefined;
  const checkedAt = validDate(value.checkedAt);
  if (!checkedAt) return undefined;
  return {
    id: cleanText(value.id, 128),
    name: cleanText(value.name || value.model || "未命名路由", 120),
    group: cleanText(value.groupName || "其他", 80),
    type: cleanText(value.type || "unknown", 40),
    model: cleanText(value.model || "unknown", 160),
    status: VALID_STATUSES.has(value.status) ? value.status : "error",
    latencyMs: clamp(finiteNumber(value.latencyMs, 0), 0, 3_600_000),
    pingLatencyMs: clamp(finiteNumber(value.pingLatencyMs, 0), 0, 3_600_000),
    checkedAt,
    message: cleanText(value.message, 300),
  };
}

function normalizeAvailability(value) {
  if (!Array.isArray(value)) return [];
  const periods = new Set(["7d", "15d", "30d"]);
  return value.slice(0, 10).filter((item) => periods.has(item?.period)).map((item) => ({
    period: item.period,
    totalChecks: clamp(Math.round(finiteNumber(item.totalChecks, 0)), 0, 10_000_000),
    operationalCount: clamp(Math.round(finiteNumber(item.operationalCount, 0)), 0, 10_000_000),
    availabilityPct: clamp(finiteNumber(item.availabilityPct, 0), 0, 100),
  }));
}

function cleanText(value, maximum) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/gu, " ").trim().slice(0, maximum);
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function validDate(value) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return "";
  return new Date(value).toISOString();
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
