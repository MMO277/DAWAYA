/**
 * Intent-loaded Firestore surface for public-route modules.
 *
 * Public pages (home / medicine / medicines) import profile, schedule,
 * catalogue and drug-database helpers for their local behaviour. Those
 * helpers used to statically import firebase/firestore, so every anonymous
 * visitor downloaded the Firestore SDK before the page was usable. This
 * module exposes the small subset those helpers use, but only dynamic-
 * imports the SDK when a cloud read/write/listener is actually requested
 * (signed-in profile, favourites, order/admin flows).
 */
import { configured } from './firebaseConfig';

export { configured };

/** Opaque handle: truthy when configured, never the real Firestore instance. */
export const db: any = configured ? { __lazyFirestore: true } : null;
/** Auth is owned by authContext (intent-loaded); no eager currentUser here. */
export const auth: any = {
  currentUser: null,
  onAuthStateChanged(callback: any): () => void {
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;
    void import('./firebaseClient')
      .then(({ loadFirebaseAuth }) => loadFirebaseAuth())
      .then((c) => {
        if (!c || cancelled) return;
        unsubscribe = c.authMod.onAuthStateChanged(c.auth, (user: any) => {
          auth.currentUser = user;
          callback(user);
        });
        if (cancelled) unsubscribe?.();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  },
};

export type Unsubscribe = () => void;

type Ref = { __lazyPath: string[] };
type QuerySpec = { __lazyQuery: { path: string[]; constraints: any[] } };

async function client() {
  const { loadFirebaseFirestore } = await import('./firebaseClient');
  const c = await loadFirebaseFirestore();
  if (!c) throw new Error('Firestore is not configured');
  return c;
}

function resolveSentinels(value: any, firestoreMod: any): any {
  if (value && typeof value === 'object') {
    if (value.__lazyServerTimestamp) return firestoreMod.serverTimestamp();
    if (value.__lazyDeleteField) return firestoreMod.deleteField();
    if (Array.isArray(value)) return value.map((v) => resolveSentinels(v, firestoreMod));
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveSentinels(v, firestoreMod);
    return out;
  }
  return value;
}

export function serverTimestamp(): any {
  return { __lazyServerTimestamp: true };
}

export function doc(_db: any, ...path: string[]): any {
  return { __lazyPath: path } as Ref;
}

export function collection(_db: any, ...path: string[]): any {
  return { __lazyPath: path } as Ref;
}

export function where(field: string, op: string, value: any): any {
  return { __lazyWhere: [field, op, value] };
}

export function orderBy(field: string, direction?: string): any {
  return { __lazyOrderBy: [field, direction] };
}

export function limit(n: number): any {
  return { __lazyLimit: n };
}

export function query(ref: Ref, ...constraints: any[]): any {
  return { __lazyQuery: { path: ref.__lazyPath, constraints } } as QuerySpec;
}

async function realRef(c: any, ref: Ref | QuerySpec): Promise<any> {
  const m = c.firestoreMod;
  if ((ref as QuerySpec).__lazyQuery) {
    const { path, constraints } = (ref as QuerySpec).__lazyQuery;
    const realConstraints = constraints.map((con) => {
      if (con.__lazyWhere) { const [f, op, v] = con.__lazyWhere; return m.where(f?.__lazyDocumentId ? m.documentId() : f, op, v); }
      if (con.__lazyOrderBy) return m.orderBy(...con.__lazyOrderBy);
      if (con.__lazyLimit) return m.limit(con.__lazyLimit);
      return con;
    });
    return m.query(m.collection(c.db, ...path), ...realConstraints);
  }
  return m.doc(c.db, ...(ref as Ref).__lazyPath);
}

export async function getDoc(ref: Ref): Promise<any> {
  const c = await client();
  return c.firestoreMod.getDoc(await realRef(c, ref));
}

export async function getDocs(ref: Ref | QuerySpec): Promise<any> {
  const c = await client();
  return c.firestoreMod.getDocs(await realRef(c, ref));
}

export async function setDoc(ref: Ref, data: any, options?: any): Promise<void> {
  const c = await client();
  return c.firestoreMod.setDoc(
    await realRef(c, ref),
    resolveSentinels(data, c.firestoreMod),
    options,
  );
}

export async function updateDoc(ref: Ref, data: any): Promise<void> {
  const c = await client();
  return c.firestoreMod.updateDoc(
    await realRef(c, ref),
    resolveSentinels(data, c.firestoreMod),
  );
}

export async function deleteDoc(ref: Ref): Promise<void> {
  const c = await client();
  return c.firestoreMod.deleteDoc(await realRef(c, ref));
}

export async function addDoc(ref: Ref, data: any): Promise<any> {
  const c = await client();
  const m = c.firestoreMod;
  return m.addDoc(m.collection(c.db, ...ref.__lazyPath), resolveSentinels(data, m));
}

export function onSnapshot(ref: Ref | QuerySpec, onNext: any, onError?: any): () => void {
  let unsubscribe: (() => void) | null = null;
  let cancelled = false;
  void (async () => {
    try {
      const c = await client();
      if (cancelled) return;
      unsubscribe = c.firestoreMod.onSnapshot(await realRef(c, ref), onNext, onError);
      if (cancelled) unsubscribe?.();
    } catch (err) {
      if (!cancelled) onError?.(err);
    }
  })();
  return () => {
    cancelled = true;
    unsubscribe?.();
  };
}

export function writeBatch(_db: any): any {
  const ops: { ref: Ref; data: any; options?: any }[] = [];
  const batch: any = {
    set(ref: Ref, data: any, options?: any): any {
      ops.push({ ref, data, options });
      return batch;
    },
    async commit(): Promise<void> {
      const c = await client();
      const real = c.firestoreMod.writeBatch(c.db);
      for (const op of ops) {
        const ref = await realRef(c, op.ref);
        const data = resolveSentinels(op.data, c.firestoreMod);
        if (op.options === undefined) real.set(ref, data);
        else real.set(ref, data, op.options);
      }
      return real.commit();
    },
  };
  return batch;
}

export async function runTransaction(_db: any, updateFunction: any): Promise<any> {
  const c = await client();
  return c.firestoreMod.runTransaction(c.db, updateFunction);
}

export function deleteField(): any {
  return { __lazyDeleteField: true };
}

export function documentId(): any {
  return { __lazyDocumentId: true };
}
