/**
 * Runs one piece of work in a worker thread that can really be stopped. The time limit is a
 * timer on this thread, so it fires even while the worker is busy in synchronous code, and
 * terminate() then interrupts that code. The heap limit ends a worker whose heap grows past it.
 * Every way the worker can end comes back as an outcome, never as an exception. Pure: safe for
 * tests.
 */
import type { ResourceLimits, TransferListItem, Worker, WorkerOptions } from "node:worker_threads";

export type WorkerRun = {
  workerData: object;
  /** Buffers in `workerData` moved to the worker instead of copied. */
  transferList: TransferListItem[];
  timeoutMs: number;
  resourceLimits: ResourceLimits;
};

export type WorkerOutcome<T> =
  | { status: "answered"; answer: T }
  | { status: "timed_out" }
  | { status: "out_of_memory" }
  /** It threw, or exited, before answering. */
  | { status: "crashed"; cause: Error };

/**
 * Starts the worker with `start`, waits for its first message and stops it. The message is
 * taken to be a `T`: the worker is this app's own code, written to post one.
 */
export function runInWorker<T>(start: (options: WorkerOptions) => Worker, run: WorkerRun): Promise<WorkerOutcome<T>> {
  return new Promise((resolve) => {
    const worker = start({ workerData: run.workerData, transferList: run.transferList, resourceLimits: run.resourceLimits });
    let settled = false;
    const finish = (outcome: WorkerOutcome<T>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
      // Whether it answered, timed out or failed, the worker has nothing left to do.
      void worker.terminate();
    };
    const timer = setTimeout(() => finish({ status: "timed_out" }), run.timeoutMs);
    worker.once("message", (answer: T) => finish({ status: "answered", answer }));
    worker.once("error", (error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "ERR_WORKER_OUT_OF_MEMORY") finish({ status: "out_of_memory" });
      else finish({ status: "crashed", cause: error instanceof Error ? error : new Error(String(error)) });
    });
    worker.once("exit", (code) => finish({ status: "crashed", cause: new Error(`The worker exited with code ${code} before answering`) }));
  });
}
