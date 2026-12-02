import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type {
  AnalyzeBatchRequest,
  AnalyzeBatchResponse,
  AnalyzedCandidateResult
} from './analysisWorker';
import { runAnalyzeBatch } from './analysisWorker';

interface PendingJob {
  resolve: (res: AnalyzedCandidateResult[]) => void;
  reject: (err: Error) => void;
}

export class SpatialAnalysisPool {
  private workers: Worker[] = [];
  private workerQueueIndex = 0;
  private nextReqId = 1;
  private pending = new Map<number, PendingJob>();
  private initialized = false;
  private workerScriptPath: string | null = null;

  private ensureInitialized(): void {
    if (this.initialized) return;
    this.initialized = true;

    const candidates = [
      path.join(__dirname, 'analysisWorker.js'),
      path.resolve(process.cwd(), 'out', 'main', 'analysisWorker.js')
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        this.workerScriptPath = c;
        break;
      }
    }

    if (!this.workerScriptPath) {
      // Vitest / unbundled TS environment falls back cleanly to in-process execution
      return;
    }

    const threadCount = Math.max(2, Math.min(4, Math.floor(os.cpus().length / 4)));
    for (let i = 0; i < threadCount; i++) {
      const w = new Worker(this.workerScriptPath);
      w.on('message', (msg: AnalyzeBatchResponse) => {
        const job = this.pending.get(msg.id);
        if (!job) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          job.reject(new Error(msg.error));
        } else {
          job.resolve(msg.results);
        }
      });
      w.on('error', (err) => {
        for (const [id, job] of this.pending.entries()) {
          this.pending.delete(id);
          job.reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
      this.workers.push(w);
    }
  }

  async analyzeCandidates(
    req: Omit<AnalyzeBatchRequest, 'id'>
  ): Promise<AnalyzedCandidateResult[]> {
    if (req.candidates.length === 0) return [];
    this.ensureInitialized();

    if (this.workers.length === 0) {
      return runAnalyzeBatch(req);
    }

    const worker = this.workers[this.workerQueueIndex++ % this.workers.length];
    const id = this.nextReqId++;

    return new Promise<AnalyzedCandidateResult[]>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const payload: AnalyzeBatchRequest = { id, ...req };
      worker.postMessage(payload);
    });
  }

  async shutdown(): Promise<void> {
    const active = this.workers;
    this.workers = [];
    this.initialized = false;
    for (const [id, job] of this.pending.entries()) {
      this.pending.delete(id);
      job.reject(new Error('SpatialAnalysisPool shut down'));
    }
    await Promise.all(active.map((w) => w.terminate()));
  }
}
