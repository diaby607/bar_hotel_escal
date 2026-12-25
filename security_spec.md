# Security Specification — Shared Real-Time Shop Sync

## 1. Data Invariants

1. **Master Gate & Verified Identity**: Every read and write under `/shops/{shopId}` requires a Firebase-authenticated user with `request.auth.token.email_verified == true`.
2. **Role Separation**:
   - **Global Admin** (`diaby607622@gmail.com` verified or present in `/admins/{uid}`): Full read/write across shop settings, admin secret config, secondary local accounts, authorized Google emails, catalog, sales, stock, expenses, and cash deposits.
   - **Authorized Shop Member** (verified email SHA-256 hash exists in `/shops/{shopId}/authorizedEmails/{emailHash}`): Live read/write on operational collections (`produits`, `categories`, `ventes`, `mouvementsStock`, `depenses`, `apportsCaisse`) and read-only on `meta/parametres`. Strictly blocked from reading or writing `/secrets/*`, `/utilisateurs/*`, `/admins/*`, and modifying `/authorizedEmails/*`.
3. **Path & Payload Hardening**:
   - Every single-document operation (`get`, `create`, `update`, `delete`) validates `isValidId(docId)` matching `^[a-zA-Z0-9_\-]+$` (max 128 chars).
   - Every subcollection document carries an immutable `shopId` matching the parent path wildcard `{shopId}`.
   - Every string field enforces `.size() <= MAX` matching `firebase-blueprint.json`.
   - Every array field (`lignes`, `paiementsCredit`) enforces `.size() <= 100` and checks the type of its first element when non-empty.
4. **Server Temporal Integrity**: `createdAt` and `updatedAt` fields must equal `request.time` on creation/update; `createdAt` and `ownerId` / `addedBy` / `shopId` / `id` are immutable after creation.
5. **No Blanket Reads or Unauthenticated Access**: Default catch-all denies everything; `allow list` checks `resource.data.shopId == shopId` together with `isShopMember(shopId)` / `isAdmin()`.

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Unauthenticated Product Write**: `create /shops/principal/produits/p1` with `auth == null` → `PERMISSION_DENIED`.
2. **Unverified Email Spoofing**: `create /shops/principal/produits/p1` with `email: "diaby607622@gmail.com"`, `email_verified: false` → `PERMISSION_DENIED`.
3. **Unauthorized Verified Stranger**: `list /shops/principal/ventes` with `email: "stranger@example.com"`, `email_verified: true` (not in `authorizedEmails`) → `PERMISSION_DENIED`.
4. **Shadow Field Injection**: `create /shops/principal/produits/p1` containing extra ghost key `isAdmin: true` → `PERMISSION_DENIED` (`hasOnly` rejection).
5. **ID Poisoning**: `create /shops/principal/produits/` with ID `"bad/id$with spaces"` or 200-char string → `PERMISSION_DENIED` (`isValidId` rejection).
6. **Non-Admin Reading Local Passwords**: `get /shops/principal/utilisateurs/u1` as authorized `caissier` → `PERMISSION_DENIED`.
7. **Non-Admin Reading Admin Master Code**: `get /shops/principal/secrets/adminConfig` as authorized `caissier` → `PERMISSION_DENIED`.
8. **Privilege Self-Escalation**: `create /shops/principal/authorizedEmails/{selfHash}` as authorized `caissier` → `PERMISSION_DENIED`.
9. **Value Poisoning on Update**: `update /shops/principal/produits/p1` with `{ stock: "unlimited" }` or `{ prixVente: -100 }` → `PERMISSION_DENIED`.
10. **Cross-Shop `shopId` Forgery**: `create /shops/principal/depenses/d1` with `shopId: "other"` → `PERMISSION_DENIED`.
11. **Unbounded Array Bomb**: `create /shops/principal/ventes/v1` with 150 items in `lignes` → `PERMISSION_DENIED`.
12. **Client Timestamp Forgery**: `create /shops/principal/depenses/d1` with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` → `PERMISSION_DENIED`.
