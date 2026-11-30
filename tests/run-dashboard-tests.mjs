import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const output = mkdtempSync(join(tmpdir(), "zeno-dashboard-tests-"));
try {
  const config = join(output, "tsconfig.json");
  writeFileSync(config, JSON.stringify({
    extends: resolve("tsconfig.json"),
    compilerOptions: { noEmit: false, incremental: false, target: "ES2022", module: "commonjs", moduleResolution: "node", jsx: "react-jsx", rootDir: resolve("."), outDir: output },
    files: [resolve("components/dashboard/provider.tsx")], include: [], exclude: [],
  }));
  const compilation = spawnSync(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "--project", config], { stdio: "inherit" });
  if (compilation.status !== 0) process.exitCode = compilation.status ?? 1;
  else {
    writeFileSync(join(output, "package.json"), '{"type":"commonjs"}');
    mkdirSync(join(output, "node_modules", "@"), { recursive: true });
    symlinkSync(join(output, "lib"), join(output, "node_modules", "@", "lib"), "dir");
    symlinkSync(resolve("node_modules/react"), join(output, "node_modules", "react"), "dir");
    const execution = spawnSync(process.execPath, ["--test", "tests/dashboard.test.mjs", "tests/dashboard-hydration.test.mjs"], { stdio: "inherit", env: { ...process.env, ZENO_TEST_MODULE_DIR: join(output, "lib", "dashboard"), ZENO_TEST_PROVIDER_FILE: join(output, "components", "dashboard", "provider.js") } });
    process.exitCode = execution.status ?? 1;
  }
} finally { rmSync(output, { recursive: true, force: true }); }
