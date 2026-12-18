import { useCallback, useMemo, useState } from "react"
import { FileText, Loader2, Pencil, Search, X } from "lucide-react"
import { replaceInProject, searchProject } from "../../features/search"

/**
 * Project-wide search panel. Results come from the project-scoped backend
 * search; clicking one opens the file and reveals the matching line.
 */
export default function SearchPanel({ projectId, onOpenResult }) {
  const [query, setQuery] = useState("")
  const [replacement, setReplacement] = useState("")
  const [extensions, setExtensions] = useState("")
  const [options, setOptions] = useState({ caseSensitive: false, wholeWord: false, regex: false })
  const [response, setResponse] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")

  const run = useCallback(
    async (offset = 0) => {
      const trimmed = query.trim()
      if (!projectId || !trimmed) return
      if (offset === 0) setLoading(true)
      else setLoadingMore(true)
      setError("")
      try {
        const next = await searchProject(projectId, trimmed, { ...options, extensions, limit: 50, offset })
        setResponse((current) =>
          offset > 0 && current
            ? { ...next, results: [...current.results, ...next.results], offset: current.offset }
            : next,
        )
      } catch (err) {
        setError(err?.response?.data?.message || err.message || "Search failed.")
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [projectId, query, options, extensions],
  )

  const sections = useMemo(() => {
    const byFile = new Map()
    for (const match of response?.results || []) {
      const list = byFile.get(match.path) || []
      list.push(match)
      byFile.set(match.path, list)
    }
    return [...byFile.entries()]
  }, [response])

  const toggle = (key) => setOptions((current) => ({ ...current, [key]: !current[key] }))

  const replaceBase = useMemo(
    () => ({ q: query.trim(), replacement, ...options, extensions }),
    [query, replacement, options, extensions],
  )

  const replaceOne = useCallback(
    async (match) => {
      if (replacing) return
      setReplacing(true)
      setError("")
      setNotice("")
      try {
        const result = await replaceInProject(projectId, {
          ...replaceBase,
          mode: "one",
          fileId: match.fileId,
          line: match.line,
          column: match.column,
          matchText: match.match,
        })
        setNotice(`Replaced ${result.replaced} occurrence${result.replaced === 1 ? "" : "s"}.`)
        await run(0)
      } catch (err) {
        setError(err?.response?.data?.message || err.message || "Replace failed.")
      } finally {
        setReplacing(false)
      }
    },
    [projectId, replacing, replaceBase, run],
  )

  const replaceAll = useCallback(async () => {
    if (!response?.results.length || replacing) return
    if (!window.confirm(`Replace ${response.total} occurrence${response.total === 1 ? "" : "s"} across the project? This modifies files.`)) {
      return
    }
    setReplacing(true)
    setError("")
    setNotice("")
    try {
      const result = await replaceInProject(projectId, { ...replaceBase, mode: "all" })
      setNotice(
        `Replaced ${result.replaced} occurrence${result.replaced === 1 ? "" : "s"} in ${result.files.length} file${result.files.length === 1 ? "" : "s"}.`,
      )
      await run(0)
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Replace failed.")
    } finally {
      setReplacing(false)
    }
  }, [projectId, response, replacing, replaceBase, run])

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-line bg-panel dark:border-line-dark dark:bg-ink-900">
      <div className="flex h-11 shrink-0 items-center border-b border-line px-3 dark:border-line-dark">
        <span className="text-[12.5px] font-semibold text-graphite dark:text-mist">Search</span>
      </div>

      <div className="flex flex-col gap-1.5 border-b border-line p-2 dark:border-line-dark">
        <div className="flex items-center gap-1.5 rounded-md border border-line bg-hover px-2 dark:border-line-dark dark:bg-ink-800">
          <Search size={13} className="shrink-0 text-subtle dark:text-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void run(0)
            }}
            placeholder="Search in project…"
            className="h-8 min-w-0 flex-1 bg-transparent text-[12px] text-graphite outline-none placeholder:text-faint dark:text-mist"
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("")
                setResponse(null)
                setError("")
              }}
              className="text-subtle hover:text-graphite dark:text-faint dark:hover:text-mist"
            >
              <X size={12} />
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          {[
            ["caseSensitive", "Aa"],
            ["wholeWord", "Word"],
            ["regex", ".*"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => toggle(key)}
              className={`rounded border px-1.5 py-0.5 text-[10.5px] ${
                options[key]
                  ? "border-brand-500 bg-brand-500/10 text-brand-700 dark:text-brand-300"
                  : "border-line text-muted dark:border-line-dark dark:text-mist-muted"
              }`}
            >
              {label}
            </button>
          ))}
          <input
            value={extensions}
            onChange={(event) => setExtensions(event.target.value)}
            placeholder="ext: js,ts"
            className="h-6 min-w-0 flex-1 rounded border border-line bg-hover px-1.5 text-[10.5px] text-graphite outline-none placeholder:text-faint dark:border-line-dark dark:bg-ink-800 dark:text-mist"
          />
          <button
            type="button"
            onClick={() => void run(0)}
            disabled={!query.trim() || loading}
            className="flex h-6 w-8 items-center justify-center rounded bg-brand-600 text-on-brand disabled:opacity-50"
            aria-label="Run search"
          >
            {loading ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
          </button>
        </div>

        {response ? (
          <p className="text-[10.5px] text-subtle dark:text-faint">
            {response.total} match{response.total === 1 ? "" : "es"}
            {response.truncated ? " · more available" : ""} · {response.scannedFiles} files scanned
          </p>
        ) : null}
      </div>

      <div className="flex items-center gap-1 border-b border-line px-2 py-1.5 dark:border-line-dark">
        <input
          value={replacement}
          onChange={(event) => setReplacement(event.target.value)}
          placeholder="Replace with…"
          className="h-6 min-w-0 flex-1 rounded border border-line bg-hover px-1.5 text-[10.5px] text-graphite outline-none placeholder:text-faint dark:border-line-dark dark:bg-ink-800 dark:text-mist"
        />
        <button
          type="button"
          onClick={() => void replaceAll()}
          disabled={!response?.results.length || replacing}
          className="rounded border border-line px-1.5 py-0.5 text-[10.5px] text-brand-600 disabled:opacity-50 dark:border-line-dark dark:text-brand-400"
        >
          {replacing ? "…" : "Replace all"}
        </button>
      </div>

      {notice ? (
        <p className="mx-2 mt-1 rounded border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-600 dark:text-emerald-400">
          {notice}
        </p>
      ) : null}

      {error ? (
        <p className="m-2 rounded border border-red-500/40 px-2 py-1 text-[11.5px] text-red-500">{error}</p>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!response && !loading && !error ? (
          <p className="px-1 text-[11.5px] text-muted dark:text-mist-muted">
            Find text across every file in this project.
          </p>
        ) : null}
        {response && response.results.length === 0 && !loading ? (
          <p className="px-1 text-[11.5px] text-muted dark:text-mist-muted">No matches.</p>
        ) : null}

        {sections.map(([filePath, matches]) => (
          <div key={filePath} className="mb-2">
            <div className="flex items-center gap-1 px-1 py-1 text-[11px] text-graphite dark:text-mist">
              <FileText size={11} className="shrink-0 text-brand-600 dark:text-brand-400" />
              <span className="min-w-0 flex-1 truncate">{filePath}</span>
              <span className="text-[10px] text-subtle dark:text-faint">{matches.length}</span>
            </div>
            {matches.map((match, index) => (
              <div
                key={`${match.fileId}-${match.line}-${match.column}-${index}`}
                className="group flex w-full items-start gap-2 rounded px-1.5 py-0.5 hover:bg-hover dark:hover:bg-ink-800"
              >
                <button
                  type="button"
                  onClick={() => onOpenResult?.(match)}
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                >
                  <span className="w-7 shrink-0 text-right font-mono text-[10px] text-subtle dark:text-faint">
                    {match.line}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[10.5px] text-muted dark:text-mist-muted">
                    {match.text}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void replaceOne(match)}
                  disabled={replacing}
                  aria-label={`Replace ${match.match}`}
                  className="shrink-0 rounded p-0.5 text-subtle opacity-0 hover:text-graphite group-hover:opacity-100 disabled:opacity-40 dark:text-faint dark:hover:text-mist"
                >
                  <Pencil size={10} />
                </button>
              </div>
            ))}
          </div>
        ))}

        {response?.truncated ? (
          <button
            type="button"
            onClick={() => void run(response.results.length)}
            disabled={loadingMore}
            className="mt-1 w-full rounded-md border border-line py-1.5 text-[11.5px] text-brand-600 dark:border-line-dark dark:text-brand-400"
          >
            {loadingMore ? "Loading…" : "Load more results"}
          </button>
        ) : null}
      </div>
    </aside>
  )
}
