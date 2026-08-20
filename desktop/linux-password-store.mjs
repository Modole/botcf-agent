import { execFileSync } from "node:child_process";

const SERVICE_BACKENDS = Object.freeze([
  Object.freeze({ backend: "kwallet6", service: "org.kde.kwalletd6" }),
  Object.freeze({ backend: "kwallet5", service: "org.kde.kwalletd5" }),
  Object.freeze({ backend: "kwallet", service: "org.kde.kwalletd" }),
  Object.freeze({ backend: "gnome-libsecret", service: "org.freedesktop.secrets" }),
]);

function desktopValues(env) {
  return [
    env.XDG_CURRENT_DESKTOP,
    env.XDG_SESSION_DESKTOP,
    env.DESKTOP_SESSION,
  ]
    .filter((value) => typeof value === "string")
    .flatMap((value) => value.split(/[:;,]/u))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

function defaultServiceProbe(service, env = process.env) {
  if (!env.DBUS_SESSION_BUS_ADDRESS) return false;
  try {
    execFileSync("busctl", ["--user", "status", service], {
      stdio: "ignore",
      timeout: 1_200,
    });
    return true;
  } catch {
    return false;
  }
}

function kdeBackends(env, values) {
  const version = String(env.KDE_SESSION_VERSION || "").trim();
  if (version === "6" || values.some((value) => value === "kde6" || value === "plasma6")) {
    return ["kwallet6", "kwallet5", "kwallet"];
  }
  if (version === "5" || values.some((value) => value === "kde5" || value === "plasma5")) {
    return ["kwallet5", "kwallet6", "kwallet"];
  }
  return ["kwallet6", "kwallet5", "kwallet"];
}

function serviceForBackend(backend) {
  return SERVICE_BACKENDS.find((entry) => entry.backend === backend)?.service;
}

/**
 * Select a usable Chromium password-store backend before Electron emits ready.
 * An empty result intentionally leaves Electron's own platform heuristic intact.
 */
export function detectLinuxPasswordStore({
  env = process.env,
  probeService = defaultServiceProbe,
} = {}) {
  const probe = probeService === defaultServiceProbe
    ? (service) => defaultServiceProbe(service, env)
    : probeService;
  const values = desktopValues(env);
  const isKde = values.some((value) => value === "kde" || value.startsWith("plasma")) ||
    /^(1|true|yes)$/iu.test(String(env.KDE_FULL_SESSION || "")) ||
    Boolean(env.KDE_SESSION_VERSION);

  if (isKde) {
    for (const backend of kdeBackends(env, values)) {
      const service = serviceForBackend(backend);
      if (service && probe(service)) return backend;
    }
  }

  const secretService = serviceForBackend("gnome-libsecret");
  if (secretService && probe(secretService)) return "gnome-libsecret";

  if (!isKde) {
    for (const backend of ["kwallet6", "kwallet5", "kwallet"]) {
      const service = serviceForBackend(backend);
      if (service && probe(service)) return backend;
    }
  }

  return "";
}
