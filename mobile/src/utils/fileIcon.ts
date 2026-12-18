// File-type icon language for the mobile explorer and file switcher.
// Mirrors frontend/src/utils/customizeIcon.js where Lucide has an equivalent
// glyph; brand icons (react-icons/si) are intentionally not pulled into mobile.
import type { IconName } from "../components/icons";

const BY_EXTENSION: Record<string, IconName> = {
  // Code
  js: "fileCode",
  mjs: "fileCode",
  cjs: "fileCode",
  jsx: "fileCode",
  ts: "fileCode",
  mts: "fileCode",
  cts: "fileCode",
  tsx: "fileCode",
  vue: "fileCode",
  svelte: "fileCode",
  astro: "fileCode",
  html: "fileCode",
  htm: "fileCode",
  py: "fileCode",
  java: "fileCode",
  c: "fileCode",
  h: "fileCode",
  cpp: "fileCode",
  cc: "fileCode",
  cs: "fileCode",
  go: "fileCode",
  rs: "fileCode",
  rb: "fileCode",
  php: "fileCode",
  swift: "fileCode",
  kt: "fileCode",
  kts: "fileCode",
  dart: "fileCode",
  lua: "fileCode",
  r: "fileCode",
  scala: "fileCode",
  ex: "fileCode",
  exs: "fileCode",
  erl: "fileCode",
  hs: "fileCode",
  clj: "fileCode",
  zig: "fileCode",
  nim: "fileCode",
  pl: "fileCode",
  jl: "fileCode",

  // Data / config
  json: "braces",
  jsonc: "braces",
  json5: "braces",
  map: "braces",
  yml: "braces",
  yaml: "braces",
  toml: "braces",
  xml: "braces",
  graphql: "braces",
  gql: "braces",
  prisma: "braces",
  conf: "fileCog",
  config: "fileCog",
  ini: "fileCog",
  cfg: "fileCog",
  properties: "fileCog",
  gradle: "fileCog",
  env: "lock",
  lock: "lock",
  pem: "lock",
  key: "lock",
  crt: "lock",
  cer: "lock",

  // Docs
  md: "fileText",
  mdx: "fileText",
  txt: "fileText",
  log: "fileText",
  pdf: "fileText",

  // Sheets
  csv: "fileSpreadsheet",
  tsv: "fileSpreadsheet",
  xls: "fileSpreadsheet",
  xlsx: "fileSpreadsheet",

  // Images
  png: "fileImage",
  jpg: "fileImage",
  jpeg: "fileImage",
  gif: "fileImage",
  webp: "fileImage",
  avif: "fileImage",
  bmp: "fileImage",
  ico: "fileImage",
  tiff: "fileImage",
  svg: "fileImage",

  // Media
  mp3: "music",
  wav: "music",
  ogg: "music",
  flac: "music",
  m4a: "music",
  aac: "music",
  mp4: "video",
  webm: "video",
  mov: "video",
  avi: "video",
  mkv: "video",

  // Archives
  zip: "fileArchive",
  tar: "fileArchive",
  gz: "fileArchive",
  rar: "fileArchive",
  "7z": "fileArchive",
  bz2: "fileArchive",
  xz: "fileArchive",

  // Shell
  sh: "fileTerminal",
  bash: "fileTerminal",
  zsh: "fileTerminal",
  fish: "fileTerminal",
  ps1: "fileTerminal",
  bat: "fileTerminal",
  cmd: "fileTerminal",

  // Databases
  sql: "database",
  psql: "database",
  sqlite: "database",
  sqlite3: "database",
  mdb: "database",

  // Fonts
  woff: "fileType",
  woff2: "fileType",
  ttf: "fileType",
  otf: "fileType",
  eot: "fileType",

  // Styles
  css: "palette",
  scss: "palette",
  sass: "palette",
  less: "palette",
  styl: "palette",
};

const BY_NAME: Record<string, IconName> = {
  "package.json": "braces",
  "package-lock.json": "lock",
  "yarn.lock": "lock",
  "pnpm-lock.yaml": "lock",
  ".gitignore": "fileCog",
  ".gitattributes": "fileCog",
  ".env": "lock",
  "dockerfile": "fileCog",
  "docker-compose.yml": "fileCog",
  "docker-compose.yaml": "fileCog",
  "makefile": "fileCog",
  "readme.md": "fileText",
  "license": "fileText",
  "licence": "fileText",
  "nginx.conf": "fileCog",
};

export const fileIconForName = (name = ""): IconName => {
  const key = String(name).toLowerCase().trim();
  if (!key) return "fileText";
  if (BY_NAME[key]) return BY_NAME[key];
  const dot = key.lastIndexOf(".");
  const extension = dot > 0 ? key.slice(dot + 1) : key;
  return BY_EXTENSION[extension] ?? "fileText";
};
