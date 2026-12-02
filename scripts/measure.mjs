#!/usr/bin/env node
// Measures the release app. Usage:
//   node scripts/measure.mjs startup [runs=10] [--no-build]
//   node scripts/measure.mjs bench [--no-build]
// Builds a measurement build (VITE_POLYSHIM_MEASURE=<mode>), launches the app,
// and reads the single line it prints before quitting (see src/measure,
// src-tauri/src/measure.rs). Rebuild normally afterwards (`pnpm tauri build`)
// before shipping: the measurement build replaces the release bundle.

import { execSync, spawn } from "node:child_process";

const BIN = "src-tauri/target/release/bundle/macos/Polyshim.app/Contents/MacOS/Polyshim";
const args = process.argv.slice(2);
const mode = args[0];
const runs = Number(args.find((a) => /^\d+$/.test(a)) ?? 10);

if (mode !== "startup" && mode !== "bench") {
  console.error("usage: node scripts/measure.mjs startup [runs] [--no-build] | bench [--no-build]");
  process.exit(1);
}

if (!args.includes("--no-build")) {
  execSync("pnpm tauri build --bundles app", {
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, VITE_POLYSHIM_MEASURE: mode },
  });
}

/** Launches the app once; resolves with the launch time and its report. */
function launch() {
  return new Promise((resolve, reject) => {
    const launchedAt = Date.now();
    const child = spawn(BIN, { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("timed out waiting for the app's report"));
    }, 300_000);
    child.stdout.on("data", (d) => (out += d));
    child.on("exit", () => {
      clearTimeout(timer);
      const line = out.split("\n").find((l) => l.startsWith("POLYSHIM_MEASURE "));
      if (!line) return reject(new Error(`no report in output:\n${out}`));
      resolve({ launchedAt, report: JSON.parse(line.slice("POLYSHIM_MEASURE ".length)) });
    });
  });
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ms = (x) => `${Math.round(x)} ms`.padStart(8);

if (mode === "startup") {
  const PHASES = [
    ["Rust run() starts", (r) => r.runStart],
    ["Tauri setup done", (r) => r.setupDone],
    ["JS starts", (r) => r.frontend.marks.jsStart],
    ["Shell painted", (r) => r.frontend.marks.shellPaint],
    ["Tool load started", (r) => r.frontend.marks.toolLoadStarted],
    ["Tool rendered", (r) => r.frontend.marks.toolCommitted],
    ["First tool painted", (r) => r.frontend.marks.toolReady],
  ];
  const samples = [];
  for (let i = 0; i < runs; i++) samples.push(await launch());
  const at = (sample, get) => get(sample.report) - sample.launchedAt;

  console.log(`Startup, ms after launch (${runs} runs; "first" is the first launch after build)`);
  console.log(`${"phase".padEnd(20)}   first   median      min      max`);
  for (const [name, get] of PHASES.filter(([, get]) => get(samples[0].report) !== undefined)) {
    const rest = samples.slice(1).map((s) => at(s, get));
    console.log(
      `${name.padEnd(20)} ${ms(at(samples[0], get))} ${ms(median(rest))} ${ms(Math.min(...rest))} ${ms(Math.max(...rest))}`,
    );
  }

  const last = samples.at(-1);
  console.log("\nFiles loaded in the last run (ms after launch):");
  for (const r of last.report.frontend.resources ?? []) {
    console.log(`${r.name.padEnd(36)} ${ms(r.start - last.launchedAt)} → ${ms(r.end - last.launchedAt)}`);
  }
} else {
  const { report } = await launch();
  const mb = (b) => `${(b / 1024 / 1024).toFixed(1)} MB`;
  console.log("Large JSON in the app (ms, median of 3)");
  console.log("input      output     format  sortKeys  editor   tree");
  for (const r of report.frontend.bench) {
    console.log(
      `${mb(r.inputBytes).padEnd(10)} ${mb(r.outputBytes).padEnd(9)} ${String(r.formatMs).padStart(7)} ${String(r.sortKeysMs).padStart(9)} ${String(r.editorRenderMs).padStart(7)} ${String(r.treeRenderMs).padStart(6)}`,
    );
  }
}
