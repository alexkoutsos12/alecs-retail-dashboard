// Owner-only access for the Employee Review (HR) module.
//
// SECURITY: These UIDs are the ONLY accounts that may see or touch HR data
// (compensation, performance, retirement). Being a dashboard `admin` does NOT
// grant access — the gate is purely by Firebase Auth uid. This list must be
// kept in sync with the isHrOwner() function in firestore.rules (the real,
// server-enforced lock). The checks in the app are a convenience layer on top.
//
// An EMPTY list means nobody can access the module — the safe default until
// the real UIDs are filled in. To activate: paste each owner's Firebase Auth
// uid (Firebase Console → Authentication → Users → "User UID" column) below,
// then update firestore.rules to match and paste it into the console.

export const HR_OWNER_UIDS: string[] = [
  "lkjGb5hhKfa4101XrCDWwIoD1md2", // Alex Koutsos
  "t9CrdZaTrCY02va9gLkWmERU5Ka2", // John Koutsos
];

export function isHrOwner(uid: string | null | undefined): boolean {
  return !!uid && HR_OWNER_UIDS.includes(uid);
}
