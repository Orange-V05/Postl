import { collection, getDocs, query, where, Firestore } from 'firebase/firestore';

type WithCreatedAt = { createdAt?: { toMillis?: () => number } | null };

function millis(value: WithCreatedAt['createdAt']): number {
  return value && typeof value.toMillis === 'function' ? value.toMillis() : 0;
}

/**
 * Loads the signed-in user's documents from a collection, newest first.
 * Sorting happens on the client so the query needs no composite index.
 */
export async function loadOwnedDocs<T>(db: Firestore, collectionName: string, uid: string): Promise<(T & { id: string })[]> {
  const snap = await getDocs(query(collection(db, collectionName), where('userId', '==', uid)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as T) }))
    .sort((a, b) => millis((b as WithCreatedAt).createdAt) - millis((a as WithCreatedAt).createdAt));
}
