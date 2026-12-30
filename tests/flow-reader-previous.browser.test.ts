import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { copyTree } from "./support/copy-tree.ts";
import { ENV } from "./support/fixture.ts";
import { projectStorage } from "./support/flow-store.ts";

const fixture = join(import.meta.dir, "fixtures/flow-9.0.25");
const script = join(import.meta.dir, "../plugin/skills/flow-page/scripts/flow-page.ts");

// Keep these old fragments literal. A removed fold should still open its question.
const links = {
  shelves: {
    "#overview": "22 answers",
    "#overview:decided": "22 answers",
    "#decided-question-22-toggle": "Reserve a slot on the science shelf?",
    "#stage-1": "Reserve a slot on the atlas shelf?",
    "#round-2": "Reserve a slot on the music shelf?",
    "#question-1-details-toggle": "The atlas shelf has one spare slot.",
    "#question-2-why-toggle": "The poetry shelf has one spare slot.",
    "#question-3-evidence": "The history shelf has one spare slot.",
    "#question-4-choices": "The travel shelf has one spare slot.",
    "#question-5-context": "The music shelf has one spare slot.",
    "#question-6-reading": "The art books can stay together.",
    "#question-7-details": "The fiction shelf has one spare slot.",
    "#question-8-why": "The drama shelf has one spare slot.",
    "#question-9-sources-context": "The nature shelf has one spare slot.",
    "#question-10-full-toggle": "The sport shelf has one spare slot.",
    "#question-11-fold-toggle": "Reserve a slot on the math shelf?",
    "#question-19": "timed out",
    "#question-20": "cancelled",
    "#question-22": "The science shelf has one spare slot.",
    "#question-23-earlier-attempt-toggle": "The garden shelf has one spare slot.",
    "#question-24": "The design shelf has one spare slot.",
    "#stage-1-assumed": "The existing labels use black ink.",
    "#assumed-2": "Use the shelf number on each label.",
    "#background-1": "Each shelf holds twelve books.",
    "#topic-1": "A slot holds one book.",
    "#topics": "Slots",
    "#topics:topic-1-toggle": "A slot holds one book.",
    "#close-1-question-22": "Reserve the science slot.",
    "#result-1-s1": "Please keep the pocket atlas by the window.",
    "#result-2": "Twelve books fill one shelf.",
  },
  inventory: {
    "#overview:progress-row": "Count the books",
    "#task-1": "Both shelf totals were recorded.",
    "#blocker-1": "The label printer is out of paper.",
    "#observations": "Check the shelf totals",
    "#pr-1": "Update the library register",
    "#check-1": "The recount matches the register.",
    "#overview:tickets": "Print labels",
    "#result-1-changes-2": "nine",
    "#result-1-r1-s1": "The first count was nine.",
    "#result-1-r2-s1": "The second count was ten.",
    "#result-1-s1": "The third count was eleven.",
    "#result-1-c1": "Morning count sheet",
    "#result-1-limitations": "Only the east shelf was counted.",
    "#result-1-sources-toggle": "Shelf register",
    "#result-2-verdict": "The cart takes fewer trips.",
    "#result-2-a1": "The box needs four trips.",
    "#result-2-k1": "The cart needs two trips.",
    "#result-2-k1-a2": "The cart needs two trips.",
    "#result-3-e2": "West shelf",
    "#result-4-s1-f1": "Intake route",
    "#result-4-s1-f2": "Return route",
    "#result-5": "The count included a book on loan.",
    "#stage-2-review": "Check the label count",
    "#result-6-e1-evidence": "Two labels share a number.",
    "#result-7-e1": "The librarian checked the cart.",
    "#result-8-m1-s1": "Books moved",
    "#result-9-e1-L4": "const books = 10;",
    "#result-9-e2-h1": "@@ -1 +1 @@",
    "#result-9-e2-R1": "const total = 18;",
    "#result-10-demo-state": "Empty cart",
  },
  archive: {
    "#tab-stage-plan": "Older entries, order not recorded",
    "#plan-publication": "In order of publication",
    "#round-location": "Where should the maps go?",
    "#background-bays": "The library has two bays.",
    "#report-stock_low": "The lower bay holds four maps.",
    "#q-maps": "Choose a bay for the maps.",
    "#topic-bay": "A bay is a group of shelves.",
    "#close-summary": "Keep maps in the lower bay.",
    "#result-1-s1": "The labels now match the map shelf.",
  },
};

