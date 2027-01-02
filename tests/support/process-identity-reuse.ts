import { mock } from "bun:test";
import * as fs from "node:fs";
import * as ffi from "bun:ffi";

const reusedPid = Number(process.env.VSTACK_FIXTURE_REUSE_PID);

if (process.platform === "linux") {
  const { readFileSync } = fs;
  mock.module("node:fs", () => ({
    ...fs,
    readFileSync(...args: Parameters<typeof readFileSync>) {
      const value = readFileSync(...args);
      if (args[0] !== `/proc/${reusedPid}/stat` || typeof value !== "string") return value;
      const suffix = value.lastIndexOf(")") + 2;
      const fields = value.slice(suffix).split(" ");
      fields[19] = String(BigInt(fields[19]) + 1n);
      return value.slice(0, suffix) + fields.join(" ");
    },
  }));
} else if (process.platform === "darwin") {
  const { dlopen } = ffi;
  mock.module("bun:ffi", () => ({
    ...ffi,
    dlopen(...args: Parameters<typeof dlopen>) {
      const library = dlopen(...args);
      const { proc_pidinfo } = library.symbols;
      if (!proc_pidinfo) return library;
      Reflect.set(library.symbols, "proc_pidinfo", (...params: Parameters<typeof proc_pidinfo>) => {
        const result = proc_pidinfo(...params);
        const buffer = (params as unknown[])[3];
        if (result === 136 && Buffer.isBuffer(buffer) && Number(params[0]) === reusedPid) {
          buffer.writeBigUInt64LE((buffer.readBigUInt64LE(128) + 1n) % 1_000_000n, 128);
        }
        return result;
      });
      return library;
    },
  }));
}
