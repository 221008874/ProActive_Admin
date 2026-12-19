// Report data for the panel.
//
// The heavy lifting already happens on the Store's server: the nightly rollup
// cron writes stats_daily (orders, cancelled, revenue, items, couponUses) for
// each Egypt day. The panel reads those documents plus the product counters,
// so opening Reports costs a handful of reads rather than a scan of every
// order.

import { collection, getDocs } from "firebase/firestore";
import { db } from "./firebase";
import { sortStats } from "./reportLogic";

export async function fetchStatsDaily() {
  const snap = await getDocs(collection(db, "stats_daily"));
  // The document id is the day key; the stored `key` should match it.
  return sortStats(snap.docs.map((d) => {
    const data = d.data();
    return { id: d.id, ...data, key: data.key ?? d.id };
  }));
}
