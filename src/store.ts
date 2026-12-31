import { randomUUID } from "node:crypto";

export interface Train {
  id: string;
  name: string;
  from: string;
  to: string;
  departsAt: string;
}

export interface CreateTrainInput {
  name: string;
  from: string;
  to: string;
  departsAt: string;
}

/** In-memory train timetable. No persistence, no I/O. */
export class TrainStore {
  private readonly trains = new Map<string, Train>();

  create(input: CreateTrainInput): Train {
    const train: Train = { id: randomUUID(), ...input };
    this.trains.set(train.id, train);
    return train;
  }

  list(): Train[] {
    return [...this.trains.values()];
  }

  get(id: string): Train | undefined {
    return this.trains.get(id);
  }

  /** Distinct `from`/`to` values, in first-seen order. */
  stations(): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const train of this.trains.values()) {
      for (const station of [train.from, train.to]) {
        if (!seen.has(station)) {
          seen.add(station);
          result.push(station);
        }
      }
    }
    return result;
  }
}

export function createStore(): TrainStore {
  return new TrainStore();
}
