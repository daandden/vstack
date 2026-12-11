export async function runCommand(cmd: string[], options: { timeout: number; cwd?: string; env?: Record<string, string> }) {
  try {
    const child = Bun.spawn(cmd, {
      cwd: options.cwd, env: options.env && { ...process.env, ...options.env },
      detached: true, stdout: "pipe", stderr: "pipe", stdin: "ignore",
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        // Git can leave a transport process holding its pipes open.
        if (process.platform === "win32") child.kill("SIGKILL");
        else process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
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
    }
  } catch (error) {
    return { code: 127, stdout: "", stderr: (error as Error).message, timedOut: false };
  }
}
