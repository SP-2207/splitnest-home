import { getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app'
import {
  getAuth,
  signInAnonymously,
  type Auth,
} from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore'
import type { Expense, Group, Member, Settlement } from './domain'

export interface FirebaseClient {
  auth: Auth
  db: Firestore
}

export function createFirebaseClient(config: FirebaseOptions | null) {
  if (!config) return null
  const app = getApps().length > 0 ? getApp() : initializeApp(config)
  return { auth: getAuth(app), db: getFirestore(app) }
}

export function beginAnonymousSession(client: FirebaseClient) {
  return signInAnonymously(client.auth)
}

export function subscribeToSpace(
  client: FirebaseClient,
  spaceId: string,
  onUpdate: (group: Group) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  if (!/^[\da-f-]{36}$/i.test(spaceId)) {
    onError(new Error('This invite link is invalid.'))
    return () => undefined
  }

  const spaceRef = doc(client.db, 'spaces', spaceId)
  let metadata: { name: string; kind: Group['kind'] } | undefined
  let members: Member[] | undefined
  let expenses: Expense[] | undefined
  let settlements: Settlement[] | undefined

  function emitGroup() {
    if (!metadata || !members || !expenses || !settlements) return
    onUpdate({ id: spaceId, ...metadata, members, expenses, settlements })
  }

  const unsubscribers = [
    onSnapshot(spaceRef, (snapshot) => {
      if (!snapshot.exists()) {
        onError(new Error('This shared space could not be found. Check the invite link.'))
        return
      }
      const data = snapshot.data()
      if ((data.kind !== 'Trip' && data.kind !== 'Household') || typeof data.name !== 'string') {
        onError(new Error('This shared space has invalid data.'))
        return
      }
      metadata = { name: data.name, kind: data.kind }
      emitGroup()
    }, onSnapshotError(onError)),
    onSnapshot(collection(client.db, 'spaces', spaceId, 'members'), (snapshot) => {
      members = snapshot.docs.map((memberSnapshot) => ({
        id: memberSnapshot.id,
        name: memberSnapshot.data().name,
        archived: memberSnapshot.data().archived === true,
      }))
      emitGroup()
    }, onSnapshotError(onError)),
    onSnapshot(collection(client.db, 'spaces', spaceId, 'expenses'), (snapshot) => {
      expenses = snapshot.docs.map((expenseSnapshot) => ({
        ...expenseSnapshot.data(),
        id: expenseSnapshot.id,
      } as Expense))
      emitGroup()
    }, onSnapshotError(onError)),
    onSnapshot(collection(client.db, 'spaces', spaceId, 'settlements'), (snapshot) => {
      settlements = snapshot.docs.map((settlementSnapshot) => ({
        ...settlementSnapshot.data(),
        id: settlementSnapshot.id,
      } as Settlement))
      emitGroup()
    }, onSnapshotError(onError)),
  ]

  return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
}

function onSnapshotError(onError: (error: Error) => void) {
  return (error: Error) => onError(error)
}

export async function createCloudSpace(client: FirebaseClient, group: Group) {
  const batch = writeBatch(client.db)
  batch.set(doc(client.db, 'spaces', group.id), { name: group.name, kind: group.kind })
  for (const member of group.members) {
    batch.set(doc(client.db, 'spaces', group.id, 'members', member.id), member)
  }
  for (const expense of group.expenses) {
    batch.set(doc(client.db, 'spaces', group.id, 'expenses', expense.id), expense)
  }
  for (const settlement of group.settlements) {
    batch.set(doc(client.db, 'spaces', group.id, 'settlements', settlement.id), settlement)
  }
  await batch.commit()
}

export async function syncCloudSpace(client: FirebaseClient, before: Group, after: Group) {
  const batch = writeBatch(client.db)
  let operations = 0
  const spaceRef = doc(client.db, 'spaces', after.id)

  if (before.name !== after.name || before.kind !== after.kind) {
    batch.set(spaceRef, { name: after.name, kind: after.kind }, { merge: true })
    operations += 1
  }

  operations += addChangedDocuments(batch, client, after.id, 'members', before.members, after.members)
  operations += addChangedDocuments(batch, client, after.id, 'expenses', before.expenses, after.expenses)
  operations += addChangedDocuments(batch, client, after.id, 'settlements', before.settlements, after.settlements)

  if (operations > 0) await batch.commit()
}

function addChangedDocuments<T extends { id: string }>(
  batch: ReturnType<typeof writeBatch>,
  client: FirebaseClient,
  spaceId: string,
  collectionName: 'members' | 'expenses' | 'settlements',
  before: T[],
  after: T[],
) {
  const beforeById = new Map(before.map((item) => [item.id, item]))
  const afterById = new Map(after.map((item) => [item.id, item]))
  let operations = 0

  for (const item of before) {
    if (!afterById.has(item.id)) {
      batch.delete(doc(client.db, 'spaces', spaceId, collectionName, item.id))
      operations += 1
    }
  }
  for (const item of after) {
    const previous = beforeById.get(item.id)
    if (!previous || JSON.stringify(previous) !== JSON.stringify(item)) {
      batch.set(doc(client.db, 'spaces', spaceId, collectionName, item.id), item)
      operations += 1
    }
  }
  return operations
}

export async function deleteCloudSpace(client: FirebaseClient, spaceId: string) {
  const collectionNames = ['members', 'expenses', 'settlements'] as const
  for (const collectionName of collectionNames) {
    const snapshots = await getDocs(query(collection(client.db, 'spaces', spaceId, collectionName)))
    for (let index = 0; index < snapshots.docs.length; index += 450) {
      const batch = writeBatch(client.db)
      for (const snapshot of snapshots.docs.slice(index, index + 450)) batch.delete(snapshot.ref)
      await batch.commit()
    }
  }
  await deleteDoc(doc(client.db, 'spaces', spaceId))
}
