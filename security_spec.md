# Security Specification & Threat Model — Site Zero Cloud Accounts

## 1. Data Invariants
1. Every document under `/users/{userId}` is strictly private to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. Every cloud save under `/users/{userId}/saves/{saveId}` requires the parent `/users/{userId}` document to exist (`exists(...)`), and `ownerId` must match `request.auth.uid` on creation and remain immutable on update.
3. No unauthenticated user or other user may read, list, create, update, or delete another user's profile or facility save.
4. All numeric progress fields (`progressPercent`, `cash`, `uraniumKg`, `generatorLevel`, `siloFuelLiters`, `fuelBufferLiters`, `fuelGenLevel`, `blastCount`) are strictly type- and range-bounded; `unlockedMissiles` is bounded to `<= 4` items and allowlisted IDs only; `bunkerPassword` matches `^(\\d{4})?$`; `createdAt` and `updatedAt` must equal server `request.time`.
5. No blanket `list` access is granted on `/users` or `/users/{userId}/saves`.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/uid1/saves/current`.
2. Authenticated user `uid2` attempting `get` or `update` on `/users/uid1/saves/current`.
3. Spoofed identity: `uid1` creating `/users/uid1/saves/current` with `ownerId: "uid2"`.
4. Unverified email user (`email_verified: false`) attempting to create `/users/uid1`.
5. Shadow field injection: adding `isAdmin: true` or `extraField: "hack"` to `FacilitySave`.
6. Client timestamp forgery: setting `createdAt` or `updatedAt` to a past/future string instead of `request.time`.
7. Mutable ownership/creation time: changing `ownerId` or `createdAt` during `update`.
8. Unbounded string / ID poisoning: 500-char `saveId` or `displayName` exceeding 80 chars.
9. Invalid PIN format: `bunkerPassword: "abcd"` or `"12345"`.
10. Array poisoning: `unlockedMissiles: ["fission_mk1", "invalid_nuke"]` or 10 elements.
11. Negative/overflow resources: `cash: -500` or `siloFuelLiters: 999999`.
12. Orphaned save write: creating `/users/uid1/saves/current` when `/users/uid1` does not exist.
