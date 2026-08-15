/* eslint-disable @next/next/no-assign-module-variable -- DSH browser plugins use a CommonJS module factory */
window.__ModuleLoader__.load({
  id: "@laobos/dsh-newapi-console",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const { useEffect, useMemo, useState } = React;

    const css = `
      @keyframes lbs-newapi-spin{to{transform:rotate(360deg)}}@keyframes lbs-newapi-pulse{50%{box-shadow:0 0 0 7px color-mix(in srgb,var(--dsw-alias-state-success) 0%,transparent);opacity:.7}}@keyframes lbs-newapi-shimmer{from{transform:translateX(-120%)}to{transform:translateX(420%)}}
      .lbs-newapi-console{display:grid;gap:18px;padding-bottom:32px}.lbs-newapi-head{align-items:flex-start;border-bottom:1px solid var(--dsw-alias-border-l1);display:flex;gap:16px;justify-content:space-between;padding-bottom:16px}.lbs-newapi-title{font-size:17px;font-weight:700;letter-spacing:-.01em}.lbs-newapi-sub{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;margin-top:4px}.lbs-newapi-actions{display:flex;gap:7px}.lbs-newapi-button{align-items:center;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:7px;color:var(--dsw-alias-label-secondary);cursor:pointer;display:inline-flex;font-size:11px;gap:6px;justify-content:center;min-height:32px;padding:5px 10px}.lbs-newapi-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}.lbs-newapi-button.primary{background:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base)}.lbs-newapi-button.danger:hover:not(:disabled){border-color:var(--dsw-alias-state-error);color:var(--dsw-alias-state-error)}.lbs-newapi-button:disabled{cursor:not-allowed;opacity:.45}.lbs-newapi-refresh[data-busy=true]{animation:lbs-newapi-spin .8s linear infinite;display:inline-block}
      .lbs-newapi-balance{align-items:center;background:linear-gradient(135deg,var(--dsw-alias-bg-layer-1),var(--dsw-alias-bg-layer-2));border:1px solid var(--dsw-alias-border-l1);border-radius:14px;display:grid;gap:18px;grid-template-columns:auto minmax(0,1fr);padding:18px}.lbs-newapi-ring{--pct:0deg;background:conic-gradient(var(--dsw-alias-brand-primary) var(--pct),var(--dsw-alias-border-l1) 0);border-radius:50%;display:grid;height:104px;place-items:center;position:relative;width:104px}.lbs-newapi-ring:before{background:var(--dsw-alias-bg-layer-1);border-radius:50%;content:"";inset:8px;position:absolute}.lbs-newapi-ring:after{animation:lbs-newapi-spin 5s linear infinite;border:2px solid transparent;border-radius:50%;border-top-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 65%,transparent);content:"";inset:-4px;position:absolute}.lbs-newapi-ring-copy{display:grid;place-items:center;position:relative;z-index:1}.lbs-newapi-ring-copy strong{font-size:22px;font-variant-numeric:tabular-nums}.lbs-newapi-ring-copy span{color:var(--dsw-alias-label-tertiary);font-size:9px}.lbs-newapi-balance-main{display:grid;gap:13px}.lbs-newapi-balance-status{align-items:center;display:flex;gap:8px}.lbs-newapi-live{animation:lbs-newapi-pulse 1.6s ease-in-out infinite;background:var(--dsw-alias-state-success);border-radius:50%;height:7px;width:7px}.lbs-newapi-balance-status strong{font-size:13px}.lbs-newapi-balance-status span{color:var(--dsw-alias-label-tertiary);font-size:10px}.lbs-newapi-progress{background:var(--dsw-alias-border-l1);border-radius:5px;height:7px;overflow:hidden}.lbs-newapi-progress>i{background:linear-gradient(90deg,var(--dsw-alias-brand-primary),color-mix(in srgb,var(--dsw-alias-brand-primary) 58%,white));display:block;height:100%;overflow:hidden;position:relative;transition:width .45s ease}.lbs-newapi-progress>i:after{animation:lbs-newapi-shimmer 2.2s ease-in-out infinite;background:linear-gradient(90deg,transparent,rgba(255,255,255,.65),transparent);content:"";inset:0;position:absolute;width:26%}.lbs-newapi-amounts{display:grid;gap:8px;grid-template-columns:repeat(3,minmax(0,1fr))}.lbs-newapi-amount{background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 78%,transparent);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;display:grid;gap:5px;padding:10px 12px}.lbs-newapi-amount span{color:var(--dsw-alias-label-tertiary);font-size:10px}.lbs-newapi-amount strong{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .lbs-newapi-sync{align-items:center;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 6%,var(--dsw-alias-bg-layer-1));border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,var(--dsw-alias-border-l1));border-radius:11px;display:flex;gap:12px;justify-content:space-between;padding:12px 14px}.lbs-newapi-sync-copy{display:grid;gap:3px}.lbs-newapi-sync-copy strong{font-size:12px}.lbs-newapi-sync-copy span{color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px}.lbs-newapi-pills{display:flex;flex-wrap:wrap;gap:6px}.lbs-newapi-pill{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;color:var(--dsw-alias-label-secondary);font-size:9px;padding:4px 8px}
      .lbs-newapi-capability-section{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;display:grid;gap:12px;padding:14px}.lbs-newapi-capability-overview{align-items:flex-start;display:flex;gap:12px;justify-content:space-between}.lbs-newapi-capability-copy{display:grid;gap:4px}.lbs-newapi-capability-copy strong{font-size:13px}.lbs-newapi-capability-copy span{color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:16px}.lbs-newapi-capability-stats{display:flex;flex-wrap:wrap;gap:5px;justify-content:flex-end}.lbs-newapi-source{border:1px solid var(--dsw-alias-border-l1);border-radius:999px;color:var(--dsw-alias-label-tertiary);font-size:8px;font-style:normal;padding:3px 7px;white-space:nowrap}.lbs-newapi-source.upstream{border-color:color-mix(in srgb,var(--dsw-alias-state-success) 44%,var(--dsw-alias-border-l1));color:var(--dsw-alias-state-success)}.lbs-newapi-source.rule{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 48%,var(--dsw-alias-border-l1));color:var(--dsw-alias-brand-primary)}.lbs-newapi-source.manual{border-color:color-mix(in srgb,#af7cff 56%,var(--dsw-alias-border-l1));color:#af7cff}.lbs-newapi-capability-search{background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:7px;box-sizing:border-box;color:var(--dsw-alias-label-primary);font:inherit;font-size:10px;min-height:34px;padding:7px 10px;width:100%}.lbs-newapi-capability-list{border:1px solid var(--dsw-alias-border-l1);border-radius:9px;display:grid;max-height:330px;overflow:auto}.lbs-newapi-capability{align-items:center;display:grid;gap:10px;grid-template-columns:minmax(150px,1fr) minmax(170px,1.2fr) auto;padding:9px 10px}.lbs-newapi-capability+.lbs-newapi-capability{border-top:1px solid var(--dsw-alias-border-l1)}.lbs-newapi-capability-model{align-items:center;display:flex;gap:7px;min-width:0}.lbs-newapi-capability-model strong{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lbs-newapi-efforts{align-items:center;display:flex;flex-wrap:wrap;gap:4px}.lbs-newapi-effort{background:var(--dsw-alias-bg-layer-2);border-radius:5px;color:var(--dsw-alias-label-secondary);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:8px;padding:3px 5px}.lbs-newapi-effort.empty{color:var(--dsw-alias-label-tertiary);font-family:inherit}.lbs-newapi-capability-editor{background:color-mix(in srgb,#af7cff 5%,var(--dsw-alias-bg-layer-2));border:1px solid color-mix(in srgb,#af7cff 28%,var(--dsw-alias-border-l1));border-radius:9px;display:grid;gap:11px;padding:12px}.lbs-newapi-capability-editor-head{align-items:flex-start;display:flex;gap:12px;justify-content:space-between}.lbs-newapi-capability-editor-head strong{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px}.lbs-newapi-level-grid{display:grid;gap:6px;grid-template-columns:repeat(7,minmax(0,1fr))}.lbs-newapi-level{align-items:center;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:7px;cursor:pointer;display:flex;font-size:9px;gap:5px;justify-content:center;min-height:34px;padding:4px}.lbs-newapi-level:has(input:checked){background:color-mix(in srgb,#af7cff 10%,var(--dsw-alias-bg-base));border-color:#af7cff;color:#af7cff}.lbs-newapi-level input{margin:0}.lbs-newapi-capability-editor-actions{align-items:center;display:flex;gap:6px;justify-content:flex-end}.lbs-newapi-capability-note{color:var(--dsw-alias-label-tertiary);font-size:9px;line-height:15px;margin:0}
      .lbs-newapi-editor{background:var(--dsw-alias-bg-layer-1);border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,var(--dsw-alias-border-l1));border-radius:12px;display:grid;gap:11px;grid-template-columns:repeat(2,minmax(0,1fr));padding:15px}.lbs-newapi-editor-head,.lbs-newapi-editor-actions{align-items:center;display:flex;grid-column:1/-1;justify-content:space-between}.lbs-newapi-editor-head strong{font-size:13px}.lbs-newapi-field{display:grid;gap:5px}.lbs-newapi-field>span{color:var(--dsw-alias-label-secondary);font-size:10px}.lbs-newapi-field input:not([type=checkbox]){background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:7px;box-sizing:border-box;color:var(--dsw-alias-label-primary);font:inherit;min-height:35px;padding:7px 9px;width:100%}.lbs-newapi-check{align-items:center;color:var(--dsw-alias-label-secondary);display:flex;font-size:10px;gap:7px;min-height:35px}.lbs-newapi-editor-note{color:var(--dsw-alias-label-tertiary);font-size:9px;grid-column:1/-1;line-height:15px}.lbs-newapi-editor-actions{gap:7px;justify-content:flex-end}
      .lbs-newapi-token-section{display:grid;gap:11px}.lbs-newapi-section-head{align-items:center;display:flex;justify-content:space-between}.lbs-newapi-section-head strong{font-size:14px}.lbs-newapi-section-head span{color:var(--dsw-alias-label-tertiary);font-size:10px}.lbs-newapi-token-list{display:grid;gap:8px}.lbs-newapi-token{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;display:grid;gap:0;grid-template-columns:minmax(0,1fr) auto;overflow:hidden}.lbs-newapi-token[data-disabled=true]{opacity:.68}.lbs-newapi-token-main{align-items:center;display:grid;gap:10px;grid-template-columns:34px minmax(0,1fr);min-width:0;padding:11px 13px}.lbs-newapi-key{background:var(--dsw-alias-bg-layer-2);border-radius:8px;color:var(--dsw-alias-brand-primary);display:grid;font-size:16px;height:34px;place-items:center;width:34px}.lbs-newapi-token-copy{display:grid;gap:4px;min-width:0}.lbs-newapi-token-title{align-items:center;display:flex;gap:7px;min-width:0}.lbs-newapi-token-title strong{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lbs-newapi-badge{border:1px solid var(--dsw-alias-border-l1);border-radius:999px;color:var(--dsw-alias-label-tertiary);font-size:8px;padding:2px 6px;white-space:nowrap}.lbs-newapi-badge.synced{border-color:color-mix(in srgb,var(--dsw-alias-state-success) 42%,var(--dsw-alias-border-l1));color:var(--dsw-alias-state-success)}.lbs-newapi-badge.default{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,var(--dsw-alias-border-l1));color:var(--dsw-alias-brand-primary)}.lbs-newapi-token-meta{color:var(--dsw-alias-label-tertiary);font-size:9px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lbs-newapi-token-actions{align-items:center;border-left:1px solid var(--dsw-alias-border-l1);display:flex;gap:5px;padding:9px}.lbs-newapi-token-actions .lbs-newapi-button{min-height:28px;padding:4px 8px}.lbs-newapi-empty{border:1px dashed var(--dsw-alias-border-l1);border-radius:10px;color:var(--dsw-alias-label-tertiary);display:grid;font-size:11px;min-height:90px;place-items:center}.lbs-newapi-error,.lbs-newapi-notice{border-radius:8px;font-size:10px;line-height:16px;padding:8px 10px}.lbs-newapi-error{background:color-mix(in srgb,var(--dsw-alias-state-error) 8%,transparent);color:var(--dsw-alias-state-error)}.lbs-newapi-notice{background:color-mix(in srgb,var(--dsw-alias-state-success) 8%,transparent);color:var(--dsw-alias-state-success)}
      @media(max-width:760px){.lbs-newapi-head,.lbs-newapi-sync,.lbs-newapi-capability-overview{align-items:stretch;display:grid}.lbs-newapi-balance{grid-template-columns:1fr}.lbs-newapi-ring{justify-self:center}.lbs-newapi-amounts{grid-template-columns:1fr}.lbs-newapi-editor{grid-template-columns:1fr}.lbs-newapi-editor>*{grid-column:1}.lbs-newapi-capability{align-items:flex-start;grid-template-columns:1fr}.lbs-newapi-level-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.lbs-newapi-capability-stats{justify-content:flex-start}.lbs-newapi-token{grid-template-columns:1fr}.lbs-newapi-token-actions{border-left:0;border-top:1px solid var(--dsw-alias-border-l1);justify-content:flex-end}}
    `;
    if (!document.querySelector('style[data-plugin-css="@laobos/dsh-newapi-console"]')) {
      const style = document.createElement("style");
      style.dataset.pluginCss = "@laobos/dsh-newapi-console";
      style.textContent = css;
      document.head.appendChild(style);
    }

    const messageOf = (reason) => reason instanceof Error ? reason.message : String(reason || "操作失败");
    const bridge = () => {
      const value = window.laobosDesktop?.newApi;
      if (!value || window.laobosDesktop?.capabilities?.newApiConsole !== true) {
        throw new Error("BOTCF 控制台仅在BOTCF桌面版中可用");
      }
      return value;
    };
    const unwrap = (result) => {
      if (!result?.ok || !result.value) throw new Error(result?.error || "BOTCF 请求失败");
      return result.value;
    };
    const currency = (quota, perUnit) => `$${(Number(quota || 0) / Math.max(1, Number(perUnit || 500000))).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
    const expiry = (token) => token.expiredTime === -1 ? "永久有效" : new Date(token.expiredTime * 1000).toLocaleString("zh-CN");
    const initialDraft = (token, perUnit) => ({
      name: token?.name || "",
      unlimitedQuota: token?.unlimitedQuota ?? true,
      quota: token ? Number((token.remainQuota / Math.max(1, perUnit)).toFixed(6)) : 0,
      neverExpires: !token || token.expiredTime === -1,
      expiresAt: token?.expiredTime > 0 ? new Date(token.expiredTime * 1000 - new Date(token.expiredTime * 1000).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "",
      modelLimitsEnabled: token?.modelLimitsEnabled ?? false,
      modelLimits: token?.modelLimits || "",
      allowIps: token?.allowIps || "",
    });
    const reasoningLevels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
    const reasoningLabels = { off: "关闭", minimal: "极简", low: "低", medium: "中", high: "高", xhigh: "超高", max: "最大" };
    const sourceLabels = { upstream: "上游声明", rule: "官方规则", manual: "手动覆盖", unknown: "未识别" };

    function TokenEditor({ token, service, busy, onCancel, onSave }) {
      const [draft, setDraft] = useState(() => initialDraft(token, service.quotaPerUnit));
      const field = (name, value) => setDraft((current) => ({ ...current, [name]: value }));
      const submit = (event) => {
        event.preventDefault();
        const name = draft.name.trim();
        if (!name) return onSave(null, "请输入令牌名称");
        const remainQuota = draft.unlimitedQuota ? 0 : Math.round(Number(draft.quota) * service.quotaPerUnit);
        if (!Number.isSafeInteger(remainQuota) || remainQuota < 0) return onSave(null, "剩余额度无效");
        let expiredTime = -1;
        if (!draft.neverExpires) {
          expiredTime = Math.floor(new Date(draft.expiresAt).getTime() / 1000);
          if (!draft.expiresAt || !Number.isSafeInteger(expiredTime) || expiredTime <= Date.now() / 1000) return onSave(null, "失效时间必须晚于当前时间");
        }
        onSave({
          ...(token ? { id: token.id } : {}), name, remainQuota,
          unlimitedQuota: draft.unlimitedQuota, expiredTime,
          modelLimitsEnabled: draft.modelLimitsEnabled,
          modelLimits: draft.modelLimits.trim(), allowIps: draft.allowIps.trim(),
        });
      };
      return <form className="lbs-newapi-editor" onSubmit={submit}>
        <div className="lbs-newapi-editor-head"><strong>{token ? "编辑令牌" : "新建令牌"}</strong><span className="lbs-newapi-sub">密钥只进入系统凭据存储，不会显示在页面中</span></div>
        <label className="lbs-newapi-field"><span>令牌名称</span><input maxLength={50} onChange={(event) => field("name", event.target.value)} placeholder="例如：日常开发" value={draft.name} /></label>
        <label className="lbs-newapi-check"><input checked={draft.unlimitedQuota} onChange={(event) => field("unlimitedQuota", event.target.checked)} type="checkbox" />不限令牌额度，使用账户余额</label>
        {!draft.unlimitedQuota ? <label className="lbs-newapi-field"><span>令牌剩余额度（USD）</span><input min="0" onChange={(event) => field("quota", event.target.value)} step="0.000001" type="number" value={draft.quota} /></label> : <div />}
        <label className="lbs-newapi-check"><input checked={draft.neverExpires} onChange={(event) => field("neverExpires", event.target.checked)} type="checkbox" />永久有效</label>
        {!draft.neverExpires ? <label className="lbs-newapi-field"><span>失效时间</span><input onChange={(event) => field("expiresAt", event.target.value)} type="datetime-local" value={draft.expiresAt} /></label> : <div />}
        <label className="lbs-newapi-check"><input checked={draft.modelLimitsEnabled} onChange={(event) => field("modelLimitsEnabled", event.target.checked)} type="checkbox" />限制可用模型</label>
        {draft.modelLimitsEnabled ? <label className="lbs-newapi-field"><span>模型白名单（英文逗号分隔）</span><input maxLength={10000} onChange={(event) => field("modelLimits", event.target.value)} placeholder="gpt-5,deepseek-reasoner" value={draft.modelLimits} /></label> : <div />}
        <label className="lbs-newapi-field"><span>IP 白名单（可选）</span><input maxLength={4000} onChange={(event) => field("allowIps", event.target.value)} placeholder="多个 IP 用英文逗号分隔" value={draft.allowIps} /></label>
        <p className="lbs-newapi-editor-note">额度换算：$1 = {service.quotaPerUnit.toLocaleString("zh-CN")} 配额。启用的令牌保存后会自动同步到 DSH“模型”。</p>
        <div className="lbs-newapi-editor-actions"><button className="lbs-newapi-button" disabled={busy} onClick={onCancel} type="button">取消</button><button className="lbs-newapi-button primary" disabled={busy} type="submit">{busy ? "保存中…" : "保存令牌"}</button></div>
      </form>;
    }

    function CapabilityEditor({ model, busy, onCancel, onReset, onSave }) {
      const [selected, setSelected] = useState(() => [...(model.efforts || [])]);
      const toggle = (level) => setSelected((current) => current.includes(level)
        ? current.filter((item) => item !== level)
        : reasoningLevels.filter((item) => item === level || current.includes(item)));
      return <div className="lbs-newapi-capability-editor">
        <div className="lbs-newapi-capability-editor-head"><div><strong>{model.id}</strong><div className="lbs-newapi-sub">手动设置会覆盖上游声明与 New API 规则</div></div><em className={`lbs-newapi-source ${model.source}`}>{sourceLabels[model.source] || model.source}</em></div>
        <div className="lbs-newapi-level-grid">{reasoningLevels.map((level) => <label className="lbs-newapi-level" key={level}><input checked={selected.includes(level)} onChange={() => toggle(level)} type="checkbox" />{reasoningLabels[level]}</label>)}</div>
        <p className="lbs-newapi-capability-note">未勾选任何等级并保存，表示明确将该模型标记为“不支持可调思考”。“关闭”需与至少一个思考等级同时使用，表示不发送思考参数，不保证关闭模型自身的默认思考。</p>
        <div className="lbs-newapi-capability-editor-actions">{model.source === "manual" ? <button className="lbs-newapi-button" disabled={busy} onClick={onReset}>恢复自动识别</button> : null}<button className="lbs-newapi-button" disabled={busy} onClick={onCancel}>取消</button><button className="lbs-newapi-button primary" disabled={busy} onClick={() => onSave(selected)}>{busy ? "同步中…" : "保存并同步"}</button></div>
      </div>;
    }

    function NewApiConsole() {
      const [dashboard, setDashboard] = useState(null);
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState("");
      const [editor, setEditor] = useState(undefined);
      const [capabilityEditor, setCapabilityEditor] = useState(undefined);
      const [modelQuery, setModelQuery] = useState("");
      const [error, setError] = useState("");
      const [notice, setNotice] = useState("");
      const service = dashboard?.service || { quotaPerUnit: 500000 };
      const usage = dashboard?.usage;
      const percentage = useMemo(() => !usage?.totalQuota ? 0 : Math.max(0, Math.min(100, Math.round(usage.usedQuota / usage.totalQuota * 100))), [usage]);
      const refresh = async () => {
        setLoading(true); setError("");
        try { setDashboard(unwrap(await bridge().dashboard())); }
        catch (reason) { setError(messageOf(reason)); }
        finally { setLoading(false); }
      };
      useEffect(() => { void refresh(); }, []);
      const run = async (label, task, success) => {
        setBusy(label); setError(""); setNotice("");
        try { setDashboard(unwrap(await task())); setNotice(success); setEditor(undefined); setCapabilityEditor(undefined); }
        catch (reason) { setError(messageOf(reason)); }
        finally { setBusy(""); }
      };
      const save = (value, validationError) => {
        if (!value) { setError(validationError); return; }
        void run("save", () => value.id ? bridge().updateToken(value) : bridge().createToken(value), value.id ? "令牌设置已保存，模型路由已更新。" : "令牌已创建并注册到模型。 ");
      };
      const tokens = dashboard?.tokens || [];
      const modelCapabilities = dashboard?.modelCapabilities || [];
      const visibleCapabilities = modelCapabilities.filter((model) => !modelQuery.trim() || model.id.toLowerCase().includes(modelQuery.trim().toLowerCase()));
      const capabilitySources = dashboard?.capabilitySources || { upstream: 0, rule: 0, manual: 0, unknown: 0 };
      const modelDiscovery = dashboard?.modelDiscovery || { available: false, catalogModelCount: 0, declaredModelCount: 0 };
      return <section className="lbs-newapi-console">
        <header className="lbs-newapi-head"><div><div className="lbs-newapi-title">BOTCF 控制台</div><div className="lbs-newapi-sub">账户额度、API 令牌与 DSH 模型路由统一管理</div></div><div className="lbs-newapi-actions"><button className="lbs-newapi-button" disabled={loading || Boolean(busy)} onClick={() => void refresh()}><span className="lbs-newapi-refresh" data-busy={loading}>↻</span>{loading ? "刷新中" : "刷新"}</button><button className="lbs-newapi-button primary" disabled={Boolean(busy)} onClick={() => { setCapabilityEditor(undefined); setEditor(null); }}>＋ 新建令牌</button></div></header>
        {usage ? <div className="lbs-newapi-balance">
          <div className="lbs-newapi-ring" style={{ "--pct": `${percentage * 3.6}deg` }}><span className="lbs-newapi-ring-copy"><strong>{percentage}%</strong><span>账户已用</span></span></div>
          <div className="lbs-newapi-balance-main"><div className="lbs-newapi-balance-status"><i className="lbs-newapi-live" /><strong>账户额度已同步</strong><span>{usage.requestCount.toLocaleString("zh-CN")} 次请求</span></div><div className="lbs-newapi-progress" role="progressbar" aria-label="账户额度已使用比例" aria-valuemax="100" aria-valuemin="0" aria-valuenow={percentage}><i style={{ width: `${percentage}%` }} /></div><div className="lbs-newapi-amounts"><div className="lbs-newapi-amount"><span>总余额</span><strong>{currency(usage.totalQuota, service.quotaPerUnit)}</strong></div><div className="lbs-newapi-amount"><span>已使用</span><strong>{currency(usage.usedQuota, service.quotaPerUnit)}</strong></div><div className="lbs-newapi-amount"><span>剩余余额</span><strong>{currency(usage.remainingQuota, service.quotaPerUnit)}</strong></div></div></div>
        </div> : null}
        {dashboard ? <div className="lbs-newapi-sync"><div className="lbs-newapi-sync-copy"><strong>模型路由状态</strong><span>OpenAI 官方模型通过本机 Codex Responses 适配层请求 NewAPI，并使用稳定前缀缓存键；其余模型使用兼容协议。</span><div className="lbs-newapi-pills"><span className="lbs-newapi-pill">{dashboard.sync.registeredTokenCount} 个启用令牌</span><span className="lbs-newapi-pill">{dashboard.sync.registeredRouteCount} 条协议路由</span><span className="lbs-newapi-pill">{dashboard.sync.routeModelCount} 个路由模型</span><span className="lbs-newapi-pill">{dashboard.sync.uniqueModelCount} 个账号模型</span><span className="lbs-newapi-pill">{dashboard.sync.reasoningModelCount} 个模型支持思考等级</span></div></div><button className="lbs-newapi-button" disabled={Boolean(busy)} onClick={() => void run("sync", () => bridge().sync(), "全部启用令牌已重新同步到模型。")}>↻ 同步全部令牌</button></div> : null}
        {dashboard ? <div className="lbs-newapi-capability-section"><div className="lbs-newapi-capability-overview"><div className="lbs-newapi-capability-copy"><strong>模型思考能力</strong><span>优先读取 New API 模型接口声明；没有声明时按官方模型规则推导。手动设置始终具有最终优先级。</span></div><div className="lbs-newapi-capability-stats"><em className={`lbs-newapi-source ${modelDiscovery.available ? "upstream" : ""}`}>{modelDiscovery.available ? `模型接口 ${modelDiscovery.catalogModelCount} · 声明 ${modelDiscovery.declaredModelCount}` : "模型接口未返回"}</em><em className="lbs-newapi-source upstream">上游声明 {capabilitySources.upstream}</em><em className="lbs-newapi-source rule">官方规则 {capabilitySources.rule}</em><em className="lbs-newapi-source manual">手动覆盖 {capabilitySources.manual}</em><em className="lbs-newapi-source">未识别 {capabilitySources.unknown}</em></div></div><input aria-label="筛选模型思考能力" className="lbs-newapi-capability-search" onChange={(event) => setModelQuery(event.target.value)} placeholder="搜索模型名称…" value={modelQuery} />{capabilityEditor ? <CapabilityEditor busy={busy === `reasoning:${capabilityEditor.id}`} model={capabilityEditor} onCancel={() => setCapabilityEditor(undefined)} onReset={() => void run(`reasoning:${capabilityEditor.id}`, () => bridge().resetReasoningOverride(capabilityEditor.id), `“${capabilityEditor.id}”已恢复自动识别。`)} onSave={(efforts) => void run(`reasoning:${capabilityEditor.id}`, () => bridge().setReasoningOverride(capabilityEditor.id, efforts), `“${capabilityEditor.id}”的思考等级已保存并同步。`)} /> : null}<div className="lbs-newapi-capability-list">{visibleCapabilities.map((model) => <article className="lbs-newapi-capability" key={model.id}><div className="lbs-newapi-capability-model"><strong title={model.id}>{model.id}</strong><em className={`lbs-newapi-source ${model.source}`}>{sourceLabels[model.source] || model.source}</em></div><div className="lbs-newapi-efforts">{model.reasoning ? model.efforts.map((level) => <span className="lbs-newapi-effort" key={level}>{reasoningLabels[level] || level}</span>) : <span className="lbs-newapi-effort empty">{model.source === "unknown" ? "未获得思考能力" : "不支持可调思考"}</span>}</div><button className="lbs-newapi-button" disabled={Boolean(busy)} onClick={() => { setEditor(undefined); setCapabilityEditor(model); }}>设置</button></article>)}{!visibleCapabilities.length ? <div className="lbs-newapi-empty">没有匹配的模型</div> : null}</div></div> : null}
        {editor !== undefined ? <TokenEditor busy={busy === "save"} onCancel={() => setEditor(undefined)} onSave={save} service={service} token={editor || undefined} /> : null}
        <div className="lbs-newapi-token-section"><div className="lbs-newapi-section-head"><strong>API 令牌</strong><span>{tokens.filter((token) => token.status === 1).length} 个启用 · {tokens.length} 个总计</span></div>
          {tokens.length ? <div className="lbs-newapi-token-list">{tokens.map((token) => <article className="lbs-newapi-token" data-disabled={token.status !== 1} key={token.id}><div className="lbs-newapi-token-main"><span className="lbs-newapi-key">⌁</span><span className="lbs-newapi-token-copy"><span className="lbs-newapi-token-title"><strong>{token.name}</strong>{token.id === dashboard.selectedTokenId ? <em className="lbs-newapi-badge default">默认</em> : null}{token.registered ? <em className="lbs-newapi-badge synced">已注册到模型</em> : <em className="lbs-newapi-badge">{token.status === 1 ? "待同步" : "已停用"}</em>}</span><span className="lbs-newapi-token-meta">#{token.id} · {token.unlimitedQuota ? "使用账户余额" : `剩余 ${currency(token.remainQuota, service.quotaPerUnit)}`} · {expiry(token)}</span>{token.modelLimitsEnabled ? <span className="lbs-newapi-token-meta">模型白名单：{token.modelLimits || "未配置"}</span> : null}</span></div><div className="lbs-newapi-token-actions">{token.status === 1 && token.id !== dashboard.selectedTokenId ? <button className="lbs-newapi-button" disabled={Boolean(busy)} onClick={() => void run(`select:${token.id}`, () => bridge().selectToken(token.id), `“${token.name}”已设为默认模型令牌。`)}>设为默认</button> : null}<button className="lbs-newapi-button" disabled={Boolean(busy)} onClick={() => { setCapabilityEditor(undefined); setEditor(token); }}>编辑</button><button className="lbs-newapi-button" disabled={Boolean(busy)} onClick={() => void run(`toggle:${token.id}`, () => bridge().setTokenEnabled(token.id, token.status !== 1), token.status === 1 ? "令牌已停用并移除模型路由。" : "令牌已启用并注册到模型。")}>{token.status === 1 ? "停用" : "启用"}</button><button className="lbs-newapi-button danger" disabled={Boolean(busy)} onClick={() => window.confirm(`确定删除令牌“${token.name}”吗？`) && void run(`delete:${token.id}`, () => bridge().deleteToken(token.id), "令牌已删除，模型路由已清理。")}>删除</button></div></article>)}</div> : <div className="lbs-newapi-empty">{loading ? "正在读取 BOTCF 控制台…" : "当前账户没有 API 令牌"}</div>}
        </div>
        {error ? <div className="lbs-newapi-error" role="alert">{error}</div> : notice ? <div className="lbs-newapi-notice" role="status">{notice}</div> : null}
      </section>;
    }

    const inject = ["slots"];
    function apply(ctx) {
      ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: "laobos-newapi-console",
        order: 2,
        label: () => "BOTCF 控制台",
      }, NewApiConsole));
    }
    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
