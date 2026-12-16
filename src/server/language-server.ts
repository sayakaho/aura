import { execSync } from 'node:child_process';

export type ExecCmdFn = (cmd: string, options?: any) => string | Buffer;

export interface RestartLanguageServerOptions {
  lsAddress?: string;
  csrfToken?: string;
  waitRestartMs?: number;
  execCmd?: ExecCmdFn;
  fetchFn?: typeof fetch;
}

/**
 * Finds the process ID of the Antigravity local Language Server.
 */
export function findLanguageServerPid(execCmd: ExecCmdFn = execSync as any): number | null {
  try {
    const output = execCmd('ps -axo pid,command', { encoding: 'utf8' } as any);
    for (const line of String(output).split('\n')) {
      if (
        line.includes('language_server') &&
        line.includes('--subclient_type hub') &&
        line.includes('antigravity')
      ) {
        const match = line.trim().match(/^(\d+)/);
        if (match) {
          const pid = parseInt(match[1], 10);
          if (!isNaN(pid) && pid > 0 && pid !== process.pid) {
            return pid;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[LanguageServer] Failed to scan processes for Language Server PID:', err);
  }
  return null;
}

const RESTART_MIN_WAIT_MS = 200;
const RESTART_POLL_STEP_MS = 120;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Triggers a graceful exit of the Language Server and polls until the new
 * Language Server process is ready (bounded by waitRestartMs).
 */
export async function restartLanguageServer(options?: RestartLanguageServerOptions): Promise<boolean> {
  const waitRestartMs = Math.max(0, options?.waitRestartMs ?? 4500);
  const lsAddress = options?.lsAddress || process.env.ANTIGRAVITY_LS_ADDRESS;
  const csrfToken = options?.csrfToken || process.env.ANTIGRAVITY_CSRF_TOKEN;
  const fetchImpl = options?.fetchFn || fetch;

  let prevPid: number | null =
    waitRestartMs > RESTART_MIN_WAIT_MS ? findLanguageServerPid(options?.execCmd) : null;
  let stopped = false;

  if (lsAddress && csrfToken) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const url = `http://${lsAddress}/exa.language_server_pb.LanguageServerService/Exit`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'connect-protocol-version': '1',
          'x-codeium-csrf-token': csrfToken
        },
        body: '{}',
        signal: controller.signal
      });
      if (res.ok || res.status === 200) {
        stopped = true;
      }
    } catch {
    } finally {
      clearTimeout(timer);
    }
  }

  if (!stopped) {
    const pid = prevPid ?? findLanguageServerPid(options?.execCmd);
    if (pid) {
      prevPid = pid;
      try {
        process.kill(pid, 'SIGTERM');
        stopped = true;
      } catch (err) {
        console.warn(`[LanguageServer] Failed to send SIGTERM to PID ${pid}:`, err);
      }
    }
  }

  if (!stopped) return false;
  if (waitRestartMs === 0) return true;

  const deadline = Date.now() + waitRestartMs;
  await sleep(Math.min(RESTART_MIN_WAIT_MS, waitRestartMs));

  while (Date.now() < deadline) {
    const currentPid = findLanguageServerPid(options?.execCmd);
    if (currentPid !== null && currentPid !== prevPid) {
      return true;
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(RESTART_POLL_STEP_MS, remaining));
  }

  return true;
}
