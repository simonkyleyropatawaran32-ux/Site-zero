import { User } from 'firebase/auth';
import {
  Timestamp,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import { MISSILE_SPECS, MissileTypeId } from './types';

export interface FacilitySaveSnapshot {
  progressPercent: number;
  cash: number;
  uraniumKg: number;
  generatorLevel: number;
  siloFuelLiters: number;
  fuelBufferLiters: number;
  fuelGenLevel: number;
  bunkerPassword: string | null;
  unlockedMissiles: MissileTypeId[];
  selectedMissileId: MissileTypeId;
  blastCount: number;
  hasEarnedCash: boolean;
  hasFueledSilo: boolean;
}

export interface CloudSaveRecord extends FacilitySaveSnapshot {
  updatedAtMs: number | null;
}

const VALID_MISSILE_IDS = new Set<MissileTypeId>(MISSILE_SPECS.map((m) => m.id));

function sanitizePayload(uid: string, raw: FacilitySaveSnapshot) {
  const unlocked = Array.from(
    new Set(
      raw.unlockedMissiles.filter((id): id is MissileTypeId =>
        VALID_MISSILE_IDS.has(id),
      ),
    ),
  ).slice(0, 4);
  if (!unlocked.includes('fission_mk1')) {
    unlocked.unshift('fission_mk1');
  }
  const finalUnlocked = unlocked.slice(0, 4);
  const selected: MissileTypeId = finalUnlocked.includes(raw.selectedMissileId)
    ? raw.selectedMissileId
    : 'fission_mk1';
  const pin =
    raw.bunkerPassword && /^[0-9]{4}$/.test(raw.bunkerPassword)
      ? raw.bunkerPassword
      : '';

  return {
    ownerId: uid,
    progressPercent: Math.max(0, Math.min(100, Math.round(raw.progressPercent))),
    cash: Math.max(0, Math.min(10000000, Math.round(raw.cash))),
    uraniumKg: Math.max(0, Math.min(1000, Math.round(raw.uraniumKg * 10) / 10)),
    generatorLevel: Math.max(1, Math.min(6, Math.floor(raw.generatorLevel))),
    siloFuelLiters: Math.max(
      0,
      Math.min(350, Math.round(raw.siloFuelLiters * 10) / 10),
    ),
    fuelBufferLiters: Math.max(
      0,
      Math.min(1000, Math.round(raw.fuelBufferLiters * 10) / 10),
    ),
    fuelGenLevel: Math.max(1, Math.min(6, Math.floor(raw.fuelGenLevel))),
    bunkerPassword: pin,
    unlockedMissiles: finalUnlocked,
    selectedMissileId: selected,
    blastCount: Math.max(0, Math.min(100000, Math.floor(raw.blastCount))),
    hasEarnedCash: Boolean(raw.hasEarnedCash),
    hasFueledSilo: Boolean(raw.hasFueledSilo),
  };
}

export async function ensureUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const safeName =
    (user.displayName || user.email?.split('@')[0] || 'Commander')
      .trim()
      .slice(0, 80) || 'Commander';

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName: safeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function fetchCloudSave(
  uid: string,
): Promise<CloudSaveRecord | null> {
  const savePath = `users/${uid}/saves/current`;
  const saveRef = doc(db, 'users', uid, 'saves', 'current');
  try {
    const snap = await getDoc(saveRef);
    if (!snap.exists()) return null;
    const d = snap.data();
    const unlockedRaw: MissileTypeId[] = Array.isArray(d.unlockedMissiles)
      ? d.unlockedMissiles.filter((id): id is MissileTypeId =>
          VALID_MISSILE_IDS.has(id as MissileTypeId),
        )
      : ['fission_mk1'];
    if (!unlockedRaw.includes('fission_mk1')) unlockedRaw.unshift('fission_mk1');
    const selected: MissileTypeId =
      typeof d.selectedMissileId === 'string' &&
      unlockedRaw.includes(d.selectedMissileId as MissileTypeId)
        ? (d.selectedMissileId as MissileTypeId)
        : 'fission_mk1';
    const updatedTs = d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : null;

    return {
      progressPercent:
        typeof d.progressPercent === 'number'
          ? Math.max(0, Math.min(100, Math.round(d.progressPercent)))
          : 0,
      cash: typeof d.cash === 'number' ? Math.max(0, d.cash) : 0,
      uraniumKg: typeof d.uraniumKg === 'number' ? Math.max(0, d.uraniumKg) : 0,
      generatorLevel:
        typeof d.generatorLevel === 'number'
          ? Math.max(1, Math.min(6, Math.floor(d.generatorLevel)))
          : 1,
      siloFuelLiters:
        typeof d.siloFuelLiters === 'number'
          ? Math.max(0, Math.min(350, d.siloFuelLiters))
          : 0,
      fuelBufferLiters:
        typeof d.fuelBufferLiters === 'number'
          ? Math.max(0, d.fuelBufferLiters)
          : 0,
      fuelGenLevel:
        typeof d.fuelGenLevel === 'number'
          ? Math.max(1, Math.min(6, Math.floor(d.fuelGenLevel)))
          : 1,
      bunkerPassword:
        typeof d.bunkerPassword === 'string' && /^[0-9]{4}$/.test(d.bunkerPassword)
          ? d.bunkerPassword
          : null,
      unlockedMissiles: unlockedRaw.slice(0, 4),
      selectedMissileId: selected,
      blastCount:
        typeof d.blastCount === 'number' ? Math.max(0, Math.floor(d.blastCount)) : 0,
      hasEarnedCash: Boolean(d.hasEarnedCash),
      hasFueledSilo: Boolean(d.hasFueledSilo),
      updatedAtMs: updatedTs,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, savePath);
  }
}

export async function saveFacilityProgress(
  user: User,
  snapshot: FacilitySaveSnapshot,
): Promise<CloudSaveRecord> {
  await ensureUserProfile(user);
  const savePath = `users/${user.uid}/saves/current`;
  const saveRef = doc(db, 'users', user.uid, 'saves', 'current');
  const sanitized = sanitizePayload(user.uid, snapshot);

  try {
    const existingSnap = await getDoc(saveRef);
    if (!existingSnap.exists()) {
      await setDoc(saveRef, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { ownerId: _ignored, ...mutableFields } = sanitized;
      await updateDoc(saveRef, {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ...sanitized,
      bunkerPassword:
        sanitized.bunkerPassword.length === 4 ? sanitized.bunkerPassword : null,
      updatedAtMs: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, savePath);
  }
}

export async function deleteCloudSave(uid: string): Promise<void> {
  const savePath = `users/${uid}/saves/current`;
  const saveRef = doc(db, 'users', uid, 'saves', 'current');
  try {
    await deleteDoc(saveRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, savePath);
  }
}
