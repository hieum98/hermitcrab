import { defineConfig } from "tsdown";

// One output file per source file, so the converter's worker keeps a path of its own.
export default defineConfig({
  entry: ["src/**/*.ts"],
  format: "esm",
  platform: "node",
  target: "node24",
  unbundle: true,
  dts: true,
  fixedExtension: false,
  clean: true,
});
