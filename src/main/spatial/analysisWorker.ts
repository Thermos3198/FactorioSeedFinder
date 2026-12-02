import { isMainThread, parentPort } from 'node:worker_threads';
import { patchExchangeStringSeed } from '../../shared/codecs/exchangeString';
import { scoreSeed } from '../../shared/scoring/evaluator';
import type { ScoringProfile, SeedRecord } from '../../shared/types/telemetry';
import type { WorkerExtractedSurface } from '../factorio/workerInstance';
import { analyzeAllExtractedSurfaces } from './planetAnalyzers';
import { serializePreview } from './previewCodec';

export interface AnalyzeBatchCandidateInput {
  seed: number;
  surfaces: Record<string, WorkerExtractedSurface>;
}

export interface AnalyzeBatchRequest {
  id: number;
  candidates: AnalyzeBatchCandidateInput[];
  presetId: string;
  scoringProfile: ScoringProfile;
  exchangeTemplate: string;
  seedByteOffset: number;
  discardGateFailures: boolean;
  serializePreviews: boolean;
}

export interface SerializedPreviewBlob {
  scale: number;
  blob: Uint8Array;
}

export interface AnalyzedCandidateResult {
  seed: number;
  gatePassed: boolean;
  record?: SeedRecord;
  previewBlobs?: Record<string, SerializedPreviewBlob>;
}

export interface AnalyzeBatchResponse {
  id: number;
  results: AnalyzedCandidateResult[];
  error?: string;
}

export async function runAnalyzeBatch(req: Omit<AnalyzeBatchRequest, 'id'>): Promise<AnalyzedCandidateResult[]> {
  const results: AnalyzedCandidateResult[] = [];

  for (const candidate of req.candidates) {
    const analyzed = analyzeAllExtractedSurfaces(candidate.surfaces);
    const scored = scoreSeed(analyzed.metrics, req.scoringProfile);

    if (req.discardGateFailures && !scored.gateCheck.passed) {
      results.push({ seed: candidate.seed >>> 0, gatePassed: false });
      continue;
    }

    let exchangeString = '';
    if (req.exchangeTemplate && req.seedByteOffset >= 8) {
      try {
        exchangeString = await patchExchangeStringSeed(
          req.exchangeTemplate,
          candidate.seed,
          req.seedByteOffset
        );
      } catch {
        exchangeString = '';
      }
    }

    const record: SeedRecord = {
      presetId: req.presetId,
      seed: candidate.seed >>> 0,
      stageReached: 2,
      compositeScore: scored.compositeScore,
      axes: scored.axes,
      gateCheck: scored.gateCheck,
      metrics: analyzed.metrics,
      exchangeString,
      discoveredAt: Date.now()
    };

    let previewBlobs: Record<string, SerializedPreviewBlob> | undefined;
    if (req.serializePreviews) {
      previewBlobs = {};
      for (const [surfaceName, preview] of Object.entries(analyzed.previews)) {
        previewBlobs[surfaceName] = {
          scale: preview.grid.scale,
          blob: serializePreview(preview)
        };
      }
    }

    results.push({
      seed: record.seed,
      gatePassed: scored.gateCheck.passed,
      record,
      previewBlobs
    });
  }

  return results;
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on('message', (req: AnalyzeBatchRequest) => {
    void runAnalyzeBatch(req)
      .then((results) => {
        const resp: AnalyzeBatchResponse = { id: req.id, results };
        port.postMessage(resp);
      })
      .catch((err) => {
        const resp: AnalyzeBatchResponse = {
          id: req.id,
          results: [],
          error: err instanceof Error ? err.message : String(err)
        };
        port.postMessage(resp);
      });
  });
}
