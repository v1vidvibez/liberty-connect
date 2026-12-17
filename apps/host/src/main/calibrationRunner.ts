import {
  deduplicateAnchors,
  loadPersistedCalibration,
  matchGuideAnchor,
  solveAutoCalibration,
  type CalibrationAnchor,
  type MapGuide,
  type VerifiedCalibration,
} from '@liberty-connect/map-core';
import {
  RtdbPaths,
  type ActorContext,
  type PlayerTelemetryDto,
  type StateStore,
} from '@liberty-connect/protocol';

export interface PublishedCalibrationState {
  verified: boolean;
  anchorCount: number;
  calibration: VerifiedCalibration | null;
  lastReason: string | null;
  updatedAt: number;
}

export class CalibrationRunner {
  private readonly guide: MapGuide;
  private readonly store: StateStore;
  private readonly hostActor: ActorContext;
  private readonly now: () => number;
  private anchors: CalibrationAnchor[] = [];
  private verifiedCalibration: VerifiedCalibration | null = null;
  private lastReason: string | null = 'Awaiting >= 3 unambiguous (street, postal) anchors';

  constructor(options: {
    guide: MapGuide;
    store: StateStore;
    hostActor: ActorContext;
    persistedCalibration?: unknown;
    now?: () => number;
  }) {
    this.guide = options.guide;
    this.store = options.store;
    this.hostActor = options.hostActor;
    this.now = options.now ?? (() => Date.now());

    if (options.persistedCalibration !== undefined) {
      const loaded = loadPersistedCalibration(options.persistedCalibration, this.guide);
      if (loaded) {
        this.verifiedCalibration = loaded;
        this.lastReason = null;
      } else {
        this.verifiedCalibration = null;
        this.lastReason = 'Ignored unverified or legacy manual calibration';
      }
    }
  }

  getState(): PublishedCalibrationState {
    return {
      verified: this.verifiedCalibration !== null,
      anchorCount: this.anchors.length,
      calibration: this.verifiedCalibration,
      lastReason: this.lastReason,
      updatedAt: this.now(),
    };
  }

  async ingestTelemetry(players: readonly PlayerTelemetryDto[]): Promise<PublishedCalibrationState> {
    const current = this.now();
    let added = false;

    for (const player of players) {
      if (!Number.isFinite(player.x) || !Number.isFinite(player.z)) {
        continue;
      }
      const match = matchGuideAnchor(this.guide, player.street, player.postal);
      if (!match.ok) {
        continue;
      }

      const candidate: CalibrationAnchor = {
        street: match.entry.street,
        postal: match.entry.postal,
        world: { x: player.x, z: player.z },
        map: match.entry.map,
        observedAt: current,
      };
      const merged = deduplicateAnchors([...this.anchors, candidate]);
      if (merged.length > this.anchors.length) {
        this.anchors = merged;
        added = true;
      }
    }

    if (added) {
      const solved = solveAutoCalibration(this.anchors, this.guide, { verifiedAt: current });
      if (solved.ok) {
        this.verifiedCalibration = solved.calibration;
        this.lastReason = null;
      } else {
        this.verifiedCalibration = null;
        this.lastReason = `${solved.reason}: ${solved.detail}`;
      }
      await this.publishState();
    }

    return this.getState();
  }

  async publishState(): Promise<void> {
    await this.store.set(this.hostActor, RtdbPaths.publicCalibration(), this.getState());
  }

  async reset(): Promise<PublishedCalibrationState> {
    this.anchors = [];
    this.verifiedCalibration = null;
    this.lastReason = 'Calibration reset — awaiting >= 3 verified anchors';
    await this.publishState();
    return this.getState();
  }
}
