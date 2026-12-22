#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { Command } from "commander";

const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };

new Command("hermitcrab").description("Move your AI setup and memory from one AI to another.").version(version).parse();
