// The single icon vocabulary for NexPulse Mobile.
//
// The web app draws every interface icon from lucide-react. Mobile uses
// lucide-react-native - the same icon set and geometry - through this wrapper
// so a screen can never silently mix in an unrelated icon family, and so
// active/inactive, filled and disabled states stay consistent everywhere.
import React from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bot,
  Bug,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleArrowRight,
  CircleCheck,
  CircleExclamationPoint,
  CircleStop,
  CircleX,
  Clipboard,
  ClipboardCopy,
  ClipboardPaste,
  Clock3,
  CloudDownload,
  CloudOff,
  CloudUpload,
  CodeXml,
  Copy,
  CornerDownLeft,
  Cpu,
  Download,
  Ellipsis,
  EllipsisVertical,
  Eye,
  EyeOff,
  File,
  FilePlus,
  FileText,
  Files,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitCompare,
  Globe,
  House,
  Layers,
  LayoutTemplate,
  LogOut,
  MessagesSquare,
  Minus,
  Moon,
  Pencil,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  RotateCw,
  Save,
  Scissors,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  SquareCheck,
  SquareTerminal,
  Star,
  Sun,
  Tablet,
  Trash,
  TriangleExclamationPoint,
  Undo2,
  User,
  WandSparkles,
  WifiOff,
  X,
  Zap,
  type LucideIcon,
  type LucideProps,
} from "lucide-react-native";

export const ICONS = {
  // Brand & navigation
  home: House,
  projects: Folder,
  ai: Sparkles,
  activity: Activity,
  profile: User,
  bot: Bot,
  files: Files,

  // Files & projects
  folder: Folder,
  folderOpen: FolderOpen,
  folderTree: FolderTree,
  file: File,
  fileText: FileText,
  code: CodeXml,
  layers: Layers,
  terminal: SquareTerminal,
  globe: Globe,
  template: LayoutTemplate,
  filePlus: FilePlus,
  folderPlus: FolderPlus,

  // Actions
  search: Search,
  plus: Plus,
  minus: Minus,
  close: X,
  closeCircle: CircleX,
  check: Check,
  checkCircle: CircleCheck,
  checkbox: SquareCheck,
  square: Square,
  trash: Trash,
  pencil: Pencil,
  more: Ellipsis,
  moreVertical: EllipsisVertical,
  copy: Copy,
  clipboard: Clipboard,
  clipboardCopy: ClipboardCopy,
  clipboardPaste: ClipboardPaste,
  undo: Undo2,
  redo: Redo2,
  refresh: RefreshCw,
  rotate: RotateCw,
  play: Play,
  stop: CircleStop,
  enter: CornerDownLeft,
  arrowUp: ArrowUp,
  arrowDown: ArrowDown,
  arrowRightCircle: CircleArrowRight,
  move: FolderInput,
  scissors: Scissors,
  save: Save,
  download: Download,
  logout: LogOut,
  wand: WandSparkles,

  // Chevrons
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  chevronUp: ChevronUp,
  chevronDown: ChevronDown,

  // Status & states
  star: Star,
  alert: CircleExclamationPoint,
  warning: TriangleExclamationPoint,
  bug: Bug,
  cloudUpload: CloudUpload,
  cloudDownload: CloudDownload,
  cloudOff: CloudOff,
  wifiOff: WifiOff,

  // Settings & identity
  server: Server,
  settings: Settings,
  shield: ShieldCheck,
  cpu: Cpu,
  smartphone: Smartphone,
  tablet: Tablet,
  moon: Moon,
  sun: Sun,
  eye: Eye,
  eyeOff: EyeOff,
  zap: Zap,
  chats: MessagesSquare,
  gitCompare: GitCompare,
  clock: Clock3,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export interface IconProps extends Omit<LucideProps, "name"> {
  name: IconName;
}

/**
 * Renders a web-parity icon. Lucide defaults to a 24px box and a 2px stroke;
 * callers pass the size from the shared ICON_SIZES scale and keep the web's
 * outline character (pass `fill` for the few filled states, like starred).
 */
export function Icon({ name, size = 18, color, strokeWidth = 2, ...rest }: IconProps) {
  const Component = ICONS[name];
  return <Component size={size} color={color} strokeWidth={strokeWidth} {...rest} />;
}
