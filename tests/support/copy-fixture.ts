import { cpSync } from "node:fs";

export function copyFixture(source: string, destination: string, filter: (path: string) => boolean = () => true): void {
  // A filter makes Bun copy entries individually instead of using the recursive copy path that fails on ovnfs.
  cpSync(source, destination, { recursive: true, filter });
}
