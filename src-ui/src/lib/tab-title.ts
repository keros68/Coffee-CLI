import type { SavedSession } from '../tauri';
import type { ToolType } from '../store/app-state';
import { ensureProjectPrefix } from './session-groups';

// Windows ConPTY emits the intermediate launcher path (`C:\WINDOWS\system32\cmd.exe`
// or PowerShell) as an OSC 0/2 title before an AI CLI sets its own title. CLIs
// that never override the window title (e.g. Antigravity, Muse) would otherwise
// show `C:\WINDOWS...` on every tab. Match only shell paths (with optional
// ` - <command>` suffix), not conversation titles like `cmd.exe quoting bug`.
const WINDOWS_LAUNCHER_TITLE_RE =
  /^(?:[a-z]:[\\/].*?[\\/])?(?:cmd|powershell|pwsh)\.exe(?:\s+-\s+.*)?$/i;

const NATIVE_TITLE_TOOLS = new Set<ToolType>(['claude', 'codex', 'opencode', 'omp']);

const PLACEHOLDER_SESSION_TITLES = new Set<string>([
  'Antigravity Session',
]);

export function isWindowsLauncherTitle(title: string | null | undefined): boolean {
  const trimmed = (title ?? '').trim();
  if (!trimmed) return false;
  return WINDOWS_LAUNCHER_TITLE_RE.test(trimmed);
}

export function shouldIgnoreTerminalTitle(
  tool: ToolType,
  title: string | null | undefined,
): boolean {
  if (tool === 'muse') return true;
  if (!title?.trim()) return false;
  if (tool === 'terminal' || tool === 'remote') return false;
  return isWindowsLauncherTitle(title);
}

/** Shared session display title used by both the left session list and top tabs:
 *  manual rename > auto-name (`项目｜目标`) > tool title (prefixed with project). */
export function resolveSavedSessionTitle(
  session: SavedSession,
  renamed: Record<string, string>,
  autoNamed: Record<string, string>,
  autoNameOn: boolean,
): string {
  const key = `${session.tool ?? ''}:${session.id}`;
  const manual = renamed[key];
  if (manual != null) return manual;
  if (!autoNameOn) return session.name;
  if (session.name && (session.name.includes('｜') || session.name.includes(' | '))) {
    return session.name;
  }
  const generated = autoNamed[key];
  return ensureProjectPrefix(generated ?? session.name, session);
}

export function resolveTabTitle({
  tool,
  baseTitle,
  toolTitle,
  savedSession,
  renamed,
  autoNamed,
  autoNameOn,
}: {
  tool: ToolType;
  baseTitle: string;
  toolTitle?: string;
  savedSession?: SavedSession;
  renamed: Record<string, string>;
  autoNamed: Record<string, string>;
  autoNameOn: boolean;
}): string {
  const liveTitle = shouldIgnoreTerminalTitle(tool, toolTitle) ? '' : (toolTitle ?? '').trim();

  if (savedSession) {
    const key = `${savedSession.tool ?? ''}:${savedSession.id}`;
    const manual = renamed[key]?.trim();
    if (manual) return manual;
  }

  if (NATIVE_TITLE_TOOLS.has(tool) && liveTitle) {
    return liveTitle;
  }

  if (savedSession) {
    const key = `${savedSession.tool ?? ''}:${savedSession.id}`;
    const rawName = (savedSession.name ?? '').trim();
    const hasAutoName = Boolean(autoNameOn && autoNamed[key]?.trim());
    const resolved = resolveSavedSessionTitle(savedSession, renamed, autoNamed, autoNameOn).trim();
    if (resolved && (!PLACEHOLDER_SESSION_TITLES.has(rawName) || hasAutoName)) {
      return resolved;
    }
  }

  return liveTitle || baseTitle;
}
