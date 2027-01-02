import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Train {
  id: string;
  name: string;
  from: string;
  to: string;
  departsAt: string;
  archived: boolean;
}

export interface CreateTrainInput {
  name: string;
  from: string;
  to: string;
  departsAt: string;
  archived?: boolean;
}

/** Default persistence file: `data.json` next to this module (`src/`). */
export const DEFAULT_DATA_FILE: string = join(
  dirname(fileURLToPath((import.meta as unknown as { url: string }).url)),
  "data.json",
);

function isTrain(value: unknown): value is Train {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const stringFieldsOk = [candidate.id, candidate.name, candidate.from, candidate.to, candidate.departsAt].every(
    (field) => typeof field === "string",
  );
  if (!stringFieldsOk) return false;
  // Legacy entries written before the flag existed have no `archived`
  // field; they are normalised to false on load. A present value must
  // be a boolean.
  return candidate.archived === undefined || typeof candidate.archived === "boolean";
}

/**
 * Train timetable store, backed by an in-memory map.
 *
 * When constructed with a file path, the store loads any saved trains from
 * that JSON file on startup and rewrites the file on every mutation, so
 * state survives a restart. Without a path it is purely in-memory, as
 * before. A missing or corrupt file starts the store empty instead of
 * failing startup.
 */
export class TrainStore {
  private readonly trains = new Map<string, Train>();
  private readonly filePath: string | undefined;

  constructor(filePath?: string) {
    this.filePath = filePath;
    if (filePath !== undefined) {
      this.load();
    }
  }

  private load(): void {
    if (this.filePath === undefined) return;
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.filePath, "utf8"));
      if (!Array.isArray(parsed)) return;
      for (const entry of parsed) {
        if (isTrain(entry)) {
          this.trains.set(entry.id, { ...entry, archived: entry.archived ?? false });
        }
      }
    } catch {
      // Missing or unreadable/corrupt file: start empty.
    }
  }

  /** Write the current state to the configured file. No-op without one. */
  persist(): void {
    if (this.filePath === undefined) return;
    const tmpPath = `${this.filePath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify([...this.trains.values()], null, 2) + "\n", "utf8");
    renameSync(tmpPath, this.filePath);
  }

  create(input: CreateTrainInput): Train {
    const train: Train = { id: randomUUID(), ...input, archived: input.archived ?? false };
    this.trains.set(train.id, train);
    this.persist();
    return train;
  }

  list(): Train[] {
    return [...this.trains.values()];
  }

  get(id: string): Train | undefined {
    return this.trains.get(id);
  }

  /** Set only the archived flag, leaving every other field untouched.
   * Returns the updated train, or undefined for an unknown id.
   * Persists when configured. */
  setArchived(id: string, archived: boolean): Train | undefined {
    const train = this.trains.get(id);
    if (train === undefined) return undefined;
    const updated: Train = { ...train, archived };
    this.trains.set(id, updated);
    this.persist();
    return updated;
  }

  /** Remove a train. Returns true if it existed. Persists when configured. */
  delete(id: string): boolean {
    const removed = this.trains.delete(id);
    if (removed) {
      this.persist();
    }
    return removed;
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

export function createStore(filePath?: string): TrainStore {
  return new TrainStore(filePath);
}