// Old Flows recorded no goal, sentence or plan, so the page must not show one.
const lines = {
  shelves: "Nothing is waiting on you.",
  inventory: "Stuck. The label printer is out of paper. See what it holds up",
  archive: "Nothing is waiting on you.",
};

function storedBytes(dir: string) {
  const db = new Database(join(dir, "flow.db"), { readonly: true });
  try {
    return {
      flows: db.query("SELECT id, revision, CAST(state AS BLOB) FROM flows ORDER BY id").values(),
      learning: db.query("SELECT flow, CAST(data AS BLOB) FROM learning_progress ORDER BY flow").values(),
      figures: Object.fromEntries([...new Bun.Glob("flow/*/assets/*/*").scanSync(dir)].map(file => [file, readFileSync(join(dir, file))])),
    };
  } finally { db.close(); }
}

test("the reader opens 9.0.25 links without rewriting Flow content, quiz attempts or figures", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "flow-previous-")));
  const home = join(root, "home");
  const dir = projectStorage(home, root);
  const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = listener.port;
  listener.stop(true);
  function cli(...args: string[]) {
    const child = Bun.spawnSync([process.execPath, script, ...args, "--home", home], {
      cwd: root, env: { ...ENV, HOME: join(root, "default-home"), VSTACK_FLOW_PORT: String(port) }, stdout: "pipe", stderr: "pipe",
    });
    if (child.exitCode !== 0) throw new Error(child.stderr.toString());
    return JSON.parse(child.stdout.toString());
  }
  try {
    mkdirSync(dir, { recursive: true });
    const db = new Database(join(dir, "flow.db"));
    try {
      db.exec(readFileSync(join(fixture, "flow.sql"), "utf8"));
      for (const { folder, slug } of db.query<{ folder: string; slug: string }, []>("SELECT folder, slug FROM flows").all()) {
        mkdirSync(join(dir, "flow", folder, "data"), { recursive: true });
        if (slug === "inventory") copyTree(join(fixture, "assets"), join(dir, "flow", folder, "assets"));
      }
    } finally { db.close(); }
    const before = storedBytes(dir);
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      for (const [slug, targets] of Object.entries(links)) {
        const { live } = cli("show", "--flow", `slug:${slug}`);
        expect(live.state).toBe("serving");
        await page.goto(live.url);
        const overview = page.locator("main");
        await overview.getByRole("region", { name: "Where it stands" }).waitFor({ timeout: 3000 });
        expect((await page.getByLabel("Catch-up").innerText()).trim()).toBe(lines[slug as keyof typeof lines]);
        expect(await overview.innerText()).not.toMatch(/^(Goal|then |Later, not a ticket yet|New since you last looked|What you have now)/m);
        for (const [fragment, text] of Object.entries(targets)) {
          const target = page.getByText(text).filter({ visible: true }).first();
          // Start cold if the previous link already revealed this entry.
          if (await target.isVisible()) await page.goto("about:blank");
          await page.goto(live.url + fragment);
          await target.waitFor({ timeout: 3000 });
          if (fragment === "#result-4-s1-f1" || fragment === "#result-4-s1-f2") {
            await page.getByRole("img", { name: text }).locator("svg").waitFor({ timeout: 3000 });
          }
        }
      }
      expect(errors).toEqual([]);
    } finally { await browser.close(); cli("host", "stop"); }
    expect(storedBytes(dir)).toEqual(before);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);
