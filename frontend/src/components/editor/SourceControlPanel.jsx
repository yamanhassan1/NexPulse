import { useCallback, useEffect, useMemo, useState } from "react"
import {
  Check,
  GitBranch,
  GitMerge,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react"
import { useProjectEvents } from "../../hooks/useProjectEvents"
import {
  abortGitMerge,
  checkoutGitBranch,
  commitGitChanges,
  createGitBranch,
  deleteGitBranch,
  deleteGitRemote,
  fetchGitRemote,
  getGitBranches,
  getGitDiff,
  getGitHistory,
  getGitRemotes,
  getGitStatus,
  initGitRepo,
  mergeGitBranch,
  pullGitRemote,
  pushGitRemote,
  resolveGitConflict,
  setGitRemote,
  stageGitPaths,
  unstageGitPaths,
} from "../../features/sourceControl"

const STATUS_TONE = {
  added: "text-emerald-500",
  modified: "text-amber-500",
  deleted: "text-red-500",
  renamed: "text-brand-500",
  conflicted: "text-red-500",
  untracked: "text-subtle dark:text-faint",
}

function FileRow({ entry, onOpen, action }) {
  return (
    <div className="group flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-hover dark:hover:bg-ink-800">
      <button
        type="button"
        onClick={() => onOpen(entry)}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        title={entry.path}
      >
        <span className={`w-3 shrink-0 text-center text-[11px] font-semibold ${STATUS_TONE[entry.status] || "text-muted"}`}>
          {(entry.status || "m")[0].toUpperCase()}
        </span>
        <span className="truncate text-[12px] text-graphite dark:text-mist">{entry.path}</span>
      </button>
      {action ? (
        <button
          type="button"
          onClick={() => action.onPress(entry)}
          aria-label={`${action.label} ${entry.path}`}
          className="rounded p-0.5 text-subtle opacity-0 transition-opacity hover:bg-line group-hover:opacity-100 dark:text-faint dark:hover:bg-ink-700"
        >
          {action.icon}
        </button>
      ) : null}
    </div>
  )
}

/**
 * Web Source Control panel. Git is a real backend capability: every action
 * below calls the project-scoped Git layer through the gateway.
 */
export default function SourceControlPanel({ projectId }) {
  const [status, setStatus] = useState(null)
  const [history, setHistory] = useState([])
  const [branches, setBranches] = useState([])
  const [remotes, setRemotes] = useState([])
  const [remoteName, setRemoteName] = useState("")
  const [remoteUrl, setRemoteUrl] = useState("")
  const [message, setMessage] = useState("")
  const [branchName, setBranchName] = useState("")
  const [diff, setDiff] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const projectEvents = useProjectEvents(projectId)

  const refresh = useCallback(async () => {
    if (!projectId) return
    setLoading(true)
    setError("")
    try {
      const next = await getGitStatus(projectId)
      setStatus(next)
      const [nextHistory, nextBranches, nextRemotes] = await Promise.all([
        getGitHistory(projectId).catch(() => ({ commits: [] })),
        getGitBranches(projectId).catch(() => ({ branches: [] })),
        getGitRemotes(projectId).catch(() => ({ remotes: [] })),
      ])
      setHistory(nextHistory.commits || [])
      setBranches(nextBranches.branches || [])
      setRemotes(nextRemotes.remotes || [])
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Could not load source control.")
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    // Deferred so the refresh's state updates happen outside the effect body.
    const timer = setTimeout(() => void refresh(), 0)
    return () => clearTimeout(timer)
  }, [refresh])

  // Files changed elsewhere (Web/Mobile/terminal sync): re-read Git status.
  useEffect(() => {
    if (projectEvents.version === 0) return undefined
    const timer = setTimeout(() => void refresh(), 0)
    return () => clearTimeout(timer)
  }, [projectEvents.version, refresh])

  const run = useCallback(
    async (key, action) => {
      if (busy) return
      setBusy(key)
      setError("")
      try {
        await action()
        await refresh()
      } catch (err) {
        setError(err?.response?.data?.message || err.message || "Source control action failed.")
      } finally {
        setBusy("")
      }
    },
    [busy, refresh],
  )

  const openDiff = useCallback(
    async (entry, staged) => {
      setDiff({ path: entry.path, text: "Loading diff…", truncated: false })
      try {
        const result = await getGitDiff(projectId, entry.path, staged)
        setDiff({ path: entry.path, text: result.diff || "(no diff)", truncated: result.truncated })
      } catch (err) {
        setDiff({ path: entry.path, text: err?.response?.data?.message || err.message, truncated: false })
      }
    },
    [projectId],
  )

  const changeCount = useMemo(() => {
    if (!status) return 0
    return (
      status.staged.length +
      status.unstaged.length +
      status.untracked.length +
      status.conflicted.length
    )
  }, [status])

  const group = (title, entries, action, staged = false) => {
    if (!entries?.length) return null
    return (
      <div key={title} className="mb-2">
        <div className="mb-1 flex items-center justify-between px-1">
          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-subtle dark:text-faint">
            {title} ({entries.length})
          </span>
          {action ? (
            <button
              type="button"
              onClick={() => void run(`${title}-all`, () => Promise.all(entries.map((entry) => action.onPress(entry))))}
              className="text-[10.5px] text-brand-600 hover:underline dark:text-brand-400"
            >
              {action.label} all
            </button>
          ) : null}
        </div>
        {entries.map((entry) => (
          <FileRow
            key={`${title}-${entry.path}`}
            entry={entry}
            onOpen={(item) => void openDiff(item, staged)}
            action={action}
          />
        ))}
      </div>
    )
  }

  return (
    <aside className="relative flex h-full w-72 shrink-0 flex-col border-r border-line bg-panel dark:border-line-dark dark:bg-ink-900">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3 dark:border-line-dark">
        <span className="text-[12.5px] font-semibold text-graphite dark:text-mist">Source Control</span>
        <button
          type="button"
          onClick={() => void refresh()}
          aria-label="Refresh source control"
          className="rounded p-1 text-subtle hover:bg-hover hover:text-graphite dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {error ? (
          <div className="mb-2 rounded-md border border-red-500/40 px-2 py-1.5 text-[11.5px] text-red-500">
            {error}
          </div>
        ) : null}

        {notice ? (
          <div className="mb-2 rounded-md border border-emerald-500/40 px-2 py-1.5 text-[11.5px] text-emerald-600 dark:text-emerald-400">
            {notice}
          </div>
        ) : null}

        {loading && !status ? (
          <p className="px-1 py-3 text-[12px] text-subtle dark:text-faint">Loading source control…</p>
        ) : !status?.initialized ? (
          <div className="rounded-lg border border-line p-3 dark:border-line-dark">
            <p className="text-[12.5px] font-medium text-graphite dark:text-mist">No repository yet</p>
            <p className="mt-1 text-[11.5px] text-muted dark:text-mist-muted">
              Initialize Git for this project to track changes.
            </p>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void run("init", () => initGitRepo(projectId))}
              className="mt-2 w-full rounded-md bg-brand-600 py-1.5 text-[12px] font-medium text-on-brand hover:bg-brand-700 disabled:opacity-60"
            >
              {busy === "init" ? "Initializing…" : "Initialize Repository"}
            </button>
          </div>
        ) : (
          <>
            <div className="mb-2 flex items-center gap-1.5 rounded-md border border-line px-2 py-1.5 dark:border-line-dark">
              <GitBranch size={13} className="text-brand-600 dark:text-brand-400" />
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-graphite dark:text-mist">
                {status.branch || "main"}
              </span>
              <span className="text-[10.5px] text-subtle dark:text-faint">
                {status.clean ? "clean" : `${changeCount} changes`}
              </span>
            </div>

            {status.clean ? (
              <p className="mb-2 flex items-center gap-1.5 px-1 text-[11.5px] text-muted dark:text-mist-muted">
                <Check size={12} className="text-emerald-500" /> Working tree clean
              </p>
            ) : null}

            {status.conflicted.length > 0 ? (
              <div className="mb-2">
                <div className="mb-1 flex items-center justify-between px-1">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wide text-red-500">
                    Conflicts ({status.conflicted.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => void run("abort-merge", () => abortGitMerge(projectId))}
                    className="text-[10.5px] text-subtle hover:text-red-500 dark:text-faint"
                  >
                    Abort Merge
                  </button>
                </div>
                {status.conflicted.map((entry) => (
                  <div
                    key={entry.path}
                    className="mb-1 rounded-md border border-red-500/30 px-2 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => void openDiff(entry, false)}
                      className="w-full truncate text-left text-[11.5px] text-graphite dark:text-mist"
                      title={entry.path}
                    >
                      {entry.path}
                    </button>
                    <div className="mt-1 flex items-center gap-1">
                      {[
                        ["ours", "Current"],
                        ["theirs", "Incoming"],
                        ["both", "Both"],
                      ].map(([strategy, label]) => (
                        <button
                          key={strategy}
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void run(`resolve-${strategy}-${entry.path}`, () =>
                              resolveGitConflict(projectId, entry.path, strategy),
                            )
                          }
                          className="rounded border border-line px-1.5 py-0.5 text-[10px] text-graphite disabled:opacity-50 dark:border-line-dark dark:text-mist"
                        >
                          {label}
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-label={`Mark ${entry.path} resolved`}
                        disabled={Boolean(busy)}
                        onClick={() =>
                          void run(`mark-${entry.path}`, () =>
                            stageGitPaths(projectId, [entry.path]),
                          )
                        }
                        className="ml-auto rounded border border-line p-0.5 text-subtle disabled:opacity-50 dark:border-line-dark dark:text-faint"
                      >
                        <Check size={10} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            {group("Staged", status.staged, {
              icon: <Minus size={12} />,
              label: "Unstage",
              onPress: (entry) => unstageGitPaths(projectId, [entry.path]),
            }, true)}
            {group("Changes", status.unstaged, {
              icon: <Plus size={12} />,
              label: "Stage",
              onPress: (entry) => stageGitPaths(projectId, [entry.path]),
            })}
            {group("Untracked", status.untracked, {
              icon: <Plus size={12} />,
              label: "Stage",
              onPress: (entry) => stageGitPaths(projectId, [entry.path]),
            })}

            <div className="mb-3 rounded-lg border border-line p-2 dark:border-line-dark">
              <textarea
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Commit message"
                rows={2}
                className="w-full resize-none rounded-md border border-line bg-hover px-2 py-1.5 text-[12px] text-graphite outline-none placeholder:text-faint focus:border-brand-500 dark:border-line-dark dark:bg-ink-800 dark:text-mist"
              />
              <button
                type="button"
                disabled={!message.trim() || status.staged.length === 0 || Boolean(busy)}
                onClick={() =>
                  void run("commit", async () => {
                    await commitGitChanges(projectId, message.trim())
                    setMessage("")
                  })
                }
                className="mt-1.5 w-full rounded-md bg-brand-600 py-1.5 text-[12px] font-medium text-on-brand hover:bg-brand-700 disabled:opacity-50"
              >
                {busy === "commit" ? "Committing…" : "Commit Staged Changes"}
              </button>
            </div>

            <div className="mb-3">
              <p className="mb-1 px-1 text-[10.5px] font-semibold uppercase tracking-wide text-subtle dark:text-faint">
                Branches
              </p>
              {branches.map((branch) => (
                <div key={branch.name} className="flex items-center gap-1.5 px-2 py-0.5">
                  <GitBranch size={11} className={branch.current ? "text-brand-600 dark:text-brand-400" : "text-subtle dark:text-faint"} />
                  <button
                    type="button"
                    disabled={branch.current || Boolean(busy)}
                    onClick={() => {
                      if (window.confirm(`Switch to branch "${branch.name}"? The working tree must be clean.`)) {
                        void run(`checkout-${branch.name}`, () => checkoutGitBranch(projectId, branch.name))
                      }
                    }}
                    className="min-w-0 flex-1 truncate text-left text-[11.5px] text-graphite disabled:opacity-100 dark:text-mist"
                    title={branch.current ? "Current branch" : `Switch to ${branch.name}`}
                  >
                    {branch.name}
                  </button>
                  {!branch.current ? (
                    <>
                      <button
                        type="button"
                        aria-label={`Merge branch ${branch.name}`}
                        onClick={() => {
                          if (window.confirm(`Merge "${branch.name}" into the current branch?`)) {
                            void run(`merge-${branch.name}`, () => mergeGitBranch(projectId, branch.name))
                          }
                        }}
                        className="rounded p-0.5 text-subtle hover:text-graphite dark:text-faint dark:hover:text-mist"
                      >
                        <GitMerge size={11} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete branch ${branch.name}`}
                        onClick={() => {
                          if (window.confirm(`Delete branch "${branch.name}"?`)) {
                            void run(`delete-${branch.name}`, () => deleteGitBranch(projectId, branch.name))
                          }
                        }}
                        className="rounded p-0.5 text-subtle hover:text-red-500 dark:text-faint"
                      >
                        <Trash2 size={11} />
                      </button>
                    </>
                  ) : null}
                </div>
              ))}
              <div className="mt-1 flex items-center gap-1">
                <input
                  value={branchName}
                  onChange={(event) => setBranchName(event.target.value)}
                  placeholder="new-branch"
                  className="min-w-0 flex-1 rounded-md border border-line bg-hover px-2 py-1 text-[11.5px] text-graphite outline-none placeholder:text-faint focus:border-brand-500 dark:border-line-dark dark:bg-ink-800 dark:text-mist"
                />
                <button
                  type="button"
                  disabled={!branchName.trim() || Boolean(busy)}
                  onClick={() =>
                    void run("create-branch", async () => {
                      await createGitBranch(projectId, branchName.trim())
                      setBranchName("")
                    })
                  }
                  className="rounded-md border border-line px-2 py-1 text-[11px] text-graphite disabled:opacity-50 dark:border-line-dark dark:text-mist"
                >
                  Create
                </button>
              </div>
            </div>

            <div className="mb-3">
              <p className="mb-1 px-1 text-[10.5px] font-semibold uppercase tracking-wide text-subtle dark:text-faint">
                Remotes
              </p>
              {remotes.length === 0 ? (
                <p className="px-1 text-[11.5px] text-muted dark:text-mist-muted">
                  No remote configured.
                </p>
              ) : (
                remotes.map((remote) => (
                  <div
                    key={remote.name}
                    className="mb-1 rounded-md border border-line px-2 py-1 dark:border-line-dark"
                  >
                    <div className="flex items-center gap-1.5">
                      <GitBranch size={11} className="text-brand-600 dark:text-brand-400" />
                      <span className="min-w-0 flex-1 truncate text-[11.5px] text-graphite dark:text-mist">
                        {remote.name}
                      </span>
                      <button
                        type="button"
                        aria-label={`Edit remote ${remote.name}`}
                        onClick={() => {
                          setRemoteName(remote.name)
                          setRemoteUrl(remote.url)
                        }}
                        className="rounded p-0.5 text-subtle hover:text-graphite dark:text-faint dark:hover:text-mist"
                      >
                        <Pencil size={10} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove remote ${remote.name}`}
                        onClick={() => {
                          if (window.confirm(`Remove remote "${remote.name}"?`)) {
                            void run(`remote-remove-${remote.name}`, async () => {
                              await deleteGitRemote(projectId, remote.name)
                              setNotice("Remote removed.")
                            })
                          }
                        }}
                        className="rounded p-0.5 text-subtle hover:text-red-500 dark:text-faint"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                    <p className="truncate text-[10px] text-subtle dark:text-faint">{remote.url}</p>
                    <div className="mt-1 flex gap-1">
                      {["fetch", "pull", "push"].map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void run(`${kind}-${remote.name}`, async () => {
                              if (kind === "fetch") await fetchGitRemote(projectId, remote.name)
                              else if (kind === "pull") await pullGitRemote(projectId, remote.name)
                              else await pushGitRemote(projectId, remote.name)
                              setNotice(`${kind} completed for ${remote.name}.`)
                            })
                          }
                          className="rounded border border-line px-1.5 py-0.5 text-[10px] capitalize text-graphite disabled:opacity-50 dark:border-line-dark dark:text-mist"
                        >
                          {busy === `${kind}-${remote.name}` ? "…" : kind}
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )}
              <div className="mt-1 flex flex-col gap-1">
                <input
                  value={remoteName}
                  onChange={(event) => setRemoteName(event.target.value)}
                  placeholder="remote name (e.g. origin)"
                  className="h-6 rounded border border-line bg-hover px-1.5 text-[10.5px] text-graphite outline-none placeholder:text-faint dark:border-line-dark dark:bg-ink-800 dark:text-mist"
                />
                <input
                  value={remoteUrl}
                  onChange={(event) => setRemoteUrl(event.target.value)}
                  placeholder="https://host/owner/repo.git"
                  className="h-6 rounded border border-line bg-hover px-1.5 text-[10.5px] text-graphite outline-none placeholder:text-faint dark:border-line-dark dark:bg-ink-800 dark:text-mist"
                />
                <button
                  type="button"
                  disabled={!remoteName.trim() || !remoteUrl.trim() || Boolean(busy)}
                  onClick={() =>
                    void run("remote-save", async () => {
                      await setGitRemote(projectId, remoteName.trim(), remoteUrl.trim())
                      setRemoteName("")
                      setRemoteUrl("")
                      setNotice("Remote saved.")
                    })
                  }
                  className="rounded-md border border-line px-2 py-1 text-[11px] text-graphite disabled:opacity-50 dark:border-line-dark dark:text-mist"
                >
                  Save Remote
                </button>
              </div>
            </div>

            <div>
              <p className="mb-1 px-1 text-[10.5px] font-semibold uppercase tracking-wide text-subtle dark:text-faint">
                History
              </p>
              {history.length === 0 ? (
                <p className="px-1 text-[11.5px] text-muted dark:text-mist-muted">No commits yet.</p>
              ) : (
                history.map((commit) => (
                  <div key={commit.hash} className="px-2 py-1">
                    <p className="truncate text-[11.5px] text-graphite dark:text-mist">{commit.subject}</p>
                    <p className="text-[10.5px] text-subtle dark:text-faint">
                      <span className="text-brand-600 dark:text-brand-400">{commit.shortHash}</span> · {commit.author} ·{" "}
                      {new Date(commit.timestamp * 1000).toLocaleDateString()}
                    </p>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>

      {diff ? (
        <div className="absolute inset-0 z-50 flex flex-col bg-panel/95 backdrop-blur dark:bg-ink-950/95">
          <div className="flex h-10 items-center justify-between border-b border-line px-3 dark:border-line-dark">
            <span className="truncate text-[12px] font-medium text-graphite dark:text-mist">{diff.path}</span>
            <button
              type="button"
              onClick={() => setDiff(null)}
              aria-label="Close diff"
              className="rounded p-1 text-subtle hover:bg-hover dark:text-faint dark:hover:bg-ink-800"
            >
              <X size={13} />
            </button>
          </div>
          <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-graphite dark:text-mist">
            {diff.text}
          </pre>
          {diff.truncated ? (
            <p className="border-t border-line px-3 py-1 text-[10.5px] text-amber-500 dark:border-line-dark">
              Diff truncated.
            </p>
          ) : null}
        </div>
      ) : null}
    </aside>
  )
}
