import path from "node:path";

// Keep this DSH + NewAPI edition isolated from the BOTCF platform desktop app
// and from every previous legacy data directory.
export const LAOBOS_USER_DATA_DIRECTORY = "botcf-dsh-agent";

export function resolveLaobosUserDataPath(appDataRoot, override = "") {
  const requested = typeof override === "string" ? override.trim() : "";
  return requested
    ? path.resolve(requested)
    : path.resolve(appDataRoot, LAOBOS_USER_DATA_DIRECTORY);
}

export function resolveLaobosSessionDataPath(userDataRoot) {
  return path.join(path.resolve(userDataRoot), "session");
}

export function resolveLaobosDshHome(userDataRoot, override = "") {
  const requested = typeof override === "string" ? override.trim() : "";
  return requested
    ? path.resolve(requested)
    : path.join(path.resolve(userDataRoot), "dsh");
}
