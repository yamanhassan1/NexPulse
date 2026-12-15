const WINDOWS_ENVIRONMENT_KEYS = [
  "PATH",
  "SystemRoot",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "PSModulePath",
  "ProgramFiles",
]

const POSIX_ENVIRONMENT_KEYS = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TMPDIR",
  "XDG_RUNTIME_DIR",
]

export const createPtyEnvironment = (
  source = process.env,
  platform = process.platform,
) => {
  const keys = platform === "win32" ? WINDOWS_ENVIRONMENT_KEYS : POSIX_ENVIRONMENT_KEYS
  const env = {}

  for (const key of keys) {
    if (source[key] !== undefined) env[key] = source[key]
  }

  env.FORCE_COLOR = "1"
  env.TERM = "xterm-256color"
  return env
}
