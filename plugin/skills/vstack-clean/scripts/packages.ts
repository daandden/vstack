const LIMIT = 5;

/**
 * Splits the items into at most 5 packages whose sizes differ by at most one. A repo is split only where whole repos
 * do not fill a package.
 */
export function splitPackages<Item>(items: Item[], repoOf: (item: Item) => string): Item[][] {
  const repos = [...Map.groupBy(items, repoOf).values()];
  const count = Math.min(LIMIT, items.length);
  return Array.from({ length: count }, (_, n) => {
    const room = Math.floor(items.length / count) + (n < items.length % count ? 1 : 0);
    repos.sort((a, b) => b.length - a.length);
    const whole = wholeRepos(repos.map(repo => repo.length), room);
    const filled = whole.reduce((sum, at) => sum + repos[at]!.length, 0);
    // A repo larger than the package is split anyway, so it does not break up a smaller one.
    if (filled < room && repos[0]!.length > room) return repos[0]!.splice(0, room);
    const taken = whole.flatMap(at => repos[at]!.splice(0));
    if (filled < room) taken.push(...repos.find(repo => repo.length)!.splice(0, room - filled));
    for (let at = repos.length; at--;) if (!repos[at]!.length) repos.splice(at, 1);
    return taken;
  });
}

/** The positions of the repos that together fill the most of `room`. */
function wholeRepos(sizes: number[], room: number): number[] {
  const best: (number[] | undefined)[] = [[]];
  for (const [at, size] of sizes.entries()) {
    for (let sum = room; sum >= size; sum--) {
      const before = best[sum - size];
      if (before && !best[sum]) best[sum] = [...before, at];
    }
  }
  return best.findLast(Boolean)!;
}
