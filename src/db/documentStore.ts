/**
 * Minimal in-process document store with MongoDB-shaped semantics.
 *
 * Stands in for the managed document database in local runs and tests, so the service
 * boots with no external dependencies. Supports equality filters (including dotted paths
 * into nested objects and arrays) and the `$set`, `$push` and `$inc` operators. Queries
 * are served from a declared index where one covers a filter field, and by a full
 * collection scan otherwise — same as the real thing.
 */

export interface StoreStats {
  indexedLookups: number;
  collectionScans: number;
  documentsExamined: number;
}

export interface UpdateSpec {
  /** Top-level fields only. */
  $set?: Record<string, unknown>;
  $push?: Record<string, unknown>;
  $inc?: Record<string, number>;
}

export interface BaseDoc {
  _id: string;
  [key: string]: unknown;
}

export type Filter = Record<string, unknown>;

/** Reads return copies, so callers cannot mutate stored state by accident. */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function resolvePath(value: unknown, segments: readonly string[]): unknown[] {
  if (segments.length === 0) return [value];
  if (Array.isArray(value)) return value.flatMap((item) => resolvePath(item, segments));
  if (value === null || typeof value !== 'object') return [];
  const head = segments[0] as string;
  return resolvePath((value as Record<string, unknown>)[head], segments.slice(1));
}

function matchesFilter(doc: BaseDoc, filter: Filter): boolean {
  return Object.entries(filter).every(([path, expected]) =>
    resolvePath(doc, path.split('.')).some((actual) => actual === expected),
  );
}

export class Collection<T extends BaseDoc> {
  private readonly docs = new Map<string, T>();
  private readonly indexes = new Map<string, Map<unknown, Set<string>>>();

  constructor(
    readonly name: string,
    readonly indexedFields: readonly string[],
    private readonly stats: StoreStats,
  ) {
    for (const field of indexedFields) this.indexes.set(field, new Map());
  }

  private reindex(doc: T, mode: 'add' | 'remove'): void {
    for (const [field, byValue] of this.indexes) {
      if (mode === 'remove') {
        byValue.get(doc[field])?.delete(doc._id);
        continue;
      }
      let bucket = byValue.get(doc[field]);
      if (!bucket) {
        bucket = new Set<string>();
        byValue.set(doc[field], bucket);
      }
      bucket.add(doc._id);
    }
  }

  /** Picks an access path for the filter: an index if one covers a field, otherwise a scan. */
  private plan(filter: Filter): { ids: Iterable<string>; indexed: boolean } {
    if (typeof filter['_id'] === 'string') return { ids: [filter['_id']], indexed: true };
    for (const [field, byValue] of this.indexes) {
      if (field in filter) return { ids: byValue.get(filter[field]) ?? [], indexed: true };
    }
    return { ids: this.docs.keys(), indexed: false };
  }

  private *execute(filter: Filter): Generator<T> {
    const { ids, indexed } = this.plan(filter);
    if (indexed) this.stats.indexedLookups += 1;
    else this.stats.collectionScans += 1;

    for (const id of ids) {
      const doc = this.docs.get(id);
      if (!doc) continue;
      this.stats.documentsExamined += 1;
      if (matchesFilter(doc, filter)) yield doc;
    }
  }

  findOne(filter: Filter = {}): T | null {
    for (const doc of this.execute(filter)) return clone(doc);
    return null;
  }

  find(filter: Filter = {}): T[] {
    return [...this.execute(filter)].map(clone);
  }

  count(filter: Filter = {}): number {
    return [...this.execute(filter)].length;
  }

  insertOne(doc: T): T {
    if (this.docs.has(doc._id)) {
      throw new Error(`duplicate key ${doc._id} in ${this.name}`);
    }
    const stored = clone(doc);
    this.docs.set(stored._id, stored);
    this.reindex(stored, 'add');
    return clone(stored);
  }

  updateOne(filter: Filter, update: UpdateSpec): boolean {
    let target: T | undefined;
    for (const doc of this.execute(filter)) {
      target = doc;
      break;
    }
    if (!target) return false;

    this.reindex(target, 'remove');
    const doc = target as BaseDoc;

    for (const [field, value] of Object.entries(update.$set ?? {})) {
      doc[field] = value;
    }
    for (const [field, value] of Object.entries(update.$push ?? {})) {
      const current = doc[field];
      if (!Array.isArray(current)) throw new Error(`$push target ${field} is not an array`);
      current.push(value);
    }
    for (const [field, delta] of Object.entries(update.$inc ?? {})) {
      const current = doc[field];
      doc[field] = (typeof current === 'number' ? current : 0) + delta;
    }

    this.reindex(target, 'add');
    return true;
  }

  drop(): void {
    this.docs.clear();
    for (const byValue of this.indexes.values()) byValue.clear();
  }
}
