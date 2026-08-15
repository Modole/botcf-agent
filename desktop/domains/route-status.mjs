const STATUS_ENDPOINT = "https://status.4router.net/api/dashboard";
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 12_000;
const DEFAULT_POLL_MS = 150_000;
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
  let etag = "";
  let pending;

  ipcMain.handle("laobos:route-status:dashboard", async (event, input = {}) => {
    authorize(event);
    if (!pending) {
      pending = loadRouteStatus({
        fetchImpl,
        cached,
        etag,
        forceRefresh: input.forceRefresh === true,
      }).then((result) => {
        cached = result.dashboard;
        etag = result.etag;
        return result.dashboard;
      }).finally(() => {
        pending = undefined;
      });
    }
    return pending;
  });

  return () => ipcMain.removeHandler("laobos:route-status:dashboard");
}

export async function loadRouteStatus({ fetchImpl = globalThis.fetch, cached, etag = "", forceRefresh = false } = {}) {
  if (typeof fetchImpl !== "function") throw new Error("当前运行环境不支持状态采集。 ");
  const url = new URL(STATUS_ENDPOINT);
  url.searchParams.set("trendPeriod", "7d");
  if (forceRefresh) {
    url.searchParams.set("forceRefresh", "1");
    url.searchParams.set("_t", String(Date.now()));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: etag && !forceRefresh ? { "If-None-Match": etag } : {},
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status === 304 && cached) return { dashboard: cached, etag };
    if (!response.ok) throw new Error(`4Router 状态服务暂时不可用（HTTP ${response.status}）。`);
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_RESPONSE_BYTES) throw new Error("4Router 状态响应超出安全大小限制。 ");
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) throw new Error("4Router 状态响应超出安全大小限制。 ");
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("4Router 状态服务返回了无效数据。 ");
    }
    return {
      dashboard: normalizeRouteStatus(payload),
      etag: response.headers.get("etag") || "",
    };
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("读取 4Router 路由状态超时。 ");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeRouteStatus(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.providerTimelines)) {
    throw new Error("4Router 状态数据结构无效。 ");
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
    source: "https://status.4router.net/",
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
