import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { calculateManagerRuntimeRevision } from './manager-runtime.ts'

const managerEntry = fileURLToPath(new URL('./manager.ts', import.meta.url))
const restartExitCode = 75
const stableUptimeMs = 10_000
const initialBackoffMs = 1_000
const maxBackoffMs = 30_000
let child: ChildProcess | undefined
let relaunchTimer: NodeJS.Timeout | undefined
let stableTimer: NodeJS.Timeout | undefined
let backoffDelayMs = initialBackoffMs
let stopping = false

process.on('SIGINT', () => stop('SIGINT'))
process.on('SIGTERM', () => stop('SIGTERM'))
void launch()

/** Starts one manager with the revision captured immediately before process creation. */
async function launch(): Promise<void> {
  try {
    const { revision } = await calculateManagerRuntimeRevision()
    if (stopping) return
    child = spawn(process.execPath, [managerEntry], {
      env: {
        ...process.env,
        PI_LIVECRAFT_MANAGER_RESTART_EXIT_CODE: String(restartExitCode),
        PI_LIVECRAFT_MANAGER_RUNTIME_REVISION: revision,
        PI_LIVECRAFT_MANAGER_SUPERVISED: '1',
      },
      stdio: 'inherit',
    })
    // Reset the crash backoff once the manager proves it can stay up.
    stableTimer = setTimeout(() => {
      stableTimer = undefined
      backoffDelayMs = initialBackoffMs
    }, stableUptimeMs)
    stableTimer.unref()
    child.once('error', (error) => {
      console.error(`Pi manager failed to start: ${error.message}`)
      child = undefined
      scheduleRelaunch()
    })
    child.once('close', (code, signal) => {
      child = undefined
      if (stableTimer) {
        clearTimeout(stableTimer)
        stableTimer = undefined
      }
      if (stopping) process.exit(0)
      if (code === restartExitCode) {
        // Intentional supervised restart (e.g. hot reload) — relaunch immediately.
        backoffDelayMs = initialBackoffMs
        void launch()
      } else {
        console.error(
          `Pi manager stopped unexpectedly (${
            signal ?? code ?? 'unknown'
          }); relaunching in ${backoffDelayMs} ms.`,
        )
        scheduleRelaunch()
      }
    })
  } catch (error) {
    console.error(`Pi manager runtime could not be read: ${errorMessage(error)}`)
    process.exit(1)
  }
}

/** Relaunches the manager after a growing delay, bounded to avoid a crash loop. */
function scheduleRelaunch(): void {
  if (stopping || relaunchTimer) return
  const delay = backoffDelayMs
  backoffDelayMs = Math.min(backoffDelayMs * 2, maxBackoffMs)
  relaunchTimer = setTimeout(() => {
    relaunchTimer = undefined
    void launch()
  }, delay)
}

/** Forwards application shutdown to the manager and bounds an unresponsive child. */
function stop(signal: NodeJS.Signals): void {
  if (stopping) return
  stopping = true
  if (relaunchTimer) clearTimeout(relaunchTimer)
  if (stableTimer) clearTimeout(stableTimer)
  if (!child) {
    process.exit(0)
    return
  }
  child.kill(signal)
  setTimeout(() => child?.kill('SIGKILL'), 3_000).unref()
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
