import { mock } from "bun:test";
import * as fs from "node:fs";
import { dirname } from "node:path";

const fault = process.env.CLEAN_FAULT;
const path = process.env.CLEAN_FAULT_PATH;
let leaseScans = 0;
let mentioned = false;
function appendLateMention() {
  if (mentioned) return;
  const archive = process.env.CLEAN_LATE_ARCHIVE!;
  const { atime, mtime } = lstatSync(archive);
  appendFileSync(archive, `${JSON.stringify({ type: "message", text: process.env.CLEAN_LATE_PATH })}\n`);
  fs.utimesSync(archive, atime, mtime);
  mentioned = true;
}

function beforeLeaseScan() {
  if (fault === "lease" || (fault === "fresh-lease" && ++leaseScans >= 2)) {
    throw new Error("Injected lease scan failure");
  }
  if (fault === "late-lease-mention" || (fault === "pause-reread" && ++leaseScans === 2)) appendLateMention();
}

const spawnSync = Bun.spawnSync;
Bun.spawnSync = ((...args: Parameters<typeof spawnSync>) => {
  if (Array.isArray(args[0]) && args[0][0] === "omp") beforeLeaseScan();
  if (fault === "kill-worktree" && Array.isArray(args[0]) && args[0][0] === "git" &&
    args[0][2] === "worktree" && args[0][3] === "remove" && args[0].at(-1) === path) {
    process.kill(process.pid, "SIGKILL");
  }
  return Reflect.apply(spawnSync, Bun, args);
}) as typeof spawnSync;
const { appendFileSync, existsSync, lstatSync, openSync, readdirSync, unlinkSync } = fs;

function pause(message: string) {
  process.stderr.write(`${message}\n`);
  const deadline = Date.now() + 10_000;
  while (!existsSync(process.env.CLEAN_RELEASE!)) {
    if (Date.now() >= deadline) throw new Error(`Timed out after: ${message}`);
    Bun.sleepSync(5);
  }
}
mock.module("node:fs", () => ({
  ...fs,
  lstatSync: (...args: Parameters<typeof lstatSync>) => {
    if (fault === "measure" && args[0] === path) throw new Error("Injected unreadable child");
    if (fault === "interrupt-measure" && args[0] === path) process.kill(process.pid, "SIGKILL");
    return Reflect.apply(lstatSync, fs, args);
  },
  openSync: (...args: Parameters<typeof openSync>) => {
    if (fault === "archive-read" && args[0] === path) appendFileSync(`${path}.opens`, "opened\n");
    if (fault === "late-archive-mention" && args[0] === path) appendLateMention();
    if (fault === "pause-archive" && args[0] === path) pause("Scratch archive read paused");
    if (fault === "pause-reread" && args[0] === path && mentioned) pause("Archive reread paused");
    return Reflect.apply(openSync, fs, args);
  },
  readdirSync: (...args: Parameters<typeof readdirSync>) => {
    if (fault === "inventory" && args[0] === path) throw new Error("Injected unreadable Scratch folder");
    const entries = Reflect.apply(readdirSync, fs, args);
    if ((fault === "late-archive-mention" || fault === "pause-archive") && args[0] === dirname(path!)) {
      entries.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    }
    return entries;
  },
  unlinkSync: (...args: Parameters<typeof unlinkSync>) => {
    if (args[0] === path) {
      if (fault === "remove") throw new Error("Injected removal failure");
      if (fault === "interrupt") process.kill(process.pid, "SIGKILL");
      if (fault === "pause-remove") pause("Scratch removal paused");
    }
    return Reflect.apply(unlinkSync, fs, args);
  },
}));
