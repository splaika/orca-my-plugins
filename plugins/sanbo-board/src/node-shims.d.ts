// The few Node built-ins the worker and its tests use, so `tsc` needs no @types/node install.
declare module 'node:child_process' {
  export function execFile(
    file: string,
    args: readonly string[],
    options: {
      cwd?: string
      env?: Record<string, string | undefined>
      timeout?: number
      maxBuffer?: number
      windowsHide?: boolean
    },
    callback: (
      error: (Error & { code?: string | number | null; killed?: boolean }) | null,
      stdout: string,
      stderr: string
    ) => void
  ): { stdin: { end(): void } | null }
}
declare module 'node:fs' {
  export function existsSync(path: string): boolean
}
declare module 'node:fs/promises' {
  export function readFile(path: string, encoding: 'utf8'): Promise<string>
  export function writeFile(path: string, data: string, encoding: 'utf8'): Promise<void>
  export function rename(from: string, to: string): Promise<void>
  export function mkdir(path: string, options: { recursive: true }): Promise<unknown>
  export function mkdtemp(prefix: string): Promise<string>
  export function rm(path: string, options: { recursive: true }): Promise<void>
}
declare module 'node:os' {
  export function tmpdir(): string
}
declare module 'node:path' {
  export function join(...parts: string[]): string
}
declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string
}
declare const process: { env: Record<string, string | undefined> }
interface ImportMeta {
  url: string
}
