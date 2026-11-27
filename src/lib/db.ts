import Dexie, { type EntityTable } from "dexie";
import type { ActivityRecord } from "@/types/activity";

export type { ActivityRecord };

// indexed fields only — remaining fields are stored but not indexed
const ACTIVITY_SCHEMA = "++id, txHash, from, to, chainId, type, timestamp";

// The database's previous name. Its activity history is moved into WalletDb
// the first time WalletDb opens, then it is deleted.
const LEGACY_DB_NAME = "UmWalletDb";

class WalletDb extends Dexie {
  activity!: EntityTable<ActivityRecord, "id">;

  constructor() {
    super("WalletDb");
    this.version(1).stores({ activity: ACTIVITY_SCHEMA });
    // "ready" runs once the database opens, before any query. Queries inside
    // it must use the handle it's given: the db itself isn't ready yet.
    this.on("ready", (vipDb) =>
      moveLegacyActivity(vipDb).catch((err) =>
        console.warn(`Could not move activity history out of ${LEGACY_DB_NAME}`, err),
      ),
    );
  }
}

async function moveLegacyActivity(vipDb: Dexie) {
  if (!(await Dexie.exists(LEGACY_DB_NAME))) return;

  const legacy = new Dexie(LEGACY_DB_NAME);
  legacy.version(1).stores({ activity: ACTIVITY_SCHEMA });
  try {
    const activity = vipDb.table("activity");
    // Skip the copy if WalletDb already has activity: an earlier run copied it
    // but couldn't delete the legacy database. bulkPut keeps the ids, so two
    // pages doing this at once write the same rows.
    if ((await activity.count()) === 0) {
      await activity.bulkPut(await legacy.table("activity").toArray());
    }
  } finally {
    legacy.close();
  }
  await Dexie.delete(LEGACY_DB_NAME);
}

export const db = new WalletDb();
