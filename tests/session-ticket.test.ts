import { beforeEach, describe, expect, test } from "bun:test";
import { fakeHost, type FakeHostOptions } from "./support/extension-host.ts";
import { tiny, tinyReplies } from "./support/extension-mocks.ts";

const ICON = "🔧";
const OMP_TITLE = `${ICON} TICKET: Prefix session title with ticket number`;
const TINY = { provider: "fake", id: "tiny" };

/** The prompt omp sends when the user types `/skill:<name> <args>`. */
const typed = (name: string, args?: string) =>
  `[IMPORTANT: User invoked the "${name}" skill; follow its instructions. Full skill below.]\n\n# ${name}\n\nSee ADR 0043 and step 6b.\n\n---\n\n[Skill directory: /skills/${name}]${args === undefined ? "" : `\nUser: ${args}`}`;

const message = (role: "user" | "assistant", text: string) => ({ type: "message", message: { role, content: [{ type: "text", text }] } });

async function settle() {
  await new Promise<void>(resolve => setImmediate(resolve));
}

function host(options: FakeHostOptions = {}) {
  return fakeHost({ tinyModel: TINY, apiKey: "key", ...options });
}

async function start(h: ReturnType<typeof fakeHost>, prompt: string) {
  await h.emit("before_agent_start", { prompt });
  await settle();
}

beforeEach(() => tinyReplies("721"));

