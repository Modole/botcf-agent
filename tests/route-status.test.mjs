import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_BOTCF_STATUS_ROUTES,
  loadRouteStatus,
  normalizeBotcfModelStatus,
  normalizeRouteStatus,
  registerRouteStatusIpc,
} from "../desktop/domains/route-status.mjs";
import { channelHealth } from "../packages/laobos-route-status/src/health.js";

const fixture = {
  generatedAt: 1_786_767_243_981,
  lastUpdated: "2026-08-15T04:12:15.786Z",
  pollIntervalMs: 150_000,
  providerTimelines: [{
    id: "model-1",
    items: [
      { id: "model-1", name: "GPT Route", type: "openai", model: "gpt-5.6-sol", status: "operational", latencyMs: 1919, pingLatencyMs: 9, checkedAt: "2026-08-15T04:12:15.786Z", message: "验证通过", groupName: "OpenAI", endpoint: "https://secret-upstream.example/v1" },
      { id: "model-1", name: "GPT Route", type: "openai", model: "gpt-5.6-sol", status: "degraded", latencyMs: 5000, pingLatencyMs: 12, checkedAt: "2026-08-15T04:09:45.595Z", message: "延迟", groupName: "OpenAI" },
    ],
  }],
  availabilityStats: {
    "model-1": [{ period: "7d", totalChecks: 4024, operationalCount: 4015, availabilityPct: 99.78 }],
  },
  groupInfos: [{ groupName: "OpenAI", priority: 10, websiteUrl: "https://untrusted.example" }],
};

const modelStatusFixture = {
  success: true,
  data: {
    generated_at: 1_786_779_783,
    bucket_seconds: 60,
    bucket_count: 3,
    error_threshold: 20,
    refresh_seconds: 15,
    models: [{
      model: "gpt-5.6-sol",
      requests: 10,
      successes: 8,
      errors: 2,
      success_rate: 80,
      error_rate: 20,
      display_state: "auto",
      display_error_threshold: 20,
      display_avg_ttft_seconds: 2.41,
      display_throughput_tps: 12.5,
      buckets: [
        { start: 1_786_779_600, requests: 0, errors: 0, error_rate: null },
        { start: 1_786_779_660, requests: 4, errors: 0, error_rate: 0 },
        { start: 1_786_779_720, requests: 6, errors: 2, error_rate: 33.3 },
      ],
    }],
  },
};

test("route status normalization keeps only the dashboard fields needed by the desktop page", () => {
  const dashboard = normalizeRouteStatus(fixture);
  assert.equal(dashboard.overallStatus, "operational");
  assert.equal(dashboard.total, 1);
  assert.equal(dashboard.groups[0].services[0].latencyMs, 1919);
  assert.equal(dashboard.groups[0].services[0].availability[0].availabilityPct, 99.78);
  assert.equal(dashboard.groups[0].services[0].history.length, 2);
  assert.equal("endpoint" in dashboard.groups[0].services[0], false);
  assert.equal("websiteUrl" in dashboard.groups[0], false);
});

test("BOTCF model status normalizes model metrics and minute buckets", () => {
  const dashboard = normalizeBotcfModelStatus(modelStatusFixture);
  const service = dashboard.groups[0].services[0];
  assert.equal(dashboard.source, "BOTCF model_status");
  assert.equal(dashboard.pollIntervalMs, 15_000);
  assert.equal(dashboard.total, 1);
  assert.equal(service.model, "gpt-5.6-sol");
  assert.equal(service.status, "operational");
  assert.equal(service.successRate, 80);
  assert.equal(service.ttftSeconds, 2.41);
  assert.equal(service.throughputTps, 12.5);
  assert.deepEqual(service.history.map((item) => item.status), ["degraded", "operational", "unknown"]);
});

test("route status prefers the public BOTCF per-model endpoint", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify(modelStatusFixture), { status: 200 });
  };
  const result = await loadRouteStatus({ fetchImpl });
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).pathname, "/botcf-pricing-group-order-admin");
  assert.equal(new URL(calls[0].url).searchParams.get("resource"), "model_status");
  assert.equal(result.dashboard.total, 1);
  assert.equal(result.dashboard.operational, 1);
  assert.equal(result.dashboard.groups[0].services[0].name, "gpt-5.6-sol");
});

test("route status falls back to primary and secondary probes when the model feed fails", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (new URL(url).pathname === "/botcf-pricing-group-order-admin") {
      return new Response("unavailable", { status: 503 });
    }
    return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
  };
  const result = await loadRouteStatus({ fetchImpl });
  assert.equal(calls.length, 1 + DEFAULT_BOTCF_STATUS_ROUTES.length);
  assert.equal(result.dashboard.source, "BOTCF NewAPI /api/status");
  assert.equal(result.dashboard.total, 2);
  assert.equal(result.dashboard.operational, 2);
  assert.match(result.dashboard.notice, /HTTP 503/u);
});

test("route status IPC authorizes requests and coalesces concurrent refreshes", async () => {
  const handlers = new Map();
  let authorized = 0;
  let requests = 0;
  const cleanup = registerRouteStatusIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler), removeHandler: (channel) => handlers.delete(channel) },
    authorize: () => { authorized += 1; },
    fetchImpl: async () => {
      requests += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return new Response(JSON.stringify(modelStatusFixture), { status: 200 });
    },
  });
  try {
    const handler = handlers.get("laobos:route-status:dashboard");
    const [left, right] = await Promise.all([handler({}), handler({})]);
    assert.deepEqual(left, right);
    assert.equal(authorized, 2);
    assert.equal(requests, 1);
  } finally {
    cleanup();
  }
});

test("model picker health summarizes only exact monitored models in a BOTCF token group", () => {
  const dashboard = normalizeRouteStatus(fixture);
  const matched = channelHealth(dashboard, ["gpt-5.6-sol", "unmonitored-model"]);
  assert.equal(matched.monitored, 1);
  assert.equal(matched.operational, 1);
  assert.equal(matched.status, "operational");
  assert.equal(matched.averageLatencyMs, 1919);
  assert.equal(matched.availabilityPct, 99.78);
  assert.deepEqual(matched.history, ["degraded", "operational"]);

  const unknown = channelHealth(dashboard, ["another-model"]);
  assert.equal(unknown.monitored, 0);
  assert.equal(unknown.status, "unknown");
  assert.deepEqual(unknown.history, []);
});

test("model picker health exposes model-feed success and throughput metrics", () => {
  const dashboard = normalizeBotcfModelStatus(modelStatusFixture);
  const health = channelHealth(dashboard, ["gpt-5.6-sol"]);
  assert.equal(health.monitored, 1);
  assert.equal(health.requestCount, 10);
  assert.equal(health.successRate, 80);
  assert.equal(health.throughputTps, 12.5);
  assert.deepEqual(health.history, ["unknown", "operational", "degraded"]);
});
