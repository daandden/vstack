import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, createReadStream, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { checkCoverage, lintKey } from "./candidate-coverage.ts";
import { namedText, names, readLayout, readObject, record, text, viewports,
  type DesignNode as Node, type Report } from "./candidate-layout.ts";
import { deliverySectionName, layoutManifest as manifest, resolveLayoutPages, type LayoutProfile } from "./layout-manifest.ts";
import { openPencilCLI } from "./openpencil-cli.ts";

type Finding = { group: Parameters<Report>[0]; code: string; message: string; nodeId?: string };
type NodeLocation = { node: Node; page: Node };

const screenshotSpec = manifest.profiles.feature.comparison.screenshot;
const captureTree = `
function capture(node) {
  const screenshot = node.name.startsWith(${JSON.stringify(screenshotSpec.prefix)});
  return { id: node.id, type: node.type, name: node.name, x: node.x, y: node.y,
    width: node.width, height: node.height, rotation: node.rotation || 0,
    text: node.type === "TEXT" ? node.characters : undefined,
    locked: screenshot ? node.locked : undefined,
    hasImage: screenshot && node.type === ${JSON.stringify(screenshotSpec.type)}
      ? node.visible && node.opacity !== 0 && node.fills.some(paint =>
        paint.type === ${JSON.stringify(screenshotSpec.fillType)} && paint.visible !== false
        && paint.opacity !== 0 && paint.imageHash && figma.getImageByHash(paint.imageHash) !== null)
      : undefined,
    children: node.children?.map(capture) ?? [] };
}
return figma.root.children.map(capture);
`;

