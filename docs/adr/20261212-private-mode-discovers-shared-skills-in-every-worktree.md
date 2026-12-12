# Private mode configures shared skill discovery in every worktree

For [#654](https://github.com/daandden/vstack/issues/654), the maintainer chose to configure the main checkout and existing worktrees when Private mode setup runs. A repository-local checkout hook covers future worktrees. Setup adds the shared skills directory to `skills.customDirectories` in compatible untracked `.omp/config.yml` files and reports conflicts rather than replacing tracked or incompatible settings.

A checkout hook alone misses skills added later. `omp skill list` does not load the plugin extension, so session startup cannot repair that command. With the directory registered once, a fresh scan sees additions and edits without another checkout or a link per new skill. Existing projects need to rerun setup once.

Setup adds `/.omp/config.yml` to the Git common directory's `info/exclude`. This extends the narrow local exclusion exception in ADR 0074 to the settings file. An existing untracked settings file also disappears from `git status`. Setup never edits a tracked ignore file.

[ADR 0009](0009-private-verify-skill-lives-under-the-vstack-root.md) still governs individual Verify links. This decision does not extend [Private MCP reconciliation](0074-private-mcp-config-is-shared-through-links-and-a-named-hook.md) to existing worktrees.
