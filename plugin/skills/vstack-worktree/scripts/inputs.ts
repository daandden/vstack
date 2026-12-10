import { readFileSync, rmdirSync, unlinkSync } from "node:fs";
import { dirname, isAbsolute, resolve, sep } from "node:path";

export function readInputs(path: string | undefined): string[] {
  if (!path || !isAbsolute(path)) throw new Error("--inputs requires an absolute declaration file containing a JSON array of relative runtime input paths.");
  const inputs: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(inputs) || inputs.some(input => typeof input !== "string" || isAbsolute(input) ||
      input.split("/").some(part => !part || part === "." || part === ".." || part.toLowerCase() === ".git"))) {
    throw new Error("--inputs must contain relative runtime input paths without empty, dot, parent, or .git components.");
  }
  return [...new Set(inputs as string[])].sort();
}

export function declaredInput(path: string, inputs: string[]): boolean {
  return inputs.some(input => path === input || path.startsWith(input + "/"));
}

export function refuseCommittedOverlap(tracked: string[], inputs: string[]): void {
  for (const input of inputs) {
    if (tracked.some(name => declaredInput(name, [input]) || declaredInput(input, [name]))) {
      throw new Error(`Runtime input ${JSON.stringify(input)} overlaps committed source. Declare only untracked dependency or runtime inputs.`);
    }
  }
}

export function removeUndeclared(root: string, paths: string[]): void {
  const base = resolve(root);
  const directories = new Set<string>();
  for (const path of paths) {
    const file = resolve(base, path);
    unlinkSync(file);
    for (let parent = dirname(file); parent !== base && !directories.has(parent); parent = dirname(parent)) directories.add(parent);
  }
  const depth = (directory: string) => directory.split(sep).length;
  const deepestFirst = [...directories].sort((a, b) => depth(b) - depth(a));
  const kept = new Set<string>();
  for (const directory of deepestFirst) {
    if (kept.has(directory)) continue;
    try { rmdirSync(directory); } catch (error) {
      if (!["ENOTEMPTY", "EEXIST", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
      for (let parent = dirname(directory); parent !== base && !kept.has(parent); parent = dirname(parent)) kept.add(parent);
    }
  }
}
