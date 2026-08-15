import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
  LAOBOS_USER_DATA_DIRECTORY,
  resolveLaobosDshHome,
  resolveLaobosSessionDataPath,
  resolveLaobosUserDataPath,
} from "../desktop/user-data.mjs";

test("desktop data is isolated from legacy and BOTCF platform paths", () => {
  const appData = path.resolve("/tmp/application-data");
  const userData = resolveLaobosUserDataPath(appData);

  assert.equal(
    userData,
    path.join(appData, LAOBOS_USER_DATA_DIRECTORY),
  );
  assert.notEqual(userData, path.join(appData, "劳博士"));
  assert.notEqual(userData, path.join(appData, "BOTCF", "desktop"));
  assert.notEqual(userData, path.join(appData, "BOTCF平台"));
  assert.equal(LAOBOS_USER_DATA_DIRECTORY, "botcf-dsh-agent");
  assert.equal(
    resolveLaobosSessionDataPath(userData),
    path.join(userData, "session"),
  );
  assert.equal(resolveLaobosDshHome(userData), path.join(userData, "dsh"));
});

test("explicit user and DSH data overrides are resolved independently", () => {
  assert.equal(
    resolveLaobosUserDataPath("/ignored", "./custom-user-data"),
    path.resolve("./custom-user-data"),
  );
  assert.equal(
    resolveLaobosDshHome("/ignored", "./custom-dsh-home"),
    path.resolve("./custom-dsh-home"),
  );
});
