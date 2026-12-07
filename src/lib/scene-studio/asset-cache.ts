/**
 * Shared, lazy Scene Studio asset bytes.
 *
 * The cache is deliberately independent of Babylon so it can be tested without WebGL. A lease keeps an
 * asset resident while a decoder is using it; released entries are eligible for deterministic LRU eviction.
 */

export interface AssetCacheProfile {
  /** Maximum resident payload bytes. */
  maxBytes: number;
  /** Maximum number of resident payloads, whichever limit is reached first. */
  maxEntries: number;
}

/** Conservative defaults for animation on a phone with about 1 GB of RAM. */
export const LOW_MEMORY_PHONE_ASSET_PROFILE: AssetCacheProfile = {
  maxBytes: 64 * 1024 * 1024,
  maxEntries: 8,
};

export interface AssetCacheStats {
  entries: number;
  bytes: number;
  activeLeases: number;
  names: string[];
}

export interface AssetLease {
  readonly name: string;
  readonly bytes: Uint8Array;
  release(): void;
}

type Entry = {
  bytes: Uint8Array;
  refs: number;
  lastUsed: number;
  order: number;
};

/**
 * A shared cache for immutable asset payloads. `loader` is called at most once concurrently per name.
 * A failed or missing load is not cached, so a later retry can succeed after a file becomes available.
 */
export class ReusableAssetCache {
  private readonly entries = new Map<string, Entry>();
  private readonly pending = new Map<string, Promise<Uint8Array | null>>();
  private bytes = 0;
  private clock = 0;
  private order = 0;
  readonly profile: AssetCacheProfile;
  private readonly loader: (name: string) => Promise<Uint8Array | null>;

  constructor(
    loader: (name: string) => Promise<Uint8Array | null>,
    profile: AssetCacheProfile = LOW_MEMORY_PHONE_ASSET_PROFILE,
  ) {
    this.loader = loader;
    this.profile = profile;
    if (!Number.isFinite(profile.maxBytes) || profile.maxBytes <= 0 || !Number.isInteger(profile.maxEntries) || profile.maxEntries <= 0) {
      throw new Error("Asset cache limits must be positive.");
    }
  }

  async acquire(name: string): Promise<AssetLease | null> {
    const existing = this.entries.get(name);
    if (existing) {
      existing.refs += 1;
      existing.lastUsed = ++this.clock;
      return this.lease(name, existing);
    }

    let pending = this.pending.get(name);
    if (!pending) {
      pending = Promise.resolve().then(() => this.loader(name)).catch(() => null);
      this.pending.set(name, pending);
    }
    const loaded = await pending;
    if (this.pending.get(name) === pending) this.pending.delete(name);
    if (!loaded) return null;

    // Another waiter may have installed the entry while this load was resolving.
    const installed = this.entries.get(name);
    if (installed) {
      installed.refs += 1;
      installed.lastUsed = ++this.clock;
      return this.lease(name, installed);
    }

    const entry: Entry = { bytes: loaded, refs: 1, lastUsed: ++this.clock, order: ++this.order };
    this.entries.set(name, entry);
    this.bytes += loaded.byteLength;
    this.evict();
    // An item larger than the budget cannot be retained, but the active lease remains valid until release.
    return this.lease(name, entry);
  }

  async get(name: string): Promise<Uint8Array | null> {
    const lease = await this.acquire(name);
    if (!lease) return null;
    try {
      return lease.bytes;
    } finally {
      lease.release();
    }
  }

  stats(): AssetCacheStats {
    let activeLeases = 0;
    for (const entry of this.entries.values()) activeLeases += entry.refs;
    return { entries: this.entries.size, bytes: this.bytes, activeLeases, names: [...this.entries.keys()].sort() };
  }

  clear(): void {
    for (const [name, entry] of this.entries) {
      if (entry.refs === 0) {
        this.entries.delete(name);
        this.bytes -= entry.bytes.byteLength;
      }
    }
  }

  private lease(name: string, entry: Entry): AssetLease {
    let released = false;
    return {
      name,
      bytes: entry.bytes,
      release: () => {
        if (released) return;
        released = true;
        if (entry.refs > 0) entry.refs -= 1;
        entry.lastUsed = ++this.clock;
        this.evict();
      },
    };
  }

  private evict(): void {
    while (this.entries.size > this.profile.maxEntries || this.bytes > this.profile.maxBytes) {
      let candidateName: string | undefined;
      let candidate: Entry | undefined;
      for (const [name, entry] of this.entries) {
        if (entry.refs !== 0) continue;
        if (!candidate || entry.lastUsed < candidate.lastUsed || (entry.lastUsed === candidate.lastUsed && entry.order < candidate.order)) {
          candidateName = name;
          candidate = entry;
        }
      }
      if (!candidateName || !candidate) break;
      this.entries.delete(candidateName);
      this.bytes -= candidate.bytes.byteLength;
    }
  }
}
