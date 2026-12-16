// The panel <-> worker contract. src/worker.ts reads it; panel/app.js follows it by hand (plain JS).
import type { DeleteFileResult, ListResponse, OpenMode, OpenResult, Scope, ThumbResult } from './types.ts'

export {}

declare module 'orca' {
  interface PluginRequests {
    /** Answers from the cache at once; starts a background scan when stale (see `indexing`). */
    'artifacts.list': { input: { scope: Scope }; output: ListResponse }
    /** Starts a scan now (`full` drops the cache first). `started` is false when one is running (no `reason`) or it cannot start (`reason`). */
    'artifacts.refresh': { input: { full?: boolean }; output: { started: boolean; reason?: string } }
    /**
     * Shows the item in Orca's embedded browser, in the focused worktree: 'beside' goes back to the item's
     * tab when it is still open, 'tab' always opens a new one. `clickedAt` (Date.now()) is for the log only.
     */
    'artifacts.open': { input: { key: string; mode?: OpenMode; clickedAt?: number }; output: OpenResult }
    /** Pins or unpins an item; answers the full pin list. */
    'artifacts.pin': { input: { key: string; pinned: boolean }; output: { pins: string[] } }
    /** Removes an item from the list (`hidden` true) or brings it back; answers the full hidden list. Nothing is deleted. */
    'artifacts.hide': { input: { key: string; hidden: boolean }; output: { hidden: string[] } }
    /** Sets the owner's own title for an item; an empty title goes back to the original. Answers all overrides. */
    'artifacts.rename': { input: { key: string; title: string }; output: { titles: Record<string, string> } }
    /** Sets the owner's own address to open an item at (http/https only); empty goes back to the original. Answers all overrides. */
    'artifacts.setOpenUrl': { input: { key: string; url: string }; output: { openUrls: Record<string, string> } }
    /** Chat visuals only: moves that one HTML file under Orca's chat-scratch folder to the Recycle Bin and hides the item. */
    'artifacts.deleteFile': { input: { key: string }; output: DeleteFileResult }
    /** The item's preview. For a visual without one it queues a capture (`capturing`). One per request; ≤ 1 MiB answer. */
    'artifacts.thumb': { input: { key: string }; output: ThumbResult }
    /** Stores a panel-downscaled thumbnail for a `raw` capture (`dataUrl` = image/jpeg base64, ≤ 200 KB). */
    'artifacts.thumbStore': { input: { key: string; rev: string; dataUrl: string }; output: { ok: boolean; reason?: string } }
  }
  interface PluginPanelEvents {
    /** Index or pins changed, or the focused workspace changed: re-request `artifacts.list`. */
    'artifacts.changed': { rev: number; indexing: boolean }
  }
}
