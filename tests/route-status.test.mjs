import assert from "node:assert/strict";
import test from "node:test";
import {
  loadRouteStatus,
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

test("route status fetch uses the public dashboard endpoint and supports ETag cache reuse", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (options.headers["If-None-Match"]) return new Response(null, { status: 304 });
    return new Response(JSON.stringify(fixture), { status: 200, headers: { etag: '"fixture"' } });
  };
  const first = await loadRouteStatus({ fetchImpl });
  const second = await loadRouteStatus({ fetchImpl, cached: first.dashboard, etag: first.etag });
  assert.match(calls[0].url, /^https:\/\/status\.4router\.net\/api\/dashboard\?trendPeriod=7d/u);
  assert.equal(calls[1].options.headers["If-None-Match"], '"fixture"');
  assert.equal(second.dashboard, first.dashboard);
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
      return new Response(JSON.stringify(fixture), { status: 200 });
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

test("model picker health summarizes only exact monitored models in a 4Router token group", () => {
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
