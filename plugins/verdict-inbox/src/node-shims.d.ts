// The few Node built-ins the worker uses, so `tsc` needs no @types/node install.
declare module 'node:child_process' {
  export function execFile(
    file: string,
    args: readonly string[],
    options: { timeout?: number; maxBuffer?: number; windowsHide?: boolean },
    callback: (error: Error | null, stdout: string, stderr: string) => void
  ): unknown
}
declare module 'node:fs' {
  export function existsSync(path: string): boolean
}
declare module 'node:path' {
  export function join(...parts: string[]): string
}
declare const process: { env: Record<string, string | undefined> }
declare module 'node:http' {
  type Req = { method?: string; url?: string; headers: Record<string, string | string[] | undefined>; on(e: 'data', f: (c: Uint8Array) => void): void; on(e: 'end', f: () => void): void }
  type Res = { writeHead(status: number, headers?: Record<string, string>): void; end(body?: string): void }
  export function createServer(handler: (req: Req, res: Res) => void): {
    listen(port: number, host: string, cb: () => void): void
    address(): { port: number } | string | null
    close(cb?: () => void): void
  }
}
declare module 'node:fs/promises' {
  export function mkdir(path: string, options?: { recursive?: boolean }): Promise<unknown>
  export function appendFile(path: string, data: string, encoding?: string): Promise<void>
  export function readFile(path: string, encoding: string): Promise<string>
  export function mkdtemp(prefix: string): Promise<string>
  export function rm(path: string, options?: { recursive?: boolean; force?: boolean }): Promise<void>
}
declare module 'node:os' {
  export function tmpdir(): string
}
