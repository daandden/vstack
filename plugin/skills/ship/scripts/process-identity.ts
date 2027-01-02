import { readFileSync } from "node:fs";

type Identity = { started: string; zombie: boolean };

const darwinFfi = process.platform === "darwin" ? await import("bun:ffi").catch(() => undefined) : undefined;
const DARWIN_ESRCH = 3;
const PROC_PIDTBSDINFO = 3;
const PROC_BSDINFO_SIZE = 136;
const SZOMB = 5;

function openDarwinProcessInfo() {
  if (!darwinFfi) throw new Error("Darwin process probes are unavailable");
  const { dlopen, toBuffer } = darwinFfi;
  const kernel = dlopen("/usr/lib/libSystem.B.dylib", {
    __error: { args: [], returns: "ptr" },
    kill: { args: ["i32", "i32"], returns: "i32" },
  });
  const errno = kernel.symbols.__error();
  if (errno === null) throw new Error("Darwin native errno is unreadable");
  return {
    kernel,
    lib: dlopen("/usr/lib/libproc.dylib", {
      proc_pidinfo: { args: ["i32", "i32", "u64", "ptr", "i32"], returns: "i32" },
    }),
    buffer: Buffer.alloc(PROC_BSDINFO_SIZE),
    errno: toBuffer(errno, 0, 4),
  };
}

let darwinProcessInfo: ReturnType<typeof openDarwinProcessInfo> | undefined;

function linuxProcessIdentity(pid: number): Identity | undefined {
  let stat: string;
  try { stat = readFileSync(`/proc/${pid}/stat`, "utf8"); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ESRCH") return;
    throw error;
  }
  // The comm field can contain spaces or parentheses. The state follows its final ")".
  const end = stat.lastIndexOf(")");
  const fields = stat.slice(end + 2).split(" ", 20);
  if (end < 0 || fields[0]?.length !== 1 || !/^\d+$/.test(fields[19] ?? "")) {
    throw new Error(`Unreadable process identity for PID ${pid}`);
  }
  return { zombie: fields[0] === "Z", started: fields[19] };
}

function darwinLookupMeansNotRunning(pid: number, code: number, errno: Buffer): boolean {
  if (code !== DARWIN_ESRCH) return false;
  // proc_pidinfo omits zombies. Signal 0 succeeds for a zombie without delivering a signal.
  errno.writeInt32LE(0);
  const result = darwinProcessInfo!.kernel.symbols.kill(pid, 0);
  const killError = errno.readInt32LE();
  return result === 0 || (result === -1 && killError === DARWIN_ESRCH);
}

function darwinProcessIdentity(pid: number): Identity | undefined {
  const { lib, buffer, errno } = darwinProcessInfo ??= openDarwinProcessInfo();
  errno.writeInt32LE(0);
  const bytes = lib.symbols.proc_pidinfo(pid, PROC_PIDTBSDINFO, 0n, buffer, buffer.length);
  const code = errno.readInt32LE();
  if (bytes !== buffer.length) {
    if (darwinLookupMeansNotRunning(pid, code, errno)) return;
    throw new Error(`Unreadable process identity for PID ${pid}`);
  }
  const sec = buffer.readBigUInt64LE(120);
  const usec = buffer.readBigUInt64LE(128);
  if (buffer.readUInt32LE(12) !== pid || usec > 999_999n) throw new Error(`Invalid process identity for PID ${pid}`);
  return {
    zombie: buffer.readUInt32LE(4) === SZOMB,
    started: `${sec}.${String(usec).padStart(6, "0")}`,
  };
}

export function processIdentity(pid: number): Identity | undefined {
  if (process.platform === "linux") return linuxProcessIdentity(pid);
  if (process.platform === "darwin") return darwinProcessIdentity(pid);
}