describe("the ticket id in the session title", () => {
  test("the first title can arrive after the build returns to idle", async () => {
    const h = host();
    await start(h, typed("implement", "721"));
    expect(h.title).toBeUndefined();
    await h.emit("agent_end");
    h.setTitle(OMP_TITLE);
    await settle();
    expect(h.title).toBe(`${ICON} 721: Prefix session title with ticket number`);
  });

  test("a title that already exists gets the id as soon as the lookup answers", async () => {
    const h = host({ title: OMP_TITLE });
    await start(h, typed("implement-spec", "spec #721, please"));
    expect(h.title).toBe(`${ICON} 721: Prefix session title with ticket number`);
    expect(h.renames).toHaveLength(1);
  });

  test("the run starts without waiting for the lookup", async () => {
    tinyReplies(() => new Promise<string>(() => {}));
    const h = host({ title: OMP_TITLE });
    await h.emit("before_agent_start", { prompt: typed("implement", "721") });
    expect(h.title).toBe(OMP_TITLE);
    expect(tiny.calls).toHaveLength(1);
  });

  test("an id named earlier in the session is found", async () => {
    tinyReplies("730");
    const h = host({ title: OMP_TITLE, entries: [message("assistant", "Published the spec as https://github.com/o/r/issues/730.")] });
    await start(h, typed("implement", "the spec we just published"));
    expect(h.title).toBe(`${ICON} 730: Prefix session title with ticket number`);
  });

  test("the lookup uses saved ticket ids without sending the publisher's other fields", async () => {
    tinyReplies("730");
    const receipt = JSON.stringify({ status: "complete", record: "/private/path", tickets: { first: { id: "730", verified: true } } });
    const h = host({
      title: OMP_TITLE,
      entries: [{ type: "message", message: { role: "toolResult", toolName: "bash", isError: false, content: [{ type: "text", text: receipt }] } }],
    });
    await start(h, typed("implement", "the ticket we just filed"));
    expect(h.title).toBe(`${ICON} 730: Prefix session title with ticket number`);
    expect(JSON.stringify(tiny.calls[0]?.context)).not.toContain("/private/path");
  });

  test("the tiny lookup does not receive a credential from earlier chat", async () => {
    const credential = "ghp_" + "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    const h = host({ title: OMP_TITLE, entries: [message("user", `My example: ${credential}`)] });
    await start(h, typed("implement", "721"));
    expect(h.title).toBe(`${ICON} 721: Prefix session title with ticket number`);
    expect(JSON.stringify(tiny.calls[0]?.context)).not.toContain(credential);
  });

  test("a prior typed skill can supply an id, but text from its skill body cannot", async () => {
    const content = typed("to-spec", "published spec #730");
    const h = host({
      title: OMP_TITLE,
      entries: [{ type: "custom_message", customType: "skill-prompt", attribution: "user", display: true, content }],
    });
    tinyReplies("0043");
    await start(h, typed("implement-spec", "the spec from before"));
    expect(h.title).toBe(OMP_TITLE);
    tinyReplies("730");
    await start(h, typed("implement-spec", "the spec from before"));
    expect(h.title).toBe(`${ICON} 730: Prefix session title with ticket number`);
  });

  test("clipping context never manufactures a shorter ticket id", async () => {
    tinyReplies("721");
    const h = host({ title: OMP_TITLE, entries: [message("user", `The ticket is 9721 ${"x".repeat(7996)}`)] });
    await start(h, typed("implement", "the ticket above"));
    expect(h.title).toBe(OMP_TITLE);
  });

  test("an id that is not written in the typed command or conversation never reaches the title", async () => {
    for (const reply of ["999", "12", "NONE", "", "implement"]) {
      tinyReplies(reply);
      const h = host({ title: OMP_TITLE });
      await start(h, typed("implement", "ticket 712"));
      expect(h.title).toBe(OMP_TITLE);
    }
  });

  test("a leading # in the reply is dropped", async () => {
    tinyReplies("#721");
    const h = host({ title: OMP_TITLE });
    await start(h, typed("implement", "#721"));
    expect(h.title).toBe(`${ICON} 721: Prefix session title with ticket number`);
  });

  test("a keyed id goes in the code slot as written", async () => {
    tinyReplies("PROJ-123");
    const h = host({ title: OMP_TITLE });
    await start(h, typed("implement", "PROJ-123"));
    expect(h.title).toBe(`${ICON} PROJ-123: Prefix session title with ticket number`);
  });

  test("local tracker keys can be longer than 32 characters and need not have digits", async () => {
    const key = "foundation-for-the-session-title-ticket-implementation";
    tinyReplies(key);
    const h = host({ title: OMP_TITLE });
    await start(h, typed("implement", key));
    expect(h.title).toBe(`${ICON} ${key}: Prefix session title with ticket number`);
  });

  test("an auto title that already matches still becomes a user rename", async () => {
    const title = `${ICON} 721: Prefix session title with ticket number`;
    const h = host({ title });
    await start(h, typed("implement", "721"));
    expect(h.renames).toEqual([title]);
  });

  test("a title without omp's icon and code gets the id in front", async () => {
    const h = host({ title: "My own title" });
    await start(h, typed("implement", "721"));
    expect(h.title).toBe("721: My own title");
  });

  test("a later build start swaps the id vstack wrote, never stacking ids", async () => {
    const h = host({ title: "My own title" });
    await start(h, typed("implement", "721"));
    tinyReplies("722");
    await start(h, typed("implement", "722"));
    expect(h.title).toBe("722: My own title");

    tinyReplies("PROJ-1");
    const keyed = host({ title: OMP_TITLE });
    await start(keyed, typed("implement", "PROJ-1"));
    tinyReplies("PROJ-2");
    await start(keyed, typed("implement", "PROJ-2"));
    expect(keyed.title).toBe(`${ICON} PROJ-2: Prefix session title with ticket number`);
  });

  test("a manual rename that starts with a prior id keeps its full wording", async () => {
    const h = host({ title: "My title" });
    await start(h, typed("implement", "721"));
    h.setTitle("721: Retrospective");
    tinyReplies("722");
    await start(h, typed("implement", "722"));
    expect(h.title).toBe("722: 721: Retrospective");
  });

  test("a new build can replace the title while the last title write is still flushing", async () => {
    const flushed = Promise.withResolvers<void>();
    const h = host({ title: OMP_TITLE });
    const set = h.pi.setSessionName;
    h.pi.setSessionName = async (name: string) => { await set(name); await flushed.promise; };
    tinyReplies("PROJ-1");
    await start(h, typed("implement", "PROJ-1"));
    tinyReplies("PROJ-2");
    await start(h, typed("implement", "PROJ-2"));
    flushed.resolve();
    expect(h.title).toBe(`${ICON} PROJ-2: Prefix session title with ticket number`);
  });

  test("other skills, prompts without a typed skill, and subagents leave the title and call no model", async () => {
    for (const [options, prompt] of [
      [{}, typed("grill-with-docs", "721")],
      [{}, "Please implement 721"],
      [{ agent: { kind: "sub", id: "Child", name: "vstack-worker", depth: 1, parentId: "Main" } }, typed("implement", "721")],
    ] as const) {
      tinyReplies("721");
      const h = host({ title: OMP_TITLE, ...options });
      await start(h, prompt);
      await h.emit("turn_end");
      expect(h.title).toBe(OMP_TITLE);
      expect(tiny.calls).toHaveLength(0);
    }
  });

  test("no @tiny model, no credential, or a model error leaves the title and shows nothing", async () => {
    const cases: [FakeHostOptions, () => void][] = [
      [{ tinyModel: undefined }, () => tinyReplies("721")],
      [{ apiKey: undefined }, () => tinyReplies("721")],
      [{}, () => tinyReplies(async () => { throw new Error("rate limited"); })],
    ];
    for (const [options, arrange] of cases) {
      arrange();
      const h = host({ title: OMP_TITLE, hasUI: true, ...options });
      await start(h, typed("implement", "721"));
      expect(h.title).toBe(OMP_TITLE);
      expect(h.uiCalls).toEqual([]);
    }
  });

  test("a session switch before omp writes its title drops the pending rename", async () => {
    const h = host();
    await start(h, typed("implement", "721"));
    await h.emit("session_switch");
    h.setTitle(OMP_TITLE);
    await settle();
    expect(h.title).toBe(OMP_TITLE);
  });

  test("a late lookup from an older build cannot replace the new build's title", async () => {
    const h = host({ title: OMP_TITLE });
    const older = Promise.withResolvers<string>();
    tinyReplies(() => older.promise);
    await start(h, typed("implement", "721"));
    tinyReplies("722");
    await start(h, typed("implement", "722"));
    older.resolve("721");
    await settle();
    expect(h.title).toBe(`${ICON} 722: Prefix session title with ticket number`);
  });

  test("shutdown during the lookup leaves the title alone", async () => {
    const h = host({ title: OMP_TITLE });
    const reply = Promise.withResolvers<string>();
    tinyReplies(() => reply.promise);
    await start(h, typed("implement", "721"));
    await h.emit("session_shutdown");
    reply.resolve("721");
    await settle();
    expect(h.title).toBe(OMP_TITLE);
  });

  test("the lookup records its model usage on the session", async () => {
    const h = host({ title: OMP_TITLE });
    await start(h, typed("implement", "721"));
    expect(h.usage).toHaveLength(1);
    expect(h.usage[0]).toMatchObject({ purpose: "vstack-session-ticket" });
  });
});
