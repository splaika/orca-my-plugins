/**
 * What the worker hands to the operating system to open: an `obsidian://` address, a file.
 *
 * @module
 */
import { spawn } from 'node:child_process'

/** Hands the URL to the operating system, which passes `obsidian://` to Obsidian. */
export function openUrl(url: string): void {
  const [command, args] =
    process.platform === 'win32'
      ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]]
  spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref()
}

/** Opens a file in the system's app for its type. */
export function openFile(file: string): void {
  const [command, args] = process.platform === 'win32' ? ['explorer.exe', [file]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [file]]
  spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref()
}
