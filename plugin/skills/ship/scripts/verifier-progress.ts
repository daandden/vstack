import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";

const script = `${import.meta.dir}/verifier-journal.ts`;
type Binding = { ledger: string; attempt: string; verifier: string; evidence: string };
type Request = Record<string, unknown>;
type FormData = Record<string, string | number | string[]>;
type Reply = { ok: boolean; code?: string; error?: string; answer?: { value: string | boolean | FormData } | null };
type Dialog = {
  method: "select" | "confirm" | "input" | "editor" | "form";
  id: string; title?: string; options?: string[]; message?: string; html?: string;
};

type Response = { value: string } | { confirmed: boolean } | { data: FormData } | { cancelled: true };

export function readVerifierBinding(path: string): Binding {
  const value = JSON.parse(readFileSync(path, "utf8")) as Partial<Binding>;
  if (!value.ledger || !isAbsolute(value.ledger) || !value.evidence || !isAbsolute(value.evidence) || !value.attempt || !value.verifier) {
    throw new Error("Use the attempt's recorded Verifier binding.");
  }
  return { ledger: value.ledger, attempt: value.attempt, verifier: value.verifier, evidence: value.evidence };
}

function call(binding: Binding, action: string, fields: Request): Reply {
  const { ledger, evidence: attempt_evidence, ...identity } = binding;
  const child = Bun.spawnSync(["bun", script, action, ledger, JSON.stringify({ ...fields, ...identity, attempt_evidence })], {
    stdout: "pipe", stderr: "pipe", timeout: 8_000,
  });
  if (!child.stdout.length) throw new Error(`Journal ${action} did not respond: ${child.stderr.toString().trim()}`);
  return JSON.parse(child.stdout.toString());
}

function requireOk(action: string, reply: Reply) {
  if (!reply.ok) throw new Error(`Journal ${action} refused: ${reply.code}: ${reply.error}`);
}

export function trackVerifier(binding: Binding, onHeartbeatError: (error: unknown) => void) {
  const kernel_pid = process.pid;
  const append = (fields: Request) => requireOk("append", call(binding, "append", fields));
  append({ type: "start", kernel_pid });
  const timer = setInterval(() => {
    try { append({ type: "heartbeat", kernel_pid }); }
    catch (error) { clearInterval(timer); onHeartbeatError(error); }
  }, 15_000);
  timer.unref();
  return {
    append,
    complete() {
      clearInterval(timer);
      append({ type: "complete" });
    },
    stopHeartbeat() { clearInterval(timer); },
  };
}

export async function waitForVerifierForm(binding: Binding, dialog: Dialog, ttl_ms: number, signal: AbortSignal): Promise<Response> {
  if (signal.aborted) return { cancelled: true };
  const { id: form, ...question } = dialog;
  const { method, options } = question;
  requireOk("pending-form", call(binding, "append", { type: "pending-form", form, question, ttl_ms }));
  let closed = false;
  const end = performance.now() + ttl_ms;
  try {
    while (!signal.aborted && performance.now() < end) {
      const receipt = call(binding, "take", { form });
      if (receipt.code === "form-closed" || receipt.code === "not-verifier") {
        closed = true;
        return { cancelled: true };
      }
      requireOk("take", receipt);
      if (receipt.answer) {
        closed = true;
        const { value } = receipt.answer;
        if (method === "confirm" && typeof value === "boolean") return { confirmed: value };
        if (method === "form" && value !== null && typeof value === "object") return { data: value };
        if (method !== "form" && method !== "confirm" && typeof value === "string" && (method !== "select" || options?.includes(value))) {
          return { value };
        }
        throw new Error("The recorded answer does not match the waiting controller's form.");
      }
      await Bun.sleep(Math.min(250, end - performance.now()));
    }
    return { cancelled: true };
  } finally {
    if (!closed) {
      const receipt = call(binding, "close", { form });
      if (receipt.code !== "form-closed" && receipt.code !== "not-verifier") requireOk("close", receipt);
    }
  }
}
