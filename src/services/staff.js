// Staff accounts. The list and the claim change live on the Store's server
// (/api/admin/users) because custom claims can only be set with the Admin SDK.

import { storeApi } from "./storeApi";

export async function fetchStaff() {
  const { users } = await storeApi.getJson("/admin/users");
  return users ?? [];
}

/** Grant or revoke the `admin` claim. Returns the updated account. */
export async function setAdminClaim(uid, admin) {
  const { user } = await storeApi.postJson("/admin/users", { uid, admin });
  return user;
}
