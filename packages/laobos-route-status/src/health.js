const statusRank = {
  operational: 0,
  maintenance: 1,
  degraded: 2,
  validation_failed: 2,
  failed: 3,
  error: 3,
};

export function normalizedHealthModel(value) {
  return String(value || "").trim().toLowerCase();
}

export function channelHealth(dashboard, modelIds, historyLimit = 30) {
  const wanted = new Set((Array.isArray(modelIds) ? modelIds : []).map(normalizedHealthModel).filter(Boolean));
  const services = (Array.isArray(dashboard?.groups) ? dashboard.groups : [])
    .flatMap((group) => Array.isArray(group?.services) ? group.services : [])
    .filter((service) => wanted.has(normalizedHealthModel(service?.model)));
  const operational = services.filter((service) => service.status === "operational").length;
  const averageLatencyMs = services.length
    ? Math.round(services.reduce((sum, service) => sum + Number(service.latencyMs || 0), 0) / services.length)
    : 0;
  const availabilityValues = services.map((service) => (Array.isArray(service.availability) ? service.availability : [])
    .find((item) => item?.period === "7d")?.availabilityPct).filter(Number.isFinite);
  const availabilityPct = availabilityValues.length
    ? availabilityValues.reduce((sum, value) => sum + value, 0) / availabilityValues.length
    : null;
  const history = [];
  for (let index = Math.max(0, historyLimit - 1); index >= 0; index -= 1) {
    const samples = services.map((service) => service.history?.[index]).filter(Boolean);
    if (!samples.length) continue;
    history.push(samples.reduce((worst, sample) => (statusRank[sample.status] ?? 3) > (statusRank[worst] ?? 3) ? sample.status : worst, "operational"));
  }
  const status = services.reduce((worst, service) => (statusRank[service.status] ?? 3) > (statusRank[worst] ?? 3) ? service.status : worst, "operational");
  return Object.freeze({
    services: Object.freeze(services),
    monitored: services.length,
    operational,
    issues: services.length - operational,
    status: services.length ? status : "unknown",
    averageLatencyMs,
    availabilityPct,
    history: Object.freeze(history),
  });
}
