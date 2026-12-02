import { checkGeometry, grid, namedText, names, readObject, record, text,
  type DesignNode, type Report, type Section, type Viewport } from "./candidate-layout.ts";
import { layoutManifest as manifest } from "./layout-manifest.ts";

const delivery = manifest.delivery;
const key = (...parts: unknown[]) => JSON.stringify(parts);
export const lintKey = (nodeId: string, ruleId: string) => key(nodeId, ruleId);

type Register = { frame: DesignNode; data: Record<string, unknown> };

function readRegisters(sections: Section[], frames: DesignNode[], report: Report) {
  const byId = new Map(sections.map(section => [section.node.id, section.node]));
  const bySection = new Map<string, Register>();
  for (const frame of frames) {
    const rows = namedText(frame, delivery.registerEntries);
    const data = rows.length === 1 ? readObject(rows[0].text) : undefined;
    const section = data && text(data.sectionId) ? byId.get(data.sectionId) : undefined;
    if (!section || !data) {
      report("coverage", "register-invalid", `${frame.name} must identify its delivery Section by node ID in ${delivery.registerEntries}`, frame);
      continue;
    }
    if (frame.name !== delivery.registerPrefix + section.name) {
      report("structure", "register-name", `${frame.name} does not name its Section ${section.name}`, frame);
    }
    const separated = frame.x >= section.x + section.width || section.x >= frame.x + frame.width;
    const beside = separated && Math.max(frame.y, section.y) < Math.min(frame.y + frame.height, section.y + section.height);
    if (!beside || frame.rotation !== 0) {
      report("structure", "register-position", `${frame.name} must sit beside ${section.name}, without overlapping it`, frame);
    }
    if (bySection.has(section.id)) report("structure", "duplicate-register", `${section.name} has more than one Coverage register`, frame);
    else bySection.set(section.id, { frame, data });
  }
  return bySection;
}

export function checkCoverage(sections: Section[], registerFrames: DesignNode[], widths: readonly Viewport[] | undefined,
  themes: string[] | undefined, report: Report) {
  const registers = readRegisters(sections, registerFrames, report);
  const recordedLint = new Set<string>();
  for (const section of sections) {
    const register = registers.get(section.node.id);
    if (!register) {
      report("coverage", "register-missing", `Missing Coverage register for ${section.node.name}`, section.node);
      continue;
    }
    const { data, frame } = register;
    if (data.lint !== undefined) {
      if (!Array.isArray(data.lint)) report("content", "lint-entry-invalid", `${frame.name} must record lint notes in a list`, frame);
      else for (const note of data.lint) {
        if (!record(note) || !text(note.nodeId) || !text(note.ruleId) || !text(note.reason)) {
          report("content", "lint-entry-invalid", `${frame.name} has a lint note without a node ID, rule ID or reason`, frame);
        } else recordedLint.add(lintKey(note.nodeId, note.ruleId));
      }
    }
    if (!names(data.screens) || !data.screens.every(screen => delivery.screenName.test(screen))
      || !names(data.states) || !Array.isArray(data.entries)) {
      report("coverage", "register-invalid", `${frame.name} needs ordered screens and states and a list of coverage entries`, frame);
      continue;
    }
    if (!widths || !themes) continue;
    const entries = new Map<string, Record<string, unknown>>();
    for (const row of data.entries) {
      if (!record(row) || !text(row.screen) || !text(row.state) || !text(row.theme) || typeof row.width !== "number" || !text(row.kind)) {
        report("coverage", "register-entry-invalid", `${frame.name} has an entry without a screen, state, width, theme or kind`, frame);
        continue;
      }
      const id = key(row.screen, row.state, row.width, row.theme);
      if (entries.has(id)) report("coverage", "duplicate-register-entry", `${frame.name} repeats ${row.screen}, ${row.state}, ${row.width}, ${row.theme}`, frame);
      else entries.set(id, row);
    }
    const byName = new Map(section.screens.map(frame => [frame.name, frame]));
    const byId = new Map(section.screens.map(frame => [frame.id, frame]));
    const checked = new Set<string>();
    for (const expected of grid(data.screens, data.states, widths, themes)) {
      const { cell, name } = expected;
      const id = key(cell.screen, cell.state, cell.width, cell.theme);
      const row = entries.get(id);
      entries.delete(id);
      const screen = byName.get(name);
      if (screen) {
        checked.add(name);
        checkGeometry(section, screen, expected, report);
      }
      const hasProductFact = row?.kind === "not-applicable" && row.basis === "product-fact" && text(row.reason);
      if (!screen && !hasProductFact) {
        report("coverage", "missing-copy", `${section.node.name} is missing screen copy ${name}`, section.node);
      }
      if (!row) {
        report("coverage", "register-entry-missing", `${frame.name} has no entry for ${name}`, frame);
      } else if (row.kind === "not-applicable") {
        if (!hasProductFact) {
          report("coverage", "not-applicable-gap", `${name} in ${frame.name} is not applicable without a product fact${text(row.reason) ? `: ${row.reason}` : ""}`, frame);
        } else if (screen) {
          report("coverage", "register-frame-conflict", `${name} exists but is marked not applicable in ${frame.name}`, screen);
        }
      } else if (row.kind === "frame" || row.kind === "preview") {
        const target = text(row.frameId) ? byId.get(row.frameId) : undefined;
        if (!target) {
          report("coverage", "register-frame-missing", `${frame.name} calls for ${name} at frame ID ${row.frameId ?? "(missing)"}, but it has no such frame in the Section`, frame);
        } else if (target.name !== name) {
          report("coverage", "register-frame-mismatch", `${frame.name} calls for ${name}, but frame ID ${target.id} names ${target.name}`, target);
        }
        if (row.kind === "preview" && (row.result !== "passed" || !text(row.reason))) {
          report("coverage", "preview-gap", `${name} has no passing Preview trial recorded in ${frame.name}${text(row.reason) ? `: ${row.reason}` : ""}`, frame);
        }
      } else {
        report("coverage", "register-entry-invalid", `${frame.name} has an invalid entry kind for ${name}`, frame);
      }
    }
    for (const row of entries.values()) {
      report("coverage", "unexpected-register-entry", `${frame.name} records ${row.screen}, ${row.state}, ${row.width}, ${row.theme} outside its grid`, frame);
    }
    for (const screen of section.screens) {
      if (!checked.has(screen.name)) report("structure", "frame-outside-grid", `${screen.name} is outside the registered grid in ${section.node.name}`, screen);
    }
  }
  return recordedLint;
}
