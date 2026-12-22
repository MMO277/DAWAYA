import { doc, getDoc, serverTimestamp, setDoc } from './firestoreLazy';
import { configured, db } from './firestoreLazy';

/**
 * The customer's delivery details (mobile number + delivery address).
 *
 * These belong to the person, not to the device. They are written to
 * `users/{uid}` in Firestore so that signing out, removing the account and
 * adding it back (or signing in on another phone) brings them back, and the
 * cart can fill them in without asking again.
 */
export interface CustomerDeliveryProfile {
  phone: string;
  address: string;
}

const LOCAL_KEY_PREFIX = 'dawaya_delivery_profile_v1_';
const MAX_PHONE_LENGTH = 20;
const MAX_ADDRESS_LENGTH = 240;

function localKey(uid: string): string {
  return `${LOCAL_KEY_PREFIX}${uid}`;
}

function cleanProfile(input?: Partial<CustomerDeliveryProfile> | null): CustomerDeliveryProfile {
  return {
    phone: String(input?.phone ?? '').trim().slice(0, MAX_PHONE_LENGTH),
    address: String(input?.address ?? '').trim().slice(0, MAX_ADDRESS_LENGTH),
  };
}

/** The last copy this device saw for this account, shown while the account copy loads. */
export function readLocalDeliveryProfile(uid: string): CustomerDeliveryProfile | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(localKey(uid));
    if (!raw) return null;
    const profile = cleanProfile(JSON.parse(raw) as Partial<CustomerDeliveryProfile>);
    return profile.phone || profile.address ? profile : null;
  } catch {
    return null;
  }
}

export function writeLocalDeliveryProfile(uid: string, input: Partial<CustomerDeliveryProfile>): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    localStorage.setItem(localKey(uid), JSON.stringify(cleanProfile(input)));
  } catch {
    /* ignore quota errors */
  }
}

/** Reads the copy stored on the account itself. */
export async function loadDeliveryProfileFromAccount(
  uid: string
): Promise<CustomerDeliveryProfile | null> {
  if (!uid || !configured || !db) return null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as { deliveryProfile?: Partial<CustomerDeliveryProfile> } | undefined;
    const profile = cleanProfile(data?.deliveryProfile);
    return profile.phone || profile.address ? profile : null;
  } catch (err) {
    console.error('[DAWAYA] delivery profile read from account failed:', err);
    return null;
  }
}

/**
 * Writes the details onto the account. Returns false when the write did not go
 * through, so the screen can say the details are only on this device.
 */
export async function saveDeliveryProfileToAccount(
  uid: string,
  input: Partial<CustomerDeliveryProfile>
): Promise<boolean> {
  if (!uid || !configured || !db) return false;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        deliveryProfile: cleanProfile(input),
        deliveryProfileUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return true;
  } catch (err) {
    console.error('[DAWAYA] delivery profile save to account failed:', err);
    return false;
  }
}
