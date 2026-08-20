#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

const checks = [
  {
    label: "ripgrep ASAR 路径补丁",
    entry: require.resolve("@vscode/ripgrep"),
    pattern: /physicalAsarPath\(require\.resolve/u,
  },
  {
    label: "ssh2 Pageant ASAR 路径补丁",
    entry: path.join(path.dirname(require.resolve("ssh2")), "agent.js"),
    pattern: /const EXEPATH = physicalAsarPath\(/u,
  },
  {
    label: "Landlock ASAR 路径补丁",
    entry: require.resolve("@deepseek-ai/node-addon-landlock-run"),
    pattern: /return physicalAsarPath\(join\(/u,
  },
];

export async function verifyRuntimePatches() {
  for (const check of checks) {
    const source = await readFile(check.entry, "utf8");
    if (!check.pattern.test(source)) {
      throw new Error(`${check.label}未应用：${check.entry}`);
    }
  }
  return { patchCount: checks.length };
}

const isCommandLineEntry = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCommandLineEntry) {
  const result = await verifyRuntimePatches();
  console.log(`运行时补丁校验通过：${result.patchCount} 项。`);
}
