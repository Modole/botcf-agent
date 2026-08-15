/* eslint-disable @next/next/no-assign-module-variable -- generated DSH module factory */
(() => {
  // packages/laobos-route-status/src/health.js
  var statusRank = {
    operational: 0,
    maintenance: 1,
    degraded: 2,
    validation_failed: 2,
    failed: 3,
    error: 3,
    unknown: -1
  };
  function normalizedHealthModel(value) {
    return String(value || "").trim().toLowerCase();
  }
  function channelHealth(dashboard, modelIds, historyLimit = 30) {
    const wanted = new Set((Array.isArray(modelIds) ? modelIds : []).map(normalizedHealthModel).filter(Boolean));
    const services = (Array.isArray(dashboard?.groups) ? dashboard.groups : []).flatMap((group) => Array.isArray(group?.services) ? group.services : []).filter((service) => wanted.has(normalizedHealthModel(service?.model)));
    const operational = services.filter((service) => service.status === "operational").length;
    const averageLatencyMs = services.length ? Math.round(services.reduce((sum, service) => sum + Number(service.latencyMs || 0), 0) / services.length) : 0;
    const availabilityValues = services.map((service) => (Array.isArray(service.availability) ? service.availability : []).find((item) => item?.period === "7d")?.availabilityPct).filter(Number.isFinite);
    const availabilityPct = availabilityValues.length ? availabilityValues.reduce((sum, value) => sum + value, 0) / availabilityValues.length : null;
    const requestCount = services.reduce((sum, service) => sum + Number(service.requests || 0), 0);
    const successCount = services.reduce((sum, service) => sum + Number(service.successes || 0), 0);
    const successRate = requestCount ? successCount / requestCount * 100 : null;
    const throughputValues = services.map((service) => service.throughputTps).filter(Number.isFinite);
    const throughputTps = throughputValues.length ? throughputValues.reduce((sum, value) => sum + value, 0) / throughputValues.length : null;
    const history = [];
    for (let index = Math.max(0, historyLimit - 1); index >= 0; index -= 1) {
      const samples = services.map((service) => service.history?.[index]).filter(Boolean);
      if (!samples.length) continue;
      const activeSamples = samples.filter((sample) => sample.status !== "unknown");
      history.push(activeSamples.length ? activeSamples.reduce((worst, sample) => (statusRank[sample.status] ?? 3) > (statusRank[worst] ?? 3) ? sample.status : worst, "operational") : "unknown");
    }
    const activeServices = services.filter((service) => service.status !== "unknown");
    const status = activeServices.length ? activeServices.reduce((worst, service) => (statusRank[service.status] ?? 3) > (statusRank[worst] ?? 3) ? service.status : worst, "operational") : "unknown";
    return Object.freeze({
      services: Object.freeze(services),
      monitored: services.length,
      operational,
      issues: services.length - operational,
      status: services.length ? status : "unknown",
      averageLatencyMs,
      availabilityPct,
      requestCount,
      successRate,
      throughputTps,
      history: Object.freeze(history)
    });
  }

  // packages/laobos-route-status/src/client.jsx
  window.__ModuleLoader__.load({
    id: "@laobos/dsh-route-status",
    factory: (require2) => {
      var module = { exports: {} };
      var exports = module.exports;
      Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
      const React = require2("react");
      const { useCallback, useEffect, useMemo, useRef, useState } = React;
      const css = `
      @keyframes lbs-route-status-spin{to{transform:rotate(360deg)}}@keyframes lbs-route-status-live{50%{opacity:.35;transform:scale(.75)}}@keyframes lbs-route-status-enter{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
      .lbs-route-status-page{background:var(--dsw-alias-bg-base);bottom:0;color:var(--dsw-alias-label-primary);display:grid;grid-template-rows:48px minmax(0,1fr);left:var(--lbs-left-column,280px);pointer-events:auto;position:fixed;right:var(--lbs-right-column,56px);top:0;z-index:2147483050}.lbs-route-status-bar{align-items:center;background:var(--dsw-alias-bg-layer-1);border-bottom:1px solid var(--dsw-alias-border-l1);display:flex;gap:10px;padding:0 14px}.lbs-route-status-brand{align-items:center;display:flex;gap:9px;min-width:0}.lbs-route-status-brand-mark{background:var(--dsw-alias-label-primary);border-radius:7px;color:var(--dsw-alias-bg-base);display:grid;font-size:10px;font-weight:800;height:25px;letter-spacing:-.08em;place-items:center;width:25px}.lbs-route-status-brand strong{font-size:13px}.lbs-route-status-brand span{color:var(--dsw-alias-label-tertiary);font-size:9px}.lbs-route-status-spacer{flex:1}.lbs-route-status-button{align-items:center;background:transparent;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;color:var(--dsw-alias-label-secondary);cursor:pointer;display:inline-flex;font:10px inherit;gap:6px;height:30px;padding:0 10px}.lbs-route-status-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.lbs-route-status-button:disabled{cursor:not-allowed;opacity:.45}.lbs-route-status-close{border:0;font-size:16px;padding:0;width:30px}.lbs-route-status-refresh[data-busy=true]{animation:lbs-route-status-spin .8s linear infinite;display:inline-block}
      .lbs-route-status-scroll{min-height:0;overflow:auto;padding:22px}.lbs-route-status-content{display:grid;gap:18px;margin:0 auto;max-width:1240px}.lbs-route-status-hero{background:linear-gradient(125deg,color-mix(in srgb,var(--dsw-alias-bg-layer-2) 92%,transparent),color-mix(in srgb,var(--dsw-alias-interactive-bg-primary) 7%,var(--dsw-alias-bg-layer-1)));border:1px solid var(--dsw-alias-border-l1);border-radius:15px;display:grid;gap:20px;grid-template-columns:minmax(0,1fr) auto;padding:20px}.lbs-route-status-overview{display:grid;gap:10px}.lbs-route-status-kicker{align-items:center;color:var(--dsw-alias-label-tertiary);display:flex;font-size:9px;font-weight:700;gap:7px;letter-spacing:.09em;text-transform:uppercase}.lbs-route-status-live{animation:lbs-route-status-live 1.7s ease-in-out infinite;background:#34b87a;border-radius:50%;height:7px;width:7px}.lbs-route-status-overview h1{font-size:24px;letter-spacing:-.035em;line-height:1.1;margin:0}.lbs-route-status-overview p{color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:1.6;margin:0;max-width:650px}.lbs-route-status-summary{align-items:stretch;display:grid;gap:8px;grid-template-columns:repeat(3,105px)}.lbs-route-status-stat{background:color-mix(in srgb,var(--dsw-alias-bg-base) 68%,transparent);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;display:grid;gap:5px;padding:11px}.lbs-route-status-stat span{color:var(--dsw-alias-label-tertiary);font-size:8px}.lbs-route-status-stat strong{font:18px/1 ui-monospace,SFMono-Regular,Menlo,monospace}.lbs-route-status-stat.good strong{color:#34b87a}.lbs-route-status-stat.issue strong{color:#d19a3d}
      .lbs-route-status-controls{align-items:center;display:flex;gap:8px}.lbs-route-status-tabs{display:flex;flex:1;flex-wrap:wrap;gap:5px}.lbs-route-status-tab{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font:9px inherit;padding:6px 10px}.lbs-route-status-tab[data-active=true]{background:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}.lbs-route-status-updated{color:var(--dsw-alias-label-tertiary);font-size:9px;white-space:nowrap}
      .lbs-route-status-groups{display:grid;gap:14px}.lbs-route-status-group{animation:lbs-route-status-enter .24s ease-out;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:13px;display:grid;gap:13px;padding:14px}.lbs-route-status-group-head{align-items:center;display:flex;gap:8px}.lbs-route-status-group-head h2{font-size:13px;margin:0}.lbs-route-status-group-head span{color:var(--dsw-alias-label-tertiary);font-size:9px}.lbs-route-status-group-state{align-items:center;display:flex;gap:5px;margin-left:auto}.lbs-route-status-dot{background:#d95362;border-radius:50%;height:6px;width:6px}.lbs-route-status-dot[data-state=operational]{background:#34b87a}.lbs-route-status-dot[data-state=degraded],.lbs-route-status-dot[data-state=validation_failed]{background:#d19a3d}.lbs-route-status-dot[data-state=maintenance]{background:#4e92d5}.lbs-route-status-dot[data-state=unknown]{background:var(--dsw-alias-label-dimmed)}.lbs-route-status-models{display:grid;gap:9px;grid-template-columns:repeat(2,minmax(0,1fr))}.lbs-route-status-card{background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;display:grid;gap:12px;padding:13px;transition:border-color .16s ease,transform .16s ease}.lbs-route-status-card:hover{border-color:var(--dsw-alias-border-l2);transform:translateY(-1px)}.lbs-route-status-card-head{align-items:flex-start;display:flex;gap:10px}.lbs-route-status-model-mark{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;display:grid;flex:none;font-size:10px;font-weight:800;height:34px;place-items:center;text-transform:uppercase;width:34px}.lbs-route-status-card-copy{display:grid;gap:3px;min-width:0}.lbs-route-status-card-copy strong{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lbs-route-status-card-copy span{color:var(--dsw-alias-label-tertiary);font:9px ui-monospace,SFMono-Regular,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lbs-route-status-badge{align-items:center;border:1px solid color-mix(in srgb,#34b87a 45%,var(--dsw-alias-border-l1));border-radius:999px;color:#34b87a;display:flex;font-size:8px;gap:5px;margin-left:auto;padding:4px 7px;white-space:nowrap}.lbs-route-status-badge[data-state=degraded],.lbs-route-status-badge[data-state=validation_failed]{border-color:color-mix(in srgb,#d19a3d 50%,var(--dsw-alias-border-l1));color:#d19a3d}.lbs-route-status-badge[data-state=failed],.lbs-route-status-badge[data-state=error]{border-color:color-mix(in srgb,#d95362 50%,var(--dsw-alias-border-l1));color:#d95362}.lbs-route-status-badge[data-state=maintenance]{border-color:color-mix(in srgb,#4e92d5 50%,var(--dsw-alias-border-l1));color:#4e92d5}.lbs-route-status-badge[data-state=unknown]{border-color:var(--dsw-alias-border-l1);color:var(--dsw-alias-label-tertiary)}.lbs-route-status-metrics{display:grid;gap:7px;grid-template-columns:repeat(3,minmax(0,1fr))}.lbs-route-status-metric{background:var(--dsw-alias-bg-layer-1);border-radius:7px;display:grid;gap:4px;padding:8px}.lbs-route-status-metric span{color:var(--dsw-alias-label-tertiary);font-size:8px}.lbs-route-status-metric strong{font:12px ui-monospace,SFMono-Regular,Menlo,monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lbs-route-status-history{display:grid;gap:6px}.lbs-route-status-history-head{align-items:center;color:var(--dsw-alias-label-tertiary);display:flex;font-size:8px;justify-content:space-between}.lbs-route-status-bars{display:grid;gap:3px;grid-template-columns:repeat(auto-fit,minmax(3px,1fr));height:22px}.lbs-route-status-bar-item{align-self:end;background:#34b87a;border-radius:2px;height:100%;min-width:2px}.lbs-route-status-bar-item[data-state=degraded],.lbs-route-status-bar-item[data-state=validation_failed]{background:#d19a3d}.lbs-route-status-bar-item[data-state=failed],.lbs-route-status-bar-item[data-state=error]{background:#d95362}.lbs-route-status-bar-item[data-state=maintenance]{background:#4e92d5}.lbs-route-status-bar-item[data-state=unknown]{background:var(--dsw-alias-border-l2)}.lbs-route-status-message{color:var(--dsw-alias-label-tertiary);font-size:8px;line-height:1.45;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .lbs-route-status-empty,.lbs-route-status-error{align-content:center;border:1px dashed var(--dsw-alias-border-l1);border-radius:13px;color:var(--dsw-alias-label-tertiary);display:grid;font-size:11px;gap:9px;justify-items:center;min-height:260px;padding:30px;text-align:center}.lbs-route-status-error{border-color:color-mix(in srgb,#d95362 45%,var(--dsw-alias-border-l1));color:#d95362}.lbs-route-status-skeleton{animation:lbs-route-status-live 1.4s ease-in-out infinite;background:var(--dsw-alias-bg-layer-2);border-radius:10px;height:130px}
      .lbs-model-channel-health{background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 82%,transparent);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;display:grid;gap:6px;margin:1px 5px 5px;padding:8px 9px;pointer-events:none}.lbs-model-channel-health-head{align-items:center;color:var(--dsw-alias-label-tertiary);display:flex;font-size:9px;gap:6px;line-height:14px}.lbs-model-channel-health-head strong{color:var(--dsw-alias-label-secondary);font-size:9px}.lbs-model-channel-health-head span:last-child{margin-left:auto}.lbs-model-channel-health-dot{background:#d95362;border-radius:50%;height:6px;width:6px}.lbs-model-channel-health-dot[data-state=operational]{background:#34b87a}.lbs-model-channel-health-dot[data-state=degraded],.lbs-model-channel-health-dot[data-state=validation_failed]{background:#d19a3d}.lbs-model-channel-health-dot[data-state=maintenance]{background:#4e92d5}.lbs-model-channel-health-dot[data-state=unknown]{background:var(--dsw-alias-label-dimmed)}.lbs-model-channel-health-bars{display:grid;gap:3px;grid-template-columns:repeat(10,minmax(3px,1fr));height:12px}.lbs-model-channel-health-bars i{background:#34b87a;border-radius:2px}.lbs-model-channel-health-bars i[data-state=degraded],.lbs-model-channel-health-bars i[data-state=validation_failed]{background:#d19a3d}.lbs-model-channel-health-bars i[data-state=failed],.lbs-model-channel-health-bars i[data-state=error]{background:#d95362}.lbs-model-channel-health-bars i[data-state=maintenance]{background:#4e92d5}.lbs-model-channel-health-bars i[data-state=unknown]{background:var(--dsw-alias-border-l2)}.lbs-model-channel-health-empty{color:var(--dsw-alias-label-tertiary);font-size:8px;line-height:12px}button[data-lbs-route-health]::before{background:#34b87a;border-radius:50%;content:"";flex:0 0 5px;height:5px;margin-right:1px;width:5px}button[data-lbs-route-health=degraded]::before,button[data-lbs-route-health=validation_failed]::before{background:#d19a3d}button[data-lbs-route-health=failed]::before,button[data-lbs-route-health=error]::before{background:#d95362}button[data-lbs-route-health=maintenance]::before{background:#4e92d5}button[data-lbs-route-health=unknown]::before{background:var(--dsw-alias-label-dimmed)}
      @media(max-width:980px){.lbs-route-status-hero{grid-template-columns:1fr}.lbs-route-status-summary{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:800px){.lbs-route-status-page{left:0;right:0}.lbs-route-status-models{grid-template-columns:1fr}.lbs-route-status-scroll{padding:14px}}@media(max-width:560px){.lbs-route-status-brand span,.lbs-route-status-updated{display:none}.lbs-route-status-summary{grid-template-columns:1fr}.lbs-route-status-controls{align-items:flex-start;display:grid}.lbs-route-status-metrics{grid-template-columns:1fr 1fr}.lbs-route-status-metric:last-child{grid-column:1/-1}}
    `;
      if (typeof document !== "undefined" && !document.querySelector('style[data-plugin-css="@laobos/dsh-route-status"]')) {
        const style = document.createElement("style");
        style.dataset.pluginCss = "@laobos/dsh-route-status";
        style.textContent = css;
        document.head.appendChild(style);
      }
      const statusLabels = {
        operational: "正常",
        degraded: "延迟",
        failed: "不可用",
        validation_failed: "验证异常",
        maintenance: "维护中",
        error: "错误",
        unknown: "暂无流量"
      };
      const bridge = () => {
        if (window.laobosDesktop?.capabilities?.routeStatus !== true || !window.laobosDesktop?.routeStatus) {
          throw new Error("渠道状态仅在 BOTCF 桌面版中可用。 ");
        }
        return window.laobosDesktop.routeStatus;
      };
      const formatTime = (value) => value ? new Intl.DateTimeFormat("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      }).format(new Date(value)) : "—";
      const availability = (service) => service.availability.find((item) => item.period === "7d");
      const typeMark = (type) => ({ newapi: "BC", openai: "AI", anthropic: "AN", "claude-cli": "CL", gemini: "GE" })[type] || String(type || "AI").slice(0, 2);
      const dashboardServices = (dashboard) => (dashboard?.groups || []).flatMap((group) => group.services || []);
      const compactLatency = (value) => value >= 1e3 ? `${(value / 1e3).toFixed(value >= 1e4 ? 0 : 1)}s` : `${value}ms`;
      const modelGroupSections = () => [...document.querySelectorAll('div[role="menu"] section[role="group"][aria-labelledby]')].filter((section) => {
        const heading = document.getElementById(section.getAttribute("aria-labelledby") || "");
        return heading?.textContent?.trim().startsWith("BOTCF ·");
      });
      function decoratePendingModelGroups() {
        for (const section of modelGroupSections()) {
          const heading = document.getElementById(section.getAttribute("aria-labelledby") || "");
          if (!heading || section.querySelector(":scope > [data-lbs-model-channel-health]")) continue;
          const panel = document.createElement("div");
          panel.dataset.lbsModelChannelHealth = "true";
          panel.className = "lbs-model-channel-health";
          const head = document.createElement("div");
          head.className = "lbs-model-channel-health-head";
          const dot = document.createElement("i");
          dot.className = "lbs-model-channel-health-dot lbs-route-status-live";
          dot.dataset.state = "unknown";
          const label = document.createElement("strong");
          label.textContent = "正在读取渠道健康…";
          head.append(dot, label);
          panel.append(head);
          heading.insertAdjacentElement("afterend", panel);
        }
      }
      function decorateModelGroups(dashboard) {
        const services = dashboardServices(dashboard);
        const serviceByModel = new Map(services.map((service) => [normalizedHealthModel(service.model), service]));
        for (const section of modelGroupSections()) {
          const heading = document.getElementById(section.getAttribute("aria-labelledby") || "");
          if (!heading) continue;
          const buttons = [...section.querySelectorAll(':scope > button[role="menuitemradio"]')];
          const models = buttons.map((button) => button.getAttribute("title") || button.textContent?.trim() || "");
          const summary = channelHealth(dashboard, models);
          for (const button of buttons) {
            const service = serviceByModel.get(normalizedHealthModel(button.getAttribute("title") || button.textContent));
            if (service) button.dataset.lbsRouteHealth = service.status;
            else delete button.dataset.lbsRouteHealth;
          }
          let panel = section.querySelector(":scope > [data-lbs-model-channel-health]");
          if (!panel) {
            panel = document.createElement("div");
            panel.dataset.lbsModelChannelHealth = "true";
            panel.className = "lbs-model-channel-health";
            heading.insertAdjacentElement("afterend", panel);
          }
          const signature = JSON.stringify({
            status: summary.status,
            monitored: summary.monitored,
            operational: summary.operational,
            latency: summary.averageLatencyMs,
            availability: summary.availabilityPct,
            successRate: summary.successRate,
            requests: summary.requestCount,
            throughput: summary.throughputTps,
            history: summary.history
          });
          if (panel.dataset.lbsHealthSignature === signature) continue;
          panel.dataset.lbsHealthSignature = signature;
          panel.replaceChildren();
          const head = document.createElement("div");
          head.className = "lbs-model-channel-health-head";
          const dot = document.createElement("i");
          dot.className = "lbs-model-channel-health-dot";
          dot.dataset.state = summary.status;
          const label = document.createElement("strong");
          label.textContent = summary.monitored ? `模型状态 ${summary.operational}/${summary.monitored} 正常` : "模型状态待匹配";
          const metrics = document.createElement("span");
          metrics.textContent = summary.monitored ? `${summary.requestCount} 请求${summary.successRate === null ? "" : ` · ${summary.successRate.toFixed(1)}% 成功`}${summary.throughputTps === null ? "" : ` · ${summary.throughputTps.toFixed(1)} t/s`}` : "当前分组暂无公开监测模型";
          head.append(dot, label, metrics);
          panel.append(head);
          if (summary.history.length) {
            const bars = document.createElement("div");
            bars.className = "lbs-model-channel-health-bars";
            bars.setAttribute("aria-label", `${heading.textContent.trim()} 最近渠道健康记录`);
            for (const status of summary.history) {
              const bar = document.createElement("i");
              bar.dataset.state = status;
              bars.append(bar);
            }
            panel.append(bars);
          } else {
            const empty = document.createElement("div");
            empty.className = "lbs-model-channel-health-empty";
            empty.textContent = "当前分组中的模型尚未出现在 BOTCF 最近状态窗口中";
            panel.append(empty);
          }
        }
      }
      function StatusCard({ service }) {
        const uptime = availability(service);
        const samples = service.history.slice(0, 30).reverse();
        const isModelStatus = Number.isFinite(service.requests);
        return /* @__PURE__ */ React.createElement("article", { className: "lbs-route-status-card" }, /* @__PURE__ */ React.createElement("header", { className: "lbs-route-status-card-head" }, /* @__PURE__ */ React.createElement("span", { className: "lbs-route-status-model-mark" }, typeMark(service.type)), /* @__PURE__ */ React.createElement("span", { className: "lbs-route-status-card-copy" }, /* @__PURE__ */ React.createElement("strong", { title: service.name }, service.name), /* @__PURE__ */ React.createElement("span", { title: service.model }, service.model)), /* @__PURE__ */ React.createElement("span", { className: "lbs-route-status-badge", "data-state": service.status }, /* @__PURE__ */ React.createElement("i", { className: "lbs-route-status-dot", "data-state": service.status }), statusLabels[service.status] || "未知")), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-metrics" }, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-metric" }, /* @__PURE__ */ React.createElement("span", null, isModelStatus ? "成功率" : "接口延迟"), /* @__PURE__ */ React.createElement("strong", null, isModelStatus ? service.successRate === null ? "—" : `${service.successRate.toFixed(1)}%` : `${service.latencyMs.toLocaleString("zh-CN")} ms`)), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-metric" }, /* @__PURE__ */ React.createElement("span", null, isModelStatus ? "首字延迟" : "端点 PING"), /* @__PURE__ */ React.createElement("strong", null, isModelStatus ? service.ttftSeconds === null ? "—" : compactLatency(Math.round(service.ttftSeconds * 1e3)) : `${service.pingLatencyMs.toLocaleString("zh-CN")} ms`)), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-metric" }, /* @__PURE__ */ React.createElement("span", null, isModelStatus ? "输出速度" : "当前检测"), /* @__PURE__ */ React.createElement("strong", null, isModelStatus ? service.throughputTps === null ? "—" : `${service.throughputTps.toFixed(1)} t/s` : statusLabels[service.status] || "未知"))), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-history" }, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-history-head" }, /* @__PURE__ */ React.createElement("span", null, isModelStatus ? `最近 ${samples.length} 分钟` : `最近 ${samples.length} 次检测`), /* @__PURE__ */ React.createElement("span", null, isModelStatus ? `${service.requests} 请求 · ${service.errors} 错误` : uptime ? `${uptime.operationalCount}/${uptime.totalChecks} 成功` : formatTime(service.checkedAt))), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-bars", "aria-label": `${service.name} 最近检测记录` }, samples.map((sample, index) => /* @__PURE__ */ React.createElement("i", { className: "lbs-route-status-bar-item", "data-state": sample.status, key: `${sample.checkedAt}:${index}`, title: isModelStatus ? `${formatTime(sample.checkedAt)} · ${sample.requests} 请求 · ${sample.errors} 错误${sample.errorRate === null ? "" : ` · ${sample.errorRate}% 错误率`}` : `${formatTime(sample.checkedAt)} · ${statusLabels[sample.status] || sample.status} · ${sample.latencyMs} ms` })))), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-message", title: service.message }, service.message || `检测于 ${formatTime(service.checkedAt)}`));
      }
      function RouteStatusPage() {
        const [open, setOpen] = useState(false);
        const [dashboard, setDashboard] = useState(null);
        const [loading, setLoading] = useState(false);
        const [error, setError] = useState("");
        const [group, setGroup] = useState("全部");
        const requestRef = useRef(null);
        const refresh = useCallback(async (forceRefresh = false) => {
          if (requestRef.current) return requestRef.current;
          setLoading(true);
          setError("");
          const request = Promise.resolve().then(() => bridge().dashboard(forceRefresh)).then((value) => {
            setDashboard(value);
            return value;
          }).catch((reason) => {
            setError(reason instanceof Error ? reason.message : String(reason));
            return null;
          }).finally(() => {
            if (requestRef.current === request) requestRef.current = null;
            setLoading(false);
          });
          requestRef.current = request;
          return request;
        }, []);
        useEffect(() => {
          window.dispatchEvent(new CustomEvent("laobos:desktop-tool-ready", { detail: { tool: "route-status" } }));
          const show = (event) => {
            if (event.detail?.tool === "close") {
              setOpen(false);
              return;
            }
            if (event.detail?.tool !== "route-status") return;
            setOpen(true);
            void refresh(false);
          };
          window.addEventListener("laobos:open-desktop-tool", show);
          return () => window.removeEventListener("laobos:open-desktop-tool", show);
        }, [refresh]);
        useEffect(() => {
          let scheduled = false;
          const sync = () => {
            scheduled = false;
            const sections = modelGroupSections();
            if (!sections.length) return;
            if (dashboard) decorateModelGroups(dashboard);
            else {
              decoratePendingModelGroups();
              void refresh(false);
            }
          };
          const schedule = () => {
            if (scheduled) return;
            scheduled = true;
            queueMicrotask(sync);
          };
          const observer = new MutationObserver(schedule);
          observer.observe(document.body, { childList: true, subtree: true });
          schedule();
          return () => {
            observer.disconnect();
            for (const panel of document.querySelectorAll("[data-lbs-model-channel-health]")) panel.remove();
            for (const button of document.querySelectorAll("[data-lbs-route-health]")) delete button.dataset.lbsRouteHealth;
          };
        }, [dashboard, refresh]);
        useEffect(() => {
          if (!open) return void 0;
          window.dispatchEvent(new CustomEvent("laobos:desktop-tool-opened", { detail: { tool: "route-status" } }));
          const timer = window.setInterval(() => void refresh(false), dashboard?.pollIntervalMs || 15e4);
          return () => window.clearInterval(timer);
        }, [open, dashboard?.pollIntervalMs, refresh]);
        const groups = useMemo(() => dashboard?.groups || [], [dashboard?.groups]);
        const visibleGroups = useMemo(() => group === "全部" ? groups : groups.filter((item) => item.name === group), [group, groups]);
        if (!open) return null;
        const isModelDashboard = dashboard?.source === "BOTCF model_status";
        const close = () => {
          setOpen(false);
          window.dispatchEvent(new CustomEvent("laobos:desktop-tool-closed", { detail: { tool: "route-status" } }));
        };
        return /* @__PURE__ */ React.createElement("section", { className: "lbs-route-status-page", role: "dialog", "aria-label": "BOTCF 渠道状态" }, /* @__PURE__ */ React.createElement("header", { className: "lbs-route-status-bar" }, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-brand" }, /* @__PURE__ */ React.createElement("span", { className: "lbs-route-status-brand-mark" }, "BC"), /* @__PURE__ */ React.createElement("strong", null, "渠道状态"), /* @__PURE__ */ React.createElement("span", null, "BOTCF Model Monitor")), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-spacer" }), /* @__PURE__ */ React.createElement("button", { className: "lbs-route-status-button", disabled: loading, onClick: () => void refresh(true) }, /* @__PURE__ */ React.createElement("span", { className: "lbs-route-status-refresh", "data-busy": loading }, "↻"), loading ? "更新中" : "立即更新"), /* @__PURE__ */ React.createElement("button", { className: "lbs-route-status-button lbs-route-status-close", "aria-label": "关闭渠道状态页面", onClick: close }, "×")), /* @__PURE__ */ React.createElement("main", { className: "lbs-route-status-scroll" }, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-content" }, dashboard ? /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("section", { className: "lbs-route-status-hero" }, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-overview" }, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-kicker" }, /* @__PURE__ */ React.createElement("i", { className: "lbs-route-status-live" }), "LIVE MODEL HEALTH"), /* @__PURE__ */ React.createElement("h1", null, isModelDashboard ? dashboard.overallStatus === "operational" ? "BOTCF 模型渠道运行正常" : dashboard.overallStatus === "outage" ? "部分模型当前错误率较高" : "部分模型渠道需要关注" : "模型状态接口不可用，正在显示线路探测"), /* @__PURE__ */ React.createElement("p", null, isModelDashboard ? `基于最近 ${dashboard.bucketCount} 个一分钟窗口汇总真实请求状态；错误率超过 ${dashboard.errorThreshold}% 标记为波动。灰色表示该分钟没有请求，并非故障。` : "当前仅能确认 BOTCF 主、备用线路是否可访问；模型级数据恢复后会自动切换。")), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-summary" }, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-stat" }, /* @__PURE__ */ React.createElement("span", null, isModelDashboard ? "监测模型" : "监测线路"), /* @__PURE__ */ React.createElement("strong", null, dashboard.total)), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-stat good" }, /* @__PURE__ */ React.createElement("span", null, "正常"), /* @__PURE__ */ React.createElement("strong", null, dashboard.operational)), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-stat issue" }, /* @__PURE__ */ React.createElement("span", null, "需关注"), /* @__PURE__ */ React.createElement("strong", null, dashboard.issues)))), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-controls" }, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-tabs" }, /* @__PURE__ */ React.createElement("button", { className: "lbs-route-status-tab", "data-active": group === "全部", onClick: () => setGroup("全部") }, "全部 ", dashboard.total), groups.map((item) => /* @__PURE__ */ React.createElement("button", { className: "lbs-route-status-tab", "data-active": group === item.name, key: item.name, onClick: () => setGroup(item.name) }, item.name, " ", item.services.length))), /* @__PURE__ */ React.createElement("span", { className: "lbs-route-status-updated" }, "更新于 ", formatTime(dashboard.lastUpdated), " · ", Math.round(dashboard.pollIntervalMs / 1e3), " 秒轮询")), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-groups" }, visibleGroups.map((item) => /* @__PURE__ */ React.createElement("section", { className: "lbs-route-status-group", key: item.name }, /* @__PURE__ */ React.createElement("header", { className: "lbs-route-status-group-head" }, /* @__PURE__ */ React.createElement("h2", null, item.name), /* @__PURE__ */ React.createElement("span", null, item.services.length, " ", isModelDashboard ? "个模型" : "条线路"), /* @__PURE__ */ React.createElement("span", { className: "lbs-route-status-group-state" }, /* @__PURE__ */ React.createElement("i", { className: "lbs-route-status-dot", "data-state": item.issues ? "degraded" : "operational" }), item.issues ? `${item.issues} 个需关注` : "全部正常")), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-models" }, item.services.map((service) => /* @__PURE__ */ React.createElement(StatusCard, { key: service.id, service }))))))) : error ? /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-error" }, /* @__PURE__ */ React.createElement("strong", null, "暂时无法读取渠道状态"), /* @__PURE__ */ React.createElement("span", null, error), /* @__PURE__ */ React.createElement("button", { className: "lbs-route-status-button", onClick: () => void refresh(true) }, "重新尝试")) : /* @__PURE__ */ React.createElement(React.Fragment, null, /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-skeleton" }), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-skeleton" }), /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-skeleton" })), dashboard && error ? /* @__PURE__ */ React.createElement("div", { className: "lbs-route-status-error" }, /* @__PURE__ */ React.createElement("span", null, error), /* @__PURE__ */ React.createElement("button", { className: "lbs-route-status-button", onClick: () => void refresh(true) }, "重新尝试")) : null)));
      }
      const inject = ["slots"];
      function apply(ctx) {
        ctx.slots.inject("shell.overlay", () => ctx.slots.register({ name: "shell.overlay", id: "laobos-route-status", order: 44 }, RouteStatusPage));
      }
      exports.apply = apply;
      exports.inject = inject;
      return module.exports;
    }
  });
})();
