import { Worker, type WorkerOptions } from "node:worker_threads";
import { describe, expect, it } from "vitest";
import { runInWorker, type WorkerRun } from "./worker-run";

const RUN: WorkerRun = {
  workerData: { file: "deck" },
  transferList: [],
  timeoutMs: 5_000,
  resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 8 },
};

/** Starts `code` as the worker, keeping a handle on it so a test can see it stop. */
function workerFrom(code: string) {
  const started: Worker[] = [];
  const start = (options: WorkerOptions) => {
    const worker = new Worker(code, { ...options, eval: true });
    started.push(worker);
    return worker;
  };
  return { start, started };
}

const exited = (worker: Worker | undefined) =>
  new Promise<number>((resolve, reject) => {
    if (!worker) reject(new Error("No worker was started"));
    else if (worker.threadId === -1) resolve(0);
    else worker.once("exit", resolve);
  });

describe("worker runs", () => {
  it("returns the worker's answer", async () => {
    const { start } = workerFrom(`const { parentPort, workerData } = require("node:worker_threads"); parentPort.postMessage({ read: workerData.file });`);
    expect(await runInWorker(start, RUN)).toEqual({ status: "answered", answer: { read: "deck" } });
  });

  it("stops a worker busy in synchronous code once the time limit passes", async () => {
    const { start, started } = workerFrom("for (;;) {}");
    expect(await runInWorker(start, { ...RUN, timeoutMs: 100 })).toEqual({ status: "timed_out" });
    await exited(started[0]);
  });

  it("reports a worker whose heap passes its limit, and the caller carries on", async () => {
    // A parser's DOM grows like this: many small objects. At most about 250 MB is asked for, so a
    // limit that didn't hold fails the test instead of the machine.
    const { start } = workerFrom(`
      let head = null;
      for (let i = 0; i < 4e6; i++) head = { next: head, i, text: "node " + i };
      require("node:worker_threads").parentPort.postMessage("allocated");
    `);
    expect(await runInWorker(start, RUN)).toEqual({ status: "out_of_memory" });
  });

  it("reports a worker that throws or exits before answering", async () => {
    const thrown = await runInWorker(workerFrom(`throw new Error("parser bug")`).start, RUN);
    expect(thrown).toMatchObject({ status: "crashed", cause: expect.objectContaining({ message: "parser bug" }) });
    const quit = await runInWorker(workerFrom("process.exit(3)").start, RUN);
    expect(quit).toMatchObject({ status: "crashed", cause: expect.objectContaining({ message: "The worker exited with code 3 before answering" }) });
  });
});
