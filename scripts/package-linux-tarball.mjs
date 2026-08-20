#!/usr/bin/env node

import { chmod, cp, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const packageJson = JSON.parse(
  await readFile(path.join(projectRoot, "package.json"), "utf8"),
);

function parseArgs(arguments_) {
  let arch = process.arch === "arm64" ? "arm64" : "x64";
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === "--arch") {
      arch = arguments_[index + 1] || "";
      index += 1;
    } else if (argument === "--x64") {
      arch = "x64";
    } else if (argument === "--arm64") {
      arch = "arm64";
    } else if (argument === "--help" || argument === "-h") {
      console.log("用法：node scripts/package-linux-tarball.mjs [--x64|--arm64]");
      process.exit(0);
    } else {
      throw new Error(`未知参数：${argument}`);
    }
  }
  if (!["x64", "arm64"].includes(arch)) {
    throw new Error(`不支持的 Linux 架构：${arch}。当前只提供 x64 和 arm64。`);
  }
  return { arch };
}

function run(command, arguments_, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, arguments_, {
      cwd: projectRoot,
      stdio: "inherit",
      ...options,
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(
          `${path.basename(command)} 失败（code=${String(code)}, signal=${String(signal)}）`,
        ));
      }
    });
  });
}

async function findLinuxUnpacked(outputDirectory, arch) {
  const preferredNames = [
    arch === "x64" ? "linux-unpacked" : "linux-arm64-unpacked",
    `linux-${arch}-unpacked`,
  ];
  for (const name of preferredNames) {
    const candidate = path.join(outputDirectory, name);
    const info = await stat(candidate).catch(() => undefined);
    if (info?.isDirectory()) return candidate;
  }

  const entries = await readdir(outputDirectory, { withFileTypes: true });
  const candidates = entries
    .filter((entry) => entry.isDirectory() && /^linux(?:-[a-z0-9]+)?-unpacked$/u.test(entry.name))
    .map((entry) => path.join(outputDirectory, entry.name));
  if (candidates.length === 1) return candidates[0];
  throw new Error(`无法定位 Linux 未压缩应用目录：${outputDirectory}`);
}

async function main() {
  if (process.platform !== "linux") {
    throw new Error("Linux tar.gz 产物必须在 Linux 构建机上生成，以确保原生依赖和 Electron ABI 正确。");
  }

  const { arch } = parseArgs(process.argv.slice(2));
  const hostArch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "x64" : process.arch;
  if (arch !== hostArch) {
    throw new Error(
      `Linux tar.gz 必须在目标架构原生构建机上生成：请求 ${arch}，当前 ${hostArch}。`,
    );
  }
  const electronBuilder = path.join(
    projectRoot,
    "node_modules",
    ".bin",
    "electron-builder",
  );
  const outputDirectory = path.join(projectRoot, "out", "installers");
  const stagingDirectory = path.join(projectRoot, "out", "linux-tarball");
  const packageName = `botcf-agent-${packageJson.version}-linux-${arch}`;
  const packageDirectory = path.join(stagingDirectory, packageName);
  const appDirectory = path.join(packageDirectory, "app");
  const archivePath = path.join(outputDirectory, `${packageName}.tar.gz`);

  await run(electronBuilder, ["--linux", "dir", `--${arch}`, "--publish", "never"]);

  const unpackedDirectory = await findLinuxUnpacked(outputDirectory, arch);
  const appExecutable = path.join(unpackedDirectory, "botcf-agent");
  const appAsar = path.join(unpackedDirectory, "resources", "app.asar");
  const resourcesDirectory = path.join(unpackedDirectory, "resources");
  await run(process.execPath, [
    path.join(projectRoot, "scripts", "verify-packaged-runtime.mjs"),
    appAsar,
  ]);
  await run(process.execPath, [
    path.join(projectRoot, "scripts", "verify-desktop-resources.mjs"),
    resourcesDirectory,
  ]);
  await run(process.execPath, [
    path.join(projectRoot, "scripts", "verify-packaged-executables.mjs"),
    appExecutable,
    appAsar,
  ]);

  await rm(stagingDirectory, { recursive: true, force: true });
  await mkdir(packageDirectory, { recursive: true });
  await cp(unpackedDirectory, appDirectory, { recursive: true, force: true });
  await cp(
    path.join(projectRoot, "scripts", "install-linux-tarball.sh"),
    path.join(packageDirectory, "install.sh"),
  );
  await chmod(path.join(packageDirectory, "install.sh"), 0o755);
  await cp(
    path.join(projectRoot, "scripts", "uninstall-linux-tarball.sh"),
    path.join(packageDirectory, "uninstall.sh"),
  );
  await chmod(path.join(packageDirectory, "uninstall.sh"), 0o755);
  await rm(archivePath, { force: true });
  await mkdir(outputDirectory, { recursive: true });
  await run("tar", [
    "-czf",
    archivePath,
    "-C",
    stagingDirectory,
    packageName,
  ]);

  console.log(`Linux ${arch} tar.gz 已生成：${path.relative(projectRoot, archivePath)}`);
  console.log(`解压后运行：cd ${packageName} && ./install.sh`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
