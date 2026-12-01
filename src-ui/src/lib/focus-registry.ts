// focus-registry.ts — singleton focus map for terminal sessions.
//
// Every TierTerminal used to add its own window-level focusin + mouseup
// listeners to "steal focus back" whenever the user clicked around. With N
// tabs open, that was 2N global listeners — every click or focus change
// fired N callbacks that each did a visibility check.
//
// Now: a single pair of window listeners lives in CenterPanel. When fired,
// they look up the active terminal's focus function in this registry and
// call it once. Per-tab cost is zero.

const focusFns = new Map<string, () => void>();
const imeRebindOwners = new Set<string>();

/**
 * Mark a terminal session as mid-way through a Windows IME blur→focus rebind.
 * While any rebind is pending, CenterPanel's global focus enforcer stands down
 * so it does not refocus the helper textarea before WebView2 commits the blur frame.
 */
export function setImeRebindPending(sessionId: string, pending: boolean): void {
  if (pending) imeRebindOwners.add(sessionId);
  else imeRebindOwners.delete(sessionId);
}

export function isImeRebindPending(): boolean {
  return imeRebindOwners.size > 0;
}

/**
 * Register a focus function for a terminal session.
 * Returns an unregister closure to call on unmount.
 */
export function registerTerminalFocus(sessionId: string, focusFn: () => void): () => void {
  focusFns.set(sessionId, focusFn);
  return () => {
    // Only delete if it's still the one we registered — protects against a
    // remount replacing the entry before the previous unmount clean-up runs.
    if (focusFns.get(sessionId) === focusFn) {
      focusFns.delete(sessionId);
    }
  };
}

/**
 * Focus the terminal with the given session id, if one is registered.
 */
export function focusTerminal(sessionId: string): void {
  const fn = focusFns.get(sessionId);
  if (fn) fn();
}
