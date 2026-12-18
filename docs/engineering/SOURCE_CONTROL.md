# Source Control (Git)

Project-scoped Git for the Web and Mobile IDEs. This page explains the storage
model, the security model and the two client experiences. Endpoint details live
in the [API reference](../backend/api-reference.md).

## Why Git is metadata over MongoDB

Project files are canonical in MongoDB (see the [data model](../backend/data-model.md)).
Git therefore never owns the files. For every operation the file service:

1. Reads the project's files and rebuilds an isolated **work tree** on disk.
2. Runs the requested Git command against that tree and a persistent `.git`
   directory.
3. Mirrors the resulting tree back into MongoDB when the command changes files
   (checkout, merge, conflict resolution, pull).

```text
<git root>/<projectId>/work    materialized working tree (rebuilt per operation)
<git root>/<projectId>/.git    persistent repository metadata and history
<git root>/<projectId>/home    isolated HOME so no global Git config leaks in
```

The default root is `~/.nexpulse/git` and can be overridden with
`NEXPULSE_GIT_ROOT`. Metadata is host-local: in production it needs a persistent
volume.

## Supported operations

Status, diff, history, branches, init, stage, unstage, commit, branch create,
safe branch delete, checkout, merge, merge abort, conflict resolution
(current/incoming/both), remotes, fetch, push and pull. Commits are refused while
conflicts remain unresolved.

## Security model

- **Authorization:** every route resolves the authenticated user and verifies
  project ownership through the file records; other users get `404`.
- **No client paths:** file paths are validated (no absolute paths, drive
  letters, `..`, NUL bytes, leading `-` or Git pathspec magic) and must address
  the materialized tree.
- **No shell:** Git runs through `execFile` with server-built arguments, a
  20-second timeout, output caps and a per-project lock.
- **Branch names:** a conservative regex plus `git check-ref-format --branch`.
- **Hooks:** `core.hooksPath` points outside the repository, so project files can
  never supply executable hooks. Path segments named `.git` are never
  materialized.
- **Remotes:** HTTPS only, no embedded credentials, private/loopback/internal
  hosts rejected (IPv4, IPv6 and IPv4-mapped). The host is re-resolved at
  connection time to mitigate DNS rebinding. Redirects are disabled
  (`http.followRedirects=false`) and proxy environment variables are cleared
  with `http.proxy=`.
- **Credentials:** the token is read from `NEXPULSE_GIT_TOKEN` by a credential
  helper inside the Git process. It never appears in arguments, responses or
  logs; stored remote URLs are redacted.
- **Residual risk:** Git performs its own DNS resolution after validation, so a
  TOCTOU window remains. Complete SSRF prevention is not claimed.

## Web experience

Activity bar → **Source Control**:

- Branch indicator, ahead/behind, change count.
- Conflicts (per-file cards with Current / Incoming / Both / mark-resolved),
  staged and changes groups, stage/unstage individual files or all.
- Commit message and commit action.
- Branches with switch, merge, delete and create.
- Remotes with add/edit/remove and fetch/pull/push.
- Unified diff overlay and commit history.
- Refreshes automatically when project events arrive.

## Mobile experience

Project workspace → **Source Control**:

- Branch header with change count and refresh.
- Grouped conflicts/changes/untracked/staged rows with per-file actions.
- Diff bottom sheet.
- Commit composer.
- Branches (switch/merge/delete/create) and Remotes (fetch/pull/push/edit/remove).
- A resolution sheet for conflicts: keep current, keep incoming, keep both, or
  mark resolved after manual editing.
- Initializes the repository from the empty state.

## Conflict lifecycle

1. `merge` reports conflicts and mirrors conflict markers into project files.
2. The conflict list comes from real Git status.
3. Resolve with a strategy, or edit manually in the editor (markers are visible).
4. Stage the resolved file.
5. Commit to finish the merge (blocked until no conflicts remain).
6. `merge/abort` restores the pre-merge files and repository state.

## Testing

- Unit tests: path/branch validation, status/log/branch parsers, conflict-side
  combination (including diff3 markers), private-address classification, DNS
  revalidation including a rebinding simulation, remote URL rules.
- Integration on scratch repositories: init, stage, unstage, commit, history,
  checkout with file mirroring, merge conflict, commit blocking, resolve both,
  merge commit, abort restore, bare remote push, second-developer pull, remote
  rejection cases, unauthorized access.

## Limitations

- No pull-request / remote hosting integration, Git LFS or submodules.
- Commit identity is the repository-local `NexPulse <nexpulse@local>`.
- The web/mobile merge UI is basic (no three-way visual merge editor).
- Remote credentials are supplied by the deployment environment only.