function treeNode(value: unknown): value is Node {
  return record(value) && text(value.id) && typeof value.name === "string" && text(value.type)
    && [value.x, value.y, value.width, value.height, value.rotation].every(n => typeof n === "number" && Number.isFinite(n))
    && (value.type !== "TEXT" || typeof value.text === "string")
    && (value.locked === undefined || typeof value.locked === "boolean")
    && (value.hasImage === undefined || typeof value.hasImage === "boolean")
    && Array.isArray(value.children) && value.children.every(treeNode);
}
function readJSON(run: ReturnType<typeof openPencilCLI>, args: string[]): unknown {
  const result = run(args);
  if (result.exitCode !== 0) throw new Error(`${args[0]} failed: ${result.stderr.toString().trim() || result.stdout.toString().trim()}`);
  return JSON.parse(result.stdout.toString());
}
async function sha256(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

function checkCover(page: Node, report: Report) {
  const spec = manifest.cover;
  const frames = page.children.filter(node => node.type === "FRAME");
  if (frames.length === 0) {
    report("content", "cover-missing", `${page.name} needs a ${spec.frame} frame`, page);
    return;
  }
  const cover = frames.find(node => node.name === spec.frame);
  if (frames.length !== 1 || !cover) {
    report("structure", "cover-frame", `${page.name} must contain one frame named ${spec.frame}`, page);
  }
  if (!cover) return;
  if (cover.width !== spec.width || cover.height !== spec.height || cover.rotation !== 0) {
    report("structure", "cover-size", `${cover.name} on ${page.name} must be an unrotated ${spec.width} × ${spec.height} frame`, cover);
  }
  for (const field of spec.fields) {
    const rows = namedText(cover, field.name);
    const value = rows[0]?.text;
    const format = "format" in field ? field.format : undefined;
    if (rows.length !== 1 || !text(value) || (format === "single-line" && /[\r\n]/u.test(value))
      || (format === "link" && !/^https?:\/\//iu.test(value)) || (format === "link" && !URL.canParse(value))) {
      report("content", "cover-field", `${cover.name} needs one valid ${field.name} text field`, cover);
    }
  }
}

function checkLint(run: ReturnType<typeof openPencilCLI>, snapshot: string, recorded: Set<string>,
  locations: Map<string, NodeLocation>, exploration: string | undefined, report: Report) {
  const result = readJSON(run, ["lint", snapshot, "--preset", "strict", "--json"]);
  if (!record(result) || !Array.isArray(result.messages)) throw new Error("OpenPencil returned an invalid lint report");
  for (const item of result.messages) {
    if (!record(item) || !text(item.nodeId) || !text(item.ruleId) || !text(item.message)
      || !Array.isArray(item.nodePath) || !item.nodePath.every(part => typeof part === "string")) {
      throw new Error("OpenPencil returned an invalid lint finding");
    }
    const location = locations.get(item.nodeId);
    if ((exploration && location?.page.name === exploration) || recorded.has(lintKey(item.nodeId, item.ruleId))) continue;
    report("content", "unaccounted-lint", `${item.nodePath.join(" › ")} [${item.ruleId}]: ${item.message}`, location?.node);
  }
}

async function check(file: string, agreedIds: string[], profileOnly: boolean) {
  const run = openPencilCLI();
  const work = mkdtempSync(join(tmpdir(), "open-pencil-candidate-"));
  const findings: Finding[] = [];
  let profile: LayoutProfile | null = null;
  const report: Report = (group, code, message, node) => {
    findings.push({ group, code, message, ...(node && { nodeId: node.id }) });
  };
  async function finish(digest: string) {
    if (await sha256(file) !== digest) report("structure", "candidate-changed", "The candidate file changed during the check");
    return { ok: findings.length === 0, profile, sha256: digest, findings };
  }

  try {
    const snapshot = join(work, "candidate.fig");
    copyFileSync(file, snapshot);
    chmodSync(snapshot, 0o400);
    const digest = await sha256(snapshot);
    const tree = readJSON(run, ["tool", "call", "eval", snapshot, "--args", JSON.stringify({ code: captureTree }), "--json"]);
    if (!Array.isArray(tree) || !tree.every(page => treeNode(page) && page.type === "PAGE")) {
      throw new Error("OpenPencil returned an invalid document tree");
    }
    const pages: Node[] = tree;
    const overviewNames: string[] = Object.values(manifest.profiles).flatMap(({ pages }) =>
      pages.filter(page => page.role === "overview").map(page => page.name));
    const overviewPage = pages.find(page => overviewNames.includes(page.name));
    const overviewName = overviewPage?.name ?? overviewNames[0];
    const overview = overviewPage?.children.find(node => node.type === "FRAME" && node.name === manifest.overview.frame);
    const location = profileOnly ? undefined : new Map<string, NodeLocation>();
    const markers: (NodeLocation & { parent: Node | undefined })[] = [];
    function index(node: Node, page: Node, parent?: Node) {
      if (node.type === "TEXT" && node.name === manifest.overview.inputs) markers.push({ node, page, parent });
      if (location?.has(node.id)) report("structure", "duplicate-node-id", `Duplicate ID for ${node.name} on ${page.name}`, node);
      else location?.set(node.id, { node, page });
      for (const child of node.children) index(child, page, node);
    }
    for (const page of pages) index(page, page);

    const marker = markers[0];
    const inputs = readObject(marker?.node.text);
    if (markers.length > 1) {
      const places = markers.map(({ page, parent }) => `${parent?.name} on ${page.name}`).join(", ");
      report("content", "profile-ambiguous", `Keep only one ${manifest.overview.inputs} layer. Found layers in ${places}`, markers[1].node);
    } else if (marker && (marker.page !== overviewPage || marker.parent !== overview)) {
      report("structure", "profile-misplaced",
        `Move ${marker.node.name} from ${marker.page.name} into the ${manifest.overview.frame} frame on ${overviewName}`, marker.node);
    } else if (marker && (!inputs || (Object.hasOwn(inputs, "profile") && !text(inputs.profile)))) {
      report("content", "profile-invalid", `${overviewName} needs one readable ${manifest.overview.inputs} text layer`, marker.node);
    } else if (!inputs || !text(inputs.profile)) {
      if (!profileOnly) report("content", "no-profile", `No profile recorded on ${overviewName}`, overviewPage);
    } else if (!Object.hasOwn(manifest.profiles, inputs.profile)) {
      report("content", "unknown-profile", `Unknown Design profile ${inputs.profile} on ${overviewName}`, overviewPage);
    } else {
      profile = inputs.profile as LayoutProfile;
    }
    if (!location) return await finish(digest);
    const definition = profile && manifest.profiles[profile];
    const exploration = definition ? definition.pages.find(page => page.role === "exploration")?.name : undefined;

    if (profile && definition && inputs) {
      const feature = "comparison" in definition ? definition : undefined;
      const resolved = resolveLayoutPages(profile, inputs.optionalPages);
      if (!resolved) report("content", "optional-pages-invalid", `${overviewName} needs valid optional page keys for ${profile}`, overview);
      const definitions = resolved ?? definition.pages;
      const { sections, registers } = readLayout(pages, definitions, report, !!feature?.oneScreenPerSection);
      if (Array.isArray(inputs.sections)) {
        const delivered = new Set(sections.map(({ node }) => node.name));
        for (const [index, name] of inputs.sections.entries()) {
          if (!text(name)) continue;
          const sectionName = deliverySectionName(name, index);
          if (!delivered.has(sectionName)) {
            report("structure", "indexed-section-missing", `Section ${sectionName} listed in ${overviewName} is missing from Delivery`, marker?.node);
          }
        }
      }
      const covers = definitions.filter(page => page.role === "cover");
      for (const page of pages) if (covers.some(cover => cover.name === page.name)) checkCover(page, report);
      if (overviewPage && overviewPage.children.filter(node => node.type === "FRAME" && node.name === manifest.overview.frame).length > 1) {
        report("structure", "duplicate-overview", `${overviewName} has more than one ${manifest.overview.frame} frame`, overviewPage);
      }
      const widths = inputs.widths === undefined && !feature ? manifest.delivery.defaults : viewports(inputs.widths) ? inputs.widths : undefined;
      const themes = names(inputs.themes) ? inputs.themes : undefined;
      if (!widths) report("content", "overview-widths", `${overviewName} needs unique positive viewport widths and heights`, overview);
      if (!themes) report("content", "overview-themes", `${overviewName} needs the project's ordered themes`, overview);
      if (feature) {
        const fields = feature.overview;
        const ticket = inputs[fields.ticket];
        if (!text(ticket) || !/^https?:\/\//iu.test(ticket) || !URL.canParse(ticket)) {
          report("content", "overview-ticket", `${overviewName} needs a valid ${fields.ticket}`, overview);
        }
        if (!text(inputs[fields.scope])) {
          report("content", "overview-scope", `${overviewName} needs ${fields.scope}`, overview);
        }
        const inherits = inputs[fields.inherits];
        for (const field of fields.inheritedFields) {
          if (!record(inherits) || !text(inherits[field])) {
            report("content", "overview-inheritance", `${overviewName} needs ${fields.inherits}.${field}`, overview);
          }
        }
      }
      const lint = checkCoverage(sections, registers, widths, themes, report, feature);
      checkLint(run, snapshot, lint, location, exploration, report);
    }
    const output = join(work, "render.png");
    for (const id of new Set(agreedIds)) {
      const item = location.get(id);
      if (!item || item.node.type !== "FRAME") {
        report("structure", "agreement-frame-missing", `Agreed frame ID ${id} does not name a frame`);
        continue;
      }
      const { node, page } = item;
      if (page.name === exploration) {
        report("content", "exploration-agreement", `${node.name} on ${page.name} cannot count toward agreement`, node);
        continue;
      }
      const result = run(["export", snapshot, "--node", id, "--format", "png", "--font-policy", "strict", "--output", output]);
      if (result.exitCode !== 0 || !statSync(output, { throwIfNoEntry: false })?.size) {
        report("content", "render-failure", `Strict render failed for ${node.name} on ${page.name}: ${result.stderr.toString().trim() || "No PNG was written"}`, node);
      }
      rmSync(output, { force: true });
    }
    return await finish(digest);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const profileOnly = process.argv[2] === "--profile-only";
const [input, ...ids] = process.argv.slice(profileOnly ? 3 : 2);
if (!input || extname(input).toLowerCase() !== ".fig" || (profileOnly ? ids.length > 0 : ids.some(id => !text(id)))) {
  console.error("Usage: bun --no-install candidate-check.ts FILE.fig [AGREED_FRAME_ID ...]\n       bun --no-install candidate-check.ts --profile-only FILE.fig");
  process.exitCode = 2;
} else {
  try {
    const result = await check(resolve(input), ids, profileOnly);
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
