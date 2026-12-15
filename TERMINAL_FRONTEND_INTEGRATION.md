# Terminal Frontend Integration

## Components

- `frontend/src/components/editor/TerminalView.jsx` owns one xterm.js instance,
  its Socket.IO connection, PTY lifecycle, search, clipboard handling, OSC
  parsing, and buffer persistence.
- `frontend/src/components/editor/ProjectTerminal.jsx` owns the panel chrome,
  tabs, split panes, shell picker, status badges, working-directory display,
  terminal search UI, and panel resizing.
- `frontend/src/components/editor/ProjectView.jsx` mounts the panel for the
  active project, controls maximize/restore, and refreshes the Explorer and
  editor after terminal file changes.
- `frontend/src/components/editor/ActivityBar.jsx` toggles the terminal panel.

The terminal uses `@xterm/xterm` with `@xterm/addon-fit`,
`@xterm/addon-search`, `@xterm/addon-web-links`, `@xterm/addon-unicode11`, and
`@xterm/addon-serialize`. Theme colors come from the active NexPulse theme.
Each tab owns one xterm instance and one authenticated Socket.IO connection;
switching tabs leaves other live sessions mounted.

## Controls

- **New** creates a new backend session through a new Socket.IO connection. The
  shell picker chooses `bash`, `zsh`, or `sh` for new tabs.
- **Close tab** disconnects that session; the backend kills its PTY when the
  session closes. Closing the final tab closes the panel.
- **Split** displays two live sessions side by side. It reuses another open tab
  or creates a new one.
- **Restart active session** tears down that connection and creates a new
  session; it does not resume the prior process.
- **Clear**, **copy**, **paste**, **search**, and **Ctrl+C** act on the active
  xterm buffer/session. The toolbar exposes an explicit interrupt button, and
  the menu offers Send Ctrl+C and Close active session.
- The top separator resizes the docked panel (pointer drag or arrow keys);
  terminal dimensions are sent to the backend after xterm fitting.
- Maximize hides the editor area while keeping the project header and
  workspace chrome. Restore returns to the editor and the prior panel height.

The panel shortcut is `Ctrl+Shift+\`` (or `Cmd+Shift+\`` on macOS). With an
active terminal, `Ctrl/Cmd+F` opens search, `Ctrl/Cmd+L` clears the buffer,
`Ctrl/Cmd+Shift+C/V` copy or paste, and `Ctrl/Cmd+C` copies an active selection
before falling through to the shell. Search can also be closed with Escape.

## Live shell state

Bash and zsh emit OSC 7 on each prompt. TerminalView parses it and the header
shows the live working directory, formatted relative to `/workspace` and the
project name. Bash/zsh also emit OSC 133 prompt/command markers; the header
shows **Ready** at the prompt and **Running** while a foreground command is
executing. The tab itself shows a pulsing dot while its command is running.

## Lifecycle and failure states

Socket.IO uses the gateway URL configured by `VITE_TERMINAL_URL`, falling back
to `VITE_SERVER_URL` and then the page origin, with path `/socket.io` and
credentials enabled. Automatic reconnect is bounded to five attempts with
backoff. On reconnect the client sends `terminal:resume`; if the server's
reconnect grace window is still open the same PTY is recovered, otherwise the
client starts a new session. The UI reports connecting, starting, connected,
reconnecting, disconnected, error, and exited states.

Terminal scrollback is serialized to `sessionStorage` on a real page
reload/navigation and restored when the backend session is still resumable.
Closing the panel or switching projects discards that buffer so a later tab
cannot show stale output. Serialized buffers over 400 KB are not stored.

Terminal file changes refresh the Explorer and open editor buffers through
workspace sync events. A concurrent edit or an unavailable file service is
surfaced in the terminal status rather than silently discarded.

## Current backend limitations

There is no backend session ID, rename operation, terminal list API, or
server-side split-pane API. Tab labels and split panes are client-side views of
real live connections. The session itself and its status are real backend
resources. Browser end-to-end tests require the full Docker/MongoDB/Redis stack;
the service-level and Docker PTY integration tests are documented separately.
