const active = new Set<Bun.Subprocess>();

function signalTree(child: Bun.Subprocess, signal: "SIGTERM" | "SIGKILL") {
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

function terminateChildren() {
  for (const child of active) signalTree(child, "SIGKILL");
  process.exit(143);
}

export async function runCommand(cmd: string[], options: { timeout: number; termGrace?: number; cwd?: string; env?: Record<string, string> }) {
  try {
    const child = Bun.spawn(cmd, {
      cwd: options.cwd, env: options.env && { ...process.env, ...options.env },
      detached: true, stdout: "pipe", stderr: "pipe", stdin: "ignore",
    });
    active.add(child);
    if (active.size === 1) process.on("SIGTERM", terminateChildren);
    let timedOut = false;
    let escalation: Promise<void> | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      if (options.termGrace && process.platform !== "win32") {
        // Give nested runners time to stop their detached probes before killing the outer group.
        signalTree(child, "SIGTERM");
        escalation = Bun.sleep(options.termGrace).then(() => signalTree(child, "SIGKILL"));
      } else {
        signalTree(child, "SIGKILL");
      }
    }, options.timeout);
    try {
      const [stdout, stderr, code] = await Promise.all([
        new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
      ]);
      return timedOut
        ? { code: 124, stdout: "", stderr: `${cmd[0]} did not finish within ${options.timeout} ms`, timedOut }
        : { code, stdout, stderr, timedOut };
    } finally {
      clearTimeout(timer);
      if (escalation) await escalation;
      active.delete(child);
      if (active.size === 0) process.off("SIGTERM", terminateChildren);
    }
  } catch (error) {
    return { code: 127, stdout: "", stderr: (error as Error).message, timedOut: false };
  }
}
