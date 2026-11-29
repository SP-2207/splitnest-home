import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import './App.css'
import {
  buildShares,
  CURRENCY_OPTIONS,
  createId,
  formatMoney,
  formatMoneyInput,
  getBalances,
  getCurrencyDigits,
  getGroupTotals,
  getMemberBreakdowns,
  getTransfers,
  loadGroups,
  loadMemberSelections,
  loadSharedIds,
  normalizeGroup,
  parseMoneyToMinorUnits,
  SETTLEMENT_METHOD_OPTIONS,
  SHARED_IDS_KEY,
  STORAGE_KEY,
  MEMBER_SELECTIONS_KEY,
  type Expense,
  type Group,
  type GroupKind,
  type Member,
  type Settlement,
  type SettlementMethod,
  type SplitMethod,
  type Transfer,
} from './domain'
import type { FirebaseClient } from './firebase-client'

type ModalName = 'group' | 'expense' | 'members' | 'delete-expense' | 'settlement' | 'record-payment' | 'delete-settlement' | 'share' | 'member-select' | null
type SyncStatus = 'local' | 'connecting' | 'ready' | 'error'
type FirebaseApi = typeof import('./firebase-client')

function getInviteSpaceId() {
  return new URLSearchParams(window.location.search).get('space')
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${date}T12:00:00`))
}

function getLocalDateInputValue() {
  const date = new Date()
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 10)
}

function formatPercentage(basisPoints: number) {
  return (basisPoints / 100).toFixed(2).replace(/\.?0+$/, '')
}

function Icon({
  name,
  size = 18,
}: {
  name: 'plus' | 'home' | 'plane' | 'receipt' | 'users' | 'arrow' | 'sparkle' | 'close' | 'edit' | 'link' | 'chevron'
  size?: number
}) {
  const shared = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  }

  switch (name) {
    case 'plus':
      return <svg {...shared}><path d="M12 5v14M5 12h14" /></svg>
    case 'home':
      return <svg {...shared}><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></svg>
    case 'plane':
      return <svg {...shared}><path d="m3 11 18-8-8 18-2-8-8-2Z" /><path d="m11 13 5-5" /></svg>
    case 'receipt':
      return <svg {...shared}><path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Z" /><path d="M9 8h6M9 12h6M9 16h2" /></svg>
    case 'users':
      return <svg {...shared}><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
    case 'arrow':
      return <svg {...shared}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
    case 'sparkle':
      return <svg {...shared}><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1 2.5 2.5 1-2.5 1L19 21l-1-2.5-2.5-1 2.5-1 1-2.5Z" /></svg>
    case 'close':
      return <svg {...shared}><path d="m18 6-12 12M6 6l12 12" /></svg>
    case 'edit':
      return <svg {...shared}><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z" /></svg>
    case 'link':
      return <svg {...shared}><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1" /><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1" /></svg>
    case 'chevron':
      return <svg {...shared}><path d="m9 18 6-6-6-6" /></svg>
  }
}

function Avatar({ name, index = 0, small = false }: { name: string; index?: number; small?: boolean }) {
  const color = ['sage', 'peach', 'blue', 'lilac', 'yellow'][index % 5]
  return <span className={`avatar avatar-${color}${small ? ' avatar-small' : ''}`} title={name}>{name.trim().charAt(0).toUpperCase()}</span>
}

const firebaseConfig = __SPLITNEST_FIREBASE_CONFIG__

function App() {
  const [groups, setGroups] = useState<Group[]>(loadGroups)
  const groupsRef = useRef(groups)
  const [sharedGroupIds, setSharedGroupIds] = useState<string[]>(loadSharedIds)
  const sharedIdsRef = useRef(sharedGroupIds)
  const [memberSelections, setMemberSelections] = useState<Record<string, string>>(loadMemberSelections)
  const [inviteSpaceId] = useState(getInviteSpaceId)
  const [activeGroupId, setActiveGroupId] = useState<string | null>(inviteSpaceId)
  const [modal, setModal] = useState<ModalName>(null)
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null)
  const [expenseToDelete, setExpenseToDelete] = useState<Expense | null>(null)
  const [editingSettlementId, setEditingSettlementId] = useState<string | null>(null)
  const [settlementToDelete, setSettlementToDelete] = useState<Settlement | null>(null)
  const [selectedTransfer, setSelectedTransfer] = useState<Transfer | null>(null)
  const [shareUrl, setShareUrl] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [firebaseApi, setFirebaseApi] = useState<FirebaseApi | null>(null)
  const [firebaseClient, setFirebaseClient] = useState<FirebaseClient | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(firebaseConfig ? 'connecting' : 'local')

  const activeGroup = groups.find((group) => group.id === activeGroupId) ?? null
  const isShared = activeGroup ? sharedGroupIds.includes(activeGroup.id) : false
  const activeMembers = activeGroup?.members.filter((member) => !member.archived) ?? []
  const savedMemberId = activeGroup ? memberSelections[activeGroup.id] : undefined
  const activeMember = activeGroup
    ? activeGroup.members.find((member) => member.id === savedMemberId && !member.archived)
      ?? (isShared ? undefined : activeMembers[0])
    : undefined
  const balances = useMemo(() => activeGroup ? getBalances(activeGroup) : {}, [activeGroup])
  const transfers = useMemo(() => activeGroup ? getTransfers(activeGroup) : [], [activeGroup])
  const groupTotals = useMemo(() => activeGroup ? getGroupTotals(activeGroup) : {}, [activeGroup])
  const editingExpense = activeGroup?.expenses.find((expense) => expense.id === editingExpenseId)
  const editingSettlement = activeGroup?.settlements.find((settlement) => settlement.id === editingSettlementId)

  function storeGroups(nextGroups: Group[]) {
    groupsRef.current = nextGroups
    setGroups(nextGroups)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextGroups))
      setErrorMessage('')
    } catch (error) {
      console.error('Could not save spaces on this device.', error)
      setErrorMessage('Your changes could not be saved on this device. Check your browser storage settings.')
    }
  }

  function rememberSharedSpace(spaceId: string) {
    if (sharedIdsRef.current.includes(spaceId)) return
    const next = [...new Set([...sharedIdsRef.current, spaceId])]
    sharedIdsRef.current = next
    setSharedGroupIds(next)
    try {
      localStorage.setItem(SHARED_IDS_KEY, JSON.stringify(next))
    } catch (error) {
      console.error('Could not remember the shared space on this device.', error)
      setErrorMessage('This space is shared, but this device could not remember it. Save the invite link.')
    }
  }

  function forgetSharedSpace(spaceId: string) {
    const next = sharedIdsRef.current.filter((id) => id !== spaceId)
    sharedIdsRef.current = next
    setSharedGroupIds(next)
    try {
      localStorage.setItem(SHARED_IDS_KEY, JSON.stringify(next))
    } catch (error) {
      console.error('Could not update saved shared spaces.', error)
      setErrorMessage('The space was removed, but this device could not update its saved shared spaces.')
    }
  }

  function storeMemberSelections(next: Record<string, string>) {
    setMemberSelections(next)
    try {
      localStorage.setItem(MEMBER_SELECTIONS_KEY, JSON.stringify(next))
    } catch (error) {
      console.error('Could not save the selected member.', error)
      setErrorMessage('Your member selection could not be remembered on this device.')
    }
  }

  function acceptRemoteGroup(remoteGroup: Group) {
    const normalized = normalizeGroup(remoteGroup)
    storeGroups([
      ...groupsRef.current.filter((group) => group.id !== normalized.id),
      normalized,
    ])
    rememberSharedSpace(normalized.id)
  }

  useEffect(() => {
    if (!firebaseConfig) return
    let cancelled = false
    void import('./firebase-client')
      .then(async (api) => {
        const client = api.createFirebaseClient(firebaseConfig)
        if (!client) throw new Error('Firebase configuration is incomplete.')
        if (cancelled) return
        setFirebaseApi(api)
        setFirebaseClient(client)
        await api.beginAnonymousSession(client)
      })
      .then(() => {
        if (!cancelled) setSyncStatus('ready')
      })
      .catch((error: unknown) => {
        console.error('Firebase sign-in failed.', error)
        if (!cancelled) {
          setSyncStatus('error')
          setErrorMessage('Could not connect to Firebase. Check the Firebase setup and try again.')
        }
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
      if (!firebaseClient || !firebaseApi || syncStatus !== 'ready') return
    const spaceIds = [...new Set([
      ...sharedGroupIds,
      ...(inviteSpaceId ? [inviteSpaceId] : []),
    ])]
    const unsubscribe = spaceIds.map((spaceId) => firebaseApi.subscribeToSpace(
      firebaseClient,
      spaceId,
      acceptRemoteGroup,
      (error) => {
        console.error(`Could not sync shared space ${spaceId}.`, error)
        setErrorMessage(error.message || 'A shared space could not be synchronized.')
      },
    ))
    return () => unsubscribe.forEach((stop) => stop())
  }, [firebaseApi, firebaseClient, syncStatus, sharedGroupIds, inviteSpaceId])

  function setCurrentSpace(spaceId: string | null) {
    setActiveGroupId(spaceId)
    const url = new URL(window.location.href)
    if (spaceId && sharedIdsRef.current.includes(spaceId)) url.searchParams.set('space', spaceId)
    else url.searchParams.delete('space')
    window.history.replaceState({}, '', url.toString())
  }

  function chooseMember(spaceId: string, memberId: string) {
    storeMemberSelections({ ...memberSelections, [spaceId]: memberId })
    setModal(null)
  }

  function changeGroup(before: Group, after: Group) {
    const nextGroups = groupsRef.current.map((group) => group.id === before.id ? after : group)
    storeGroups(nextGroups)
    if (!sharedIdsRef.current.includes(after.id)) return true
    if (!firebaseClient || !firebaseApi || syncStatus !== 'ready') {
      setErrorMessage('This space is shared, but Firebase is not connected. Your edit is saved on this device only.')
      return true
    }
    void firebaseApi?.syncCloudSpace(firebaseClient, before, after).catch((error: unknown) => {
      console.error('Could not synchronize a space change.', error)
      setErrorMessage('Your change is saved on this device, but could not be synchronized. Check your connection and retry.')
    })
    return true
  }

  function updateActiveGroup(update: (group: Group) => Group) {
    if (!activeGroup) return false
    return changeGroup(activeGroup, update(activeGroup))
  }

  function createGroup(name: string, kind: GroupKind, memberNames: string[]) {
    const members = memberNames.map((memberName) => ({ id: createId(), name: memberName }))
    const group: Group = { id: createId(), name, kind, members, expenses: [], settlements: [] }
    storeGroups([...groupsRef.current, group])
    storeMemberSelections({ ...memberSelections, [group.id]: members[0].id })
    setCurrentSpace(group.id)
    setModal(null)
  }

  function saveExpense(expense: Expense) {
    if (!activeGroup) return
    const before = activeGroup
    const exists = before.expenses.some((item) => item.id === expense.id)
    const expenses = exists
      ? before.expenses.map((item) => item.id === expense.id ? expense : item)
      : [expense, ...before.expenses]
    changeGroup(before, { ...before, expenses })
    setEditingExpenseId(null)
    setModal(null)
  }

  function openRecordPayment(transfer?: Transfer) {
    setSelectedTransfer(transfer ?? null)
    setEditingSettlementId(null)
    setModal('record-payment')
  }

  function saveSettlement(settlement: Settlement) {
    if (!activeGroup) return
    const before = activeGroup
    const exists = before.settlements.some((item) => item.id === settlement.id)
    const settlements = exists
      ? before.settlements.map((item) => item.id === settlement.id ? settlement : item)
      : [settlement, ...before.settlements]
    changeGroup(before, { ...before, settlements })
    setEditingSettlementId(null)
    setSelectedTransfer(null)
    setModal(null)
  }

  function addMember(name: string) {
    updateActiveGroup((group) => ({
      ...group,
      members: [...group.members, { id: createId(), name }],
    }))
  }

  function archiveMember(member: Member) {
    if (!activeGroup || !window.confirm(`Remove ${member.name} from future splits? Past expenses and balances will be kept.`)) return
    updateActiveGroup((group) => ({
      ...group,
      members: group.members.map((person) => person.id === member.id ? { ...person, archived: true } : person),
    }))
    if (memberSelections[activeGroup.id] === member.id) {
      const replacement = activeMembers.find((person) => person.id !== member.id)
      if (replacement) chooseMember(activeGroup.id, replacement.id)
    }
  }

  function restoreMember(memberId: string) {
    updateActiveGroup((group) => ({
      ...group,
      members: group.members.map((person) => person.id === memberId ? { ...person, archived: false } : person),
    }))
  }

  function confirmDeleteExpense() {
    if (!activeGroup || !expenseToDelete) return
    updateActiveGroup((group) => ({
      ...group,
      expenses: group.expenses.filter((expense) => expense.id !== expenseToDelete.id),
    }))
    setExpenseToDelete(null)
    setModal(null)
  }

  function confirmDeleteSettlement() {
    if (!activeGroup || !settlementToDelete) return
    updateActiveGroup((group) => ({
      ...group,
      settlements: group.settlements.filter((settlement) => settlement.id !== settlementToDelete.id),
    }))
    setSettlementToDelete(null)
    setModal(null)
  }

  function removeGroup() {
    if (!activeGroup || !window.confirm(`Delete "${activeGroup.name}" and all its expenses?`)) return
    const group = activeGroup
    storeGroups(groupsRef.current.filter((item) => item.id !== group.id))
    forgetSharedSpace(group.id)
    if (firebaseClient && firebaseApi && isShared) {
      void firebaseApi.deleteCloudSpace(firebaseClient, group.id).catch((error: unknown) => {
        console.error('Could not delete the shared space from Firebase.', error)
        setErrorMessage('The space was removed from this device but could not be deleted from Firebase.')
      })
    }
    setCurrentSpace(null)
  }

  async function shareSpace() {
    if (!activeGroup) return
    if (!firebaseClient || !firebaseApi || syncStatus !== 'ready') {
      setErrorMessage('To share spaces, configure Firebase in frontend/.env.local and enable Anonymous sign-in.')
      return
    }
    try {
      if (!sharedIdsRef.current.includes(activeGroup.id)) {
        await firebaseApi.createCloudSpace(firebaseClient, activeGroup)
        rememberSharedSpace(activeGroup.id)
      }
      const url = new URL(window.location.href)
      url.search = ''
      url.searchParams.set('space', activeGroup.id)
      setShareUrl(url.toString())
      setModal('share')
    } catch (error) {
      console.error('Could not create the shared space.', error)
      setErrorMessage('Could not share this space with Firebase. Check the project and Firestore rules.')
    }
  }

  const syncLabel = !firebaseConfig
    ? 'Saved on this device'
    : syncStatus === 'connecting'
      ? 'Connecting…'
      : syncStatus === 'error'
        ? 'Sync unavailable'
        : isShared
          ? 'Live shared'
          : 'Not shared yet'
  const inviteError = inviteSpaceId && !firebaseConfig
    ? 'This invite needs Firebase configuration on this deployment before it can open.'
    : ''
  const shouldChooseMember = Boolean(activeGroup && isShared && activeMembers.length > 0 && !activeMember)

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" type="button" onClick={() => setCurrentSpace(null)} aria-label="Splitnest home">
          <span className="brand-mark"><span /><span /></span>
          <span>splitnest</span>
        </button>
        <div className="sidebar-label">YOUR SPACE</div>
        <nav className="group-nav" aria-label="Main navigation">
          <button className={`nav-item${activeGroup ? '' : ' active'}`} onClick={() => setCurrentSpace(null)}>
            <span className="nav-icon"><Icon name="home" size={17} /></span>
            <span className="nav-name">Home</span>
          </button>
        </nav>
        <button className="new-space-button" onClick={() => setModal('group')}>
          <Icon name="plus" size={16} /> New space
        </button>
        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <div className="tip-icon"><Icon name="sparkle" size={17} /></div>
            <p><strong>Good things are shared.</strong><br />Keep the good times, not the math.</p>
          </div>
          <button className="profile-row" onClick={() => activeGroup && setModal('member-select')} disabled={!activeGroup}>
            <Avatar name={activeMember?.name ?? 'You'} index={0} />
            <span className="profile-copy"><strong>{activeMember?.name ?? 'Your profile'}</strong><small>{isShared ? 'Invite-link access' : 'This device'}</small></span>
            <span className="profile-menu">···</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <button type="button" onClick={() => setCurrentSpace(null)}>Home</button>
            {activeGroup && <><span className="crumb-slash">/</span><strong>{activeGroup.name}</strong></>}
          </div>
          <div className="topbar-actions">
            <span className="secure-label"><span className={`secure-dot${isShared ? ' secure-dot-live' : ''}`} /> {syncLabel}</span>
            {activeGroup
              ? <button className="button button-primary top-add" onClick={() => { setEditingExpenseId(null); setModal('expense') }} disabled={!activeMember}><Icon name="plus" size={16} /> Add expense</button>
              : <button className="button button-primary top-add" onClick={() => setModal('group')}><Icon name="plus" size={16} /> New space</button>}
          </div>
        </header>

        <div className="page-content">
          {(errorMessage || inviteError) && <div className="error-banner" role="alert">{errorMessage || inviteError}</div>}
          {activeGroup ? (
            <GroupPage
              group={activeGroup}
              activeMember={activeMember}
              activeMembers={activeMembers}
              isShared={isShared}
              syncReady={syncStatus === 'ready'}
              balances={balances}
              totals={groupTotals}
              transfers={transfers}
              onAddExpense={() => { setEditingExpenseId(null); setModal('expense') }}
              onEditExpense={(expense) => { setEditingExpenseId(expense.id); setModal('expense') }}
              onDeleteExpense={(expense) => { setExpenseToDelete(expense); setModal('delete-expense') }}
              onManagePeople={() => setModal('members')}
              onShare={shareSpace}
              onDeleteGroup={removeGroup}
              onOpenTransfer={(transfer) => { setSelectedTransfer(transfer); setModal('settlement') }}
              onRecordPayment={openRecordPayment}
              onEditSettlement={(settlement) => { setEditingSettlementId(settlement.id); setSelectedTransfer(null); setModal('record-payment') }}
              onDeleteSettlement={(settlement) => { setSettlementToDelete(settlement); setModal('delete-settlement') }}
            />
          ) : inviteSpaceId && syncStatus === 'connecting' ? (
            <section className="overview-loading"><span className="loading-indicator" /><strong>Opening your shared space…</strong><span>Connecting securely to Firebase.</span></section>
          ) : groups.length > 0 ? (
            <Overview groups={groups} sharedIds={sharedGroupIds} selections={memberSelections} onOpen={setCurrentSpace} onCreate={() => setModal('group')} />
          ) : (
            <Welcome onCreate={() => setModal('group')} />
          )}
        </div>
      </main>

      {modal === 'group' && <GroupModal onClose={() => setModal(null)} onCreate={createGroup} />}
      {modal === 'expense' && activeGroup && activeMember && (
        <ExpenseModal
          key={editingExpense?.id ?? 'new'}
          group={activeGroup}
          currentMemberId={activeMember.id}
          existing={editingExpense}
          onClose={() => { setEditingExpenseId(null); setModal(null) }}
          onSave={saveExpense}
        />
      )}
      {modal === 'members' && activeGroup && (
        <MembersModal
          group={activeGroup}
          onClose={() => setModal(null)}
          onAdd={addMember}
          onArchive={archiveMember}
          onRestore={restoreMember}
        />
      )}
      {modal === 'delete-expense' && expenseToDelete && (
        <ConfirmationModal
          title="Delete this expense?"
          message={`“${expenseToDelete.title}” will be removed and the balances will be recalculated.`}
          confirmLabel="Delete expense"
          onCancel={() => { setExpenseToDelete(null); setModal(null) }}
          onConfirm={confirmDeleteExpense}
        />
      )}
      {modal === 'delete-settlement' && settlementToDelete && (
        <ConfirmationModal
          title="Delete this payment?"
          message="This payment will be removed and the balances will be recalculated."
          confirmLabel="Delete payment"
          cancelLabel="Keep payment"
          onCancel={() => { setSettlementToDelete(null); setModal(null) }}
          onConfirm={confirmDeleteSettlement}
        />
      )}
      {modal === 'settlement' && activeGroup && selectedTransfer && (
        <SettlementModal
          group={activeGroup}
          transfer={selectedTransfer}
          onClose={() => setModal(null)}
          onRecordPayment={() => openRecordPayment(selectedTransfer)}
        />
      )}
      {modal === 'record-payment' && activeGroup && (
        <RecordPaymentModal
          key={editingSettlement?.id ?? (selectedTransfer ? `${selectedTransfer.from.id}-${selectedTransfer.to.id}-${selectedTransfer.currency}` : 'new')}
          group={activeGroup}
          initialTransfer={selectedTransfer ?? undefined}
          existing={editingSettlement}
          onClose={() => { setEditingSettlementId(null); setSelectedTransfer(null); setModal(null) }}
          onSave={saveSettlement}
        />
      )}
      {modal === 'share' && <ShareModal url={shareUrl} onClose={() => setModal(null)} />}
      {modal === 'member-select' && activeGroup && (
        <MemberSelectModal
          group={activeGroup}
          selectedId={activeMember?.id}
          onSelect={(memberId) => chooseMember(activeGroup.id, memberId)}
          onClose={() => setModal(null)}
          required={shouldChooseMember}
        />
      )}
      {shouldChooseMember && modal !== 'member-select' && activeGroup && (
        <MemberSelectModal
          group={activeGroup}
          selectedId={undefined}
          onSelect={(memberId) => chooseMember(activeGroup.id, memberId)}
          onClose={() => undefined}
          required
        />
      )}
    </div>
  )
}

function GroupPage({
  group,
  activeMember,
  activeMembers,
  isShared,
  syncReady,
  balances,
  totals,
  transfers,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onManagePeople,
  onShare,
  onDeleteGroup,
  onOpenTransfer,
  onRecordPayment,
  onEditSettlement,
  onDeleteSettlement,
}: {
  group: Group
  activeMember?: Member
  activeMembers: Member[]
  isShared: boolean
  syncReady: boolean
  balances: Record<string, Record<string, number>>
  totals: Record<string, number>
  transfers: Transfer[]
  onAddExpense: () => void
  onEditExpense: (expense: Expense) => void
  onDeleteExpense: (expense: Expense) => void
  onManagePeople: () => void
  onShare: () => void
  onDeleteGroup: () => void
  onOpenTransfer: (transfer: Transfer) => void
  onRecordPayment: (transfer?: Transfer) => void
  onEditSettlement: (settlement: Settlement) => void
  onDeleteSettlement: (settlement: Settlement) => void
}) {
  const currencyCodes = [...new Set([...Object.keys(totals), ...Object.keys(balances)])]
  const memberBalanceEntries = currencyCodes.flatMap((currency) => group.members.map((member) => ({
    currency,
    member,
    balance: balances[currency]?.[member.id] ?? 0,
  })))

  return (
    <>
      <section className="page-heading">
        <div>
          <div className="eyebrow"><span className={`kind-dot ${group.kind === 'Trip' ? 'dot-trip' : ''}`} /> {group.kind}</div>
          <h1>{group.name}</h1>
          <div className="group-meta">
            <span><Icon name="users" size={15} /> {activeMembers.length} people</span>
            <span className="meta-divider">·</span>
            <span>{group.expenses.length} expenses</span>
          </div>
        </div>
        <div className="heading-actions">
          <div className="avatar-stack" aria-label="Group members">
            {activeMembers.slice(0, 4).map((member, index) => <Avatar key={member.id} name={member.name} index={index} small />)}
            {activeMembers.length > 4 && <span className="avatar avatar-more">+{activeMembers.length - 4}</span>}
          </div>
          <button className="button button-secondary" onClick={onManagePeople}><Icon name="users" size={15} /> People</button>
          <button className="button button-secondary share-button" onClick={onShare} disabled={!syncReady && isShared}>
            <Icon name="link" size={15} /> {isShared ? 'Invite people' : 'Share space'}
          </button>
          <button className="icon-button delete-group" title="Delete space" aria-label="Delete space" onClick={onDeleteGroup}>···</button>
        </div>
      </section>

      {isShared && <div className="shared-access-note"><Icon name="link" size={15} /> Anyone with this space’s invite link can view and edit it, including choosing a member name.</div>}

      <section className="summary-grid" aria-label="Expense summary">
        <SummaryCard title="Total shared" icon="receipt" values={currencyCodes.length ? currencyCodes.map((currency) => ({ currency, amount: totals[currency] ?? 0 })) : [{ currency: 'USD', amount: 0 }]} caption={`across ${group.expenses.length} ${group.expenses.length === 1 ? 'expense' : 'expenses'}`} />
        <SummaryCard
          title={activeMember ? `${activeMember.name}'s balance` : 'Your balance'}
          icon="arrow"
          values={activeMember
            ? currencyCodes.length
              ? currencyCodes.map((currency) => ({ currency, amount: balances[currency]?.[activeMember.id] ?? 0, signed: true }))
              : [{ currency: 'USD', amount: 0 }]
            : [{ currency: 'USD', amount: 0 }]}
          caption={activeMember ? 'positive means others owe them' : 'Choose your name to see your balance'}
        />
        <SummaryCard title="People" icon="users" values={[]} count={activeMembers.length} caption={activeMembers.map((member) => member.name).slice(0, 3).join(', ') || 'No people added'} />
      </section>

      <div className="content-grid">
        <section className="panel expense-panel">
          <div className="panel-heading">
            <div><h2>Recent expenses</h2><p>A little clarity for shared moments.</p></div>
            <button className="text-button" onClick={onAddExpense} disabled={!activeMember}><Icon name="plus" size={15} /> Add expense</button>
          </div>
          {group.expenses.length === 0 ? (
            <div className="empty-expenses">
              <div className="empty-icon"><Icon name="receipt" size={22} /></div>
              <strong>No expenses yet</strong>
              <span>Add the first one and we’ll take care of the math.</span>
              <button className="button button-primary" onClick={onAddExpense} disabled={!activeMember}><Icon name="plus" size={15} /> Add an expense</button>
            </div>
          ) : (
            <div className="expense-list">
              {group.expenses.map((expense, index) => {
                const payer = group.members.find((member) => member.id === expense.paidBy)
                const shareCount = Object.values(expense.shares).filter((share) => share > 0).length
                return (
                  <article className="expense-row" key={expense.id}>
                    <div className={`expense-icon expense-color-${index % 4}`}><Icon name="receipt" size={18} /></div>
                    <div className="expense-description">
                      <strong>{expense.title}</strong>
                      <span>{payer?.name ?? 'A member'} paid · split among {shareCount} people</span>
                    </div>
                    <div className="expense-date">{formatDate(expense.date)}</div>
                    <div className="expense-amount">{formatMoney(expense.amountMinor, expense.currency)}</div>
                    <div className="expense-actions">
                      <button className="expense-action" title={`Edit ${expense.title}`} aria-label={`Edit ${expense.title}`} onClick={() => onEditExpense(expense)}><Icon name="edit" size={15} /></button>
                      <button className="expense-action expense-remove" title={`Delete ${expense.title}`} aria-label={`Delete ${expense.title}`} onClick={() => onDeleteExpense(expense)}><Icon name="close" size={15} /></button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        <aside className="panel balances-panel">
          <div className="panel-heading balances-heading">
            <div><h2>Settle up</h2><p>Balances stay separate by currency.</p></div>
            <button className="button button-secondary settle-button" onClick={() => onRecordPayment(transfers[0])} disabled={activeMembers.length < 2}>Settle up</button>
          </div>
          {transfers.length === 0 ? (
            <div className="settled-state">
              <span className="settled-check">✓</span>
              <strong>You’re all settled</strong>
              <span>No payments needed right now.</span>
            </div>
          ) : (
            <>
              <div className="settlement-list">
                {transfers.map((transfer, index) => (
                  <button className="settlement-row" key={`${transfer.currency}-${transfer.from.id}-${transfer.to.id}-${index}`} onClick={() => onOpenTransfer(transfer)}>
                    <span className="settlement-people">
                      <Avatar name={transfer.from.name} index={group.members.indexOf(transfer.from)} small />
                      <span className="settlement-arrow"><Icon name="arrow" size={14} /></span>
                      <Avatar name={transfer.to.name} index={group.members.indexOf(transfer.to)} small />
                      <span className="settlement-names"><strong>{transfer.from.name}</strong><small>pays {transfer.to.name}</small></span>
                    </span>
                    <strong className="settlement-amount">{formatMoney(transfer.amountMinor, transfer.currency)}</strong>
                    <Icon name="chevron" size={14} />
                  </button>
                ))}
              </div>
              <div className="settle-note">Select a suggestion to see the math, or record the payment you made.</div>
            </>
          )}
          <div className="member-balances">
            <div className="member-balances-title">Balances by person</div>
            {memberBalanceEntries.map(({ currency, member, balance }) => (
              <div className="member-balance-row" key={`${currency}-${member.id}`}>
                <Avatar name={member.name} index={group.members.indexOf(member)} small />
                <span>{member.name}{member.archived ? ' · removed' : ''}</span>
                <span className="currency-tag">{currency}</span>
                <strong className={balance > 0 ? 'positive' : balance < 0 ? 'negative' : 'neutral'}>
                  {balance > 0 ? '+' : balance < 0 ? '−' : ''}{formatMoney(Math.abs(balance), currency)}
                </strong>
              </div>
            ))}
            {memberBalanceEntries.length === 0 && <div className="no-balances">Add an expense to see balances.</div>}
          </div>
          {group.settlements.length > 0 && (
            <div className="payment-history">
              <div className="member-balances-title">Recorded payments</div>
              {[...group.settlements].sort((a, b) => b.date.localeCompare(a.date)).map((settlement) => {
                const payer = group.members.find((member) => member.id === settlement.paidBy)
                const recipient = group.members.find((member) => member.id === settlement.paidTo)
                return (
                  <div className="payment-row" key={settlement.id}>
                    <div className="payment-details">
                      <strong>{payer?.name ?? 'A member'} paid {recipient?.name ?? 'a member'}</strong>
                      <span>{formatDate(settlement.date)} · {settlement.method}</span>
                    </div>
                    <strong className="payment-amount">{formatMoney(settlement.amountMinor, settlement.currency)}</strong>
                    <div className="expense-actions">
                      <button className="expense-action" title="Edit payment" aria-label="Edit payment" onClick={() => onEditSettlement(settlement)}><Icon name="edit" size={14} /></button>
                      <button className="expense-action expense-remove" title="Delete payment" aria-label="Delete payment" onClick={() => onDeleteSettlement(settlement)}><Icon name="close" size={14} /></button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </aside>
      </div>
      <footer className="page-footer"><span>Made for the moments that bring us together.</span><button className="footer-delete" onClick={onDeleteGroup}>Delete this space</button></footer>
    </>
  )
}

function SummaryCard({
  title,
  icon,
  values,
  caption,
  count,
}: {
  title: string
  icon: 'receipt' | 'arrow' | 'users'
  values: Array<{ currency: string; amount: number; signed?: boolean }>
  caption: string
  count?: number
}) {
  return (
    <article className="summary-card">
      <div className="summary-top"><span>{title}</span><span className="summary-icon"><Icon name={icon} size={17} /></span></div>
      {count !== undefined
        ? <div className="summary-amount">{count}</div>
        : <div className="summary-currency-list">
          {values.map(({ currency, amount, signed }) => (
            <strong className={`summary-amount${signed && amount > 0 ? ' positive' : signed && amount < 0 ? ' negative' : ''}`} key={currency}>
              {signed && amount > 0 ? '+' : signed && amount < 0 ? '−' : ''}{formatMoney(Math.abs(amount), currency)}
            </strong>
          ))}
        </div>}
      <div className="summary-caption">{caption}</div>
    </article>
  )
}

function Overview({
  groups,
  sharedIds,
  selections,
  onOpen,
  onCreate,
}: {
  groups: Group[]
  sharedIds: string[]
  selections: Record<string, string>
  onOpen: (spaceId: string) => void
  onCreate: () => void
}) {
  return (
    <section className="overview">
      <div className="overview-heading">
        <div><div className="eyebrow">YOUR SPACES</div><h1>Everything, together.</h1><p>Your trips and households, all in one place.</p></div>
        <button className="button button-primary" onClick={onCreate}><Icon name="plus" size={15} /> Create a space</button>
      </div>
      {(['Trip', 'Household'] as const).map((kind) => {
        const spaces = groups.filter((group) => group.kind === kind)
        return (
          <section className="overview-section" key={kind}>
            <div className="overview-section-heading">
              <span className={`overview-kind-icon ${kind === 'Trip' ? 'trip-kind-icon' : ''}`}><Icon name={kind === 'Trip' ? 'plane' : 'home'} size={17} /></span>
              <h2>{kind === 'Trip' ? 'Trips' : 'Households'}</h2>
              <span className="overview-count">{spaces.length}</span>
            </div>
            {spaces.length === 0
              ? <div className="overview-empty">No {kind.toLowerCase()} spaces yet.</div>
              : <div className="space-card-grid">
                {spaces.map((group) => {
                  const totals = getGroupTotals(group)
                  const memberId = selections[group.id] ?? (!sharedIds.includes(group.id) ? group.members.find((member) => !member.archived)?.id : undefined)
                  const balances = getBalances(group)
                  const personalEntries = memberId
                    ? Object.entries(balances).map(([currency, people]) => ({ currency, amount: people[memberId] ?? 0 })).filter(({ amount }) => amount !== 0)
                    : []
                  const currencies = Object.entries(totals)
                  return (
                    <button className="space-card" key={group.id} onClick={() => onOpen(group.id)}>
                      <span className={`space-card-icon ${kind === 'Trip' ? 'trip-kind-icon' : ''}`}><Icon name={kind === 'Trip' ? 'plane' : 'home'} size={18} /></span>
                      <span className="space-card-main">
                        <strong>{group.name}</strong>
                        <small>{group.members.filter((member) => !member.archived).length} people · {group.expenses.length} expenses{sharedIds.includes(group.id) ? ' · shared' : ''}</small>
                      </span>
                      <span className="space-card-totals">
                        {currencies.length
                          ? currencies.map(([currency, amount]) => <small key={currency}>{formatMoney(amount, currency)} shared</small>)
                          : <small>No expenses yet</small>}
                        {personalEntries.map(({ currency, amount }) => <small className={amount > 0 ? 'positive' : 'negative'} key={currency}>{amount > 0 ? 'You’re owed ' : 'You owe '}{formatMoney(Math.abs(amount), currency)}</small>)}
                      </span>
                      <Icon name="chevron" size={17} />
                    </button>
                  )
                })}
              </div>}
          </section>
        )
      })}
    </section>
  )
}

function Welcome({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="welcome-panel">
      <div className="welcome-illustration">
        <div className="welcome-card welcome-card-back"><span /><span /></div>
        <div className="welcome-card welcome-card-front">
          <div className="welcome-card-mark"><Icon name="receipt" size={22} /></div>
          <span className="welcome-card-line" /><span className="welcome-card-line short" />
          <div className="welcome-card-amount">$ —</div>
        </div>
        <span className="welcome-sparkle sparkle-one">✳</span><span className="welcome-sparkle sparkle-two">✦</span>
      </div>
      <div className="eyebrow welcome-eyebrow">A little more together</div>
      <h1>Good times, shared fairly.</h1>
      <p>Create a trip or household space, add your people, and keep every shared expense in one happy place.</p>
      <button className="button button-primary welcome-button" onClick={onCreate}><Icon name="plus" size={16} /> Create your first space</button>
      <div className="welcome-footnote"><Icon name="sparkle" size={15} /> No awkward math. No “who paid for that?”</div>
    </section>
  )
}

function ModalFrame({
  title,
  description,
  onClose,
  children,
  onSubmit,
}: {
  title: string
  description: string
  onClose: () => void
  children: ReactNode
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-heading">
          <div><h2 id="modal-title">{title}</h2><p>{description}</p></div>
          <button type="button" className="icon-button modal-close" aria-label="Close dialog" onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
        <form onSubmit={onSubmit}>{children}</form>
      </section>
    </div>
  )
}

function GroupModal({ onClose, onCreate }: {
  onClose: () => void
  onCreate: (name: string, kind: GroupKind, members: string[]) => void
}) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<GroupKind>('Trip')
  const [members, setMembers] = useState('You, Alex, Jamie')
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) {
      setError('Give your space a name.')
      return
    }
    const memberNames = [...new Set(members.split(',').map((member) => member.trim()).filter(Boolean))]
    if (memberNames.length < 2) {
      setError('Add at least two people so you can share expenses.')
      return
    }
    onCreate(name.trim(), kind, memberNames)
  }

  return (
    <ModalFrame title="Create a space" description="A place to keep shared expenses together." onClose={onClose} onSubmit={submit}>
      <label className="field-label" htmlFor="group-name">Space name</label>
      <input id="group-name" className="field-input" autoFocus maxLength={60} placeholder="e.g. Weekend in the mountains" value={name} onChange={(event) => { setName(event.target.value); setError('') }} required />
      <fieldset className="kind-options">
        <legend className="field-label">What are you sharing?</legend>
        {(['Trip', 'Household'] as const).map((option) => (
          <button type="button" key={option} className={`kind-option${kind === option ? ' selected' : ''}`} onClick={() => setKind(option)}>
            <span className="kind-option-icon"><Icon name={option === 'Trip' ? 'plane' : 'home'} size={18} /></span>
            <span><strong>{option}</strong><small>{option === 'Trip' ? 'A getaway or special occasion' : 'Rent, groceries, and everyday life'}</small></span>
            <span className="radio-dot" />
          </button>
        ))}
      </fieldset>
      <label className="field-label" htmlFor="group-members">People</label>
      <input id="group-members" className="field-input" value={members} onChange={(event) => setMembers(event.target.value)} placeholder="You, Alex, Jamie" required />
      <div className="field-hint">Separate names with commas. Put yourself first.</div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary">Create space <Icon name="arrow" size={15} /></button></div>
    </ModalFrame>
  )
}

function ExpenseModal({
  group,
  currentMemberId,
  existing,
  onClose,
  onSave,
}: {
  group: Group
  currentMemberId: string
  existing?: Expense
  onClose: () => void
  onSave: (expense: Expense) => void
}) {
  const [title, setTitle] = useState(existing?.title ?? '')
  const [date, setDate] = useState(existing?.date ?? getLocalDateInputValue())
  const [currency, setCurrency] = useState(existing?.currency ?? 'USD')
  const [amount, setAmount] = useState(existing ? formatMoneyInput(existing.amountMinor, existing.currency) : '')
  const [paidBy, setPaidBy] = useState(existing?.paidBy ?? currentMemberId)
  const [method, setMethod] = useState<SplitMethod>(existing?.splitMethod ?? 'equal')
  const [selectedIds, setSelectedIds] = useState<string[]>(
    () => existing ? Object.keys(existing.shares) : group.members.filter((member) => !member.archived).map((member) => member.id),
  )
  const [amountShares, setAmountShares] = useState<Record<string, string>>(() => {
    if (!existing) return {}
    return Object.fromEntries(Object.entries(existing.shares).map(([id, value]) => [id, formatMoneyInput(value, existing.currency)]))
  })
  const [percentShares, setPercentShares] = useState<Record<string, string>>(() => {
    if (!existing) return {}
    return Object.fromEntries(Object.entries(existing.shares).map(([id, value]) => {
      const stored = existing.splitPercentages?.[id]
      const basisPoints = stored ?? (existing.amountMinor === 0 ? 0 : Math.round((value / existing.amountMinor) * 10000))
      return [id, formatPercentage(basisPoints)]
    }))
  })
  const [error, setError] = useState('')
  const amountMinor = parseMoneyToMinorUnits(amount, currency)
  const availableMembers = group.members.filter((member) => !member.archived || (existing && existing.shares[member.id] !== undefined))
  const payers = group.members.filter((member) => !member.archived || (existing && existing.paidBy === member.id))

  function toggleMember(memberId: string) {
    setSelectedIds((current) => current.includes(memberId) ? current.filter((id) => id !== memberId) : [...current, memberId])
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim()) {
      setError('Add a short description for this expense.')
      return
    }
    if (!date) {
      setError('Choose the date of the expense.')
      return
    }
    if (amountMinor === null || amountMinor <= 0) {
      setError(`Enter a valid amount in ${currency}.`)
      return
    }
    let result: ReturnType<typeof buildShares>
    try {
      result = buildShares(amountMinor, currency, selectedIds, method, method === 'amount' ? amountShares : percentShares)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The split could not be calculated.')
      return
    }
    const expense: Expense = {
      id: existing?.id ?? createId(),
      title: title.trim(),
      date,
      currency,
      amountMinor,
      paidBy,
      shares: result.shares,
      splitMethod: method,
      ...(result.splitPercentages ? { splitPercentages: result.splitPercentages } : {}),
    }
    onSave(expense)
  }

  const amountStep = getCurrencyDigits(currency) === 0 ? '1' : `0.${'0'.repeat(Math.max(0, getCurrencyDigits(currency) - 1))}1`

  return (
    <ModalFrame title={existing ? 'Edit expense' : 'Add an expense'} description={`${existing ? 'Update' : 'Record'} a shared cost in ${group.name}.`} onClose={onClose} onSubmit={submit}>
      <label className="field-label" htmlFor="expense-title">What was it for?</label>
      <input id="expense-title" className="field-input" autoFocus maxLength={80} placeholder="e.g. Groceries, dinner, hotel" value={title} onChange={(event) => { setTitle(event.target.value); setError('') }} required />
      <div className="form-two-cols expense-amount-fields">
        <div>
          <label className="field-label" htmlFor="expense-amount">Amount</label>
          <input id="expense-amount" className="field-input" type="text" inputMode="decimal" placeholder={getCurrencyDigits(currency) ? '0.00' : '0'} value={amount} onChange={(event) => { setAmount(event.target.value); setError('') }} required />
        </div>
        <div>
          <label className="field-label" htmlFor="expense-currency">Currency</label>
          <select id="expense-currency" className="field-input" value={currency} onChange={(event) => { setCurrency(event.target.value); setError('') }}>
            {CURRENCY_OPTIONS.map((option) => <option value={option} key={option}>{option}</option>)}
          </select>
        </div>
      </div>
      <div className="form-two-cols">
        <div><label className="field-label" htmlFor="expense-date">Date</label><input id="expense-date" className="field-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} required /></div>
        <div><label className="field-label" htmlFor="expense-payer">Paid by</label>
          <select id="expense-payer" className="field-input" value={paidBy} onChange={(event) => setPaidBy(event.target.value)}>
            {payers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
        </div>
      </div>
      <div className="currency-note">No currency conversion is applied. Settlements stay separate for each currency.</div>
      <div className="split-title-row"><span className="field-label">Split between</span><span className="split-hint">{selectedIds.length} selected</span></div>
      <div className="split-members">
        {availableMembers.map((member, index) => (
          <div className={`split-member${selectedIds.includes(member.id) ? '' : ' excluded'}`} key={member.id}>
            <label className="split-person">
              <input type="checkbox" checked={selectedIds.includes(member.id)} onChange={() => toggleMember(member.id)} />
              <Avatar name={member.name} index={index} small />
              <span>{member.name}{member.archived ? ' · removed' : ''}</span>
            </label>
            {method === 'amount' && selectedIds.includes(member.id) && (
              <div className="custom-share"><input type="number" min="0" step={amountStep} aria-label={`${member.name}'s amount share`} placeholder="0" value={amountShares[member.id] ?? ''} onChange={(event) => setAmountShares((current) => ({ ...current, [member.id]: event.target.value }))} /><span>{currency}</span></div>
            )}
            {method === 'percentage' && selectedIds.includes(member.id) && (
              <div className="custom-share percent-share"><input type="number" min="0" max="100" step="0.01" aria-label={`${member.name}'s percentage share`} placeholder="0" value={percentShares[member.id] ?? ''} onChange={(event) => setPercentShares((current) => ({ ...current, [member.id]: event.target.value }))} /><span>%</span></div>
            )}
          </div>
        ))}
      </div>
      <div className="split-method-row">
        <span className="field-label">How to split</span>
        <div className="split-toggle">
          <button type="button" className={method === 'equal' ? 'selected' : ''} onClick={() => setMethod('equal')}>Equally</button>
          <button type="button" className={method !== 'equal' ? 'selected' : ''} onClick={() => setMethod(method === 'equal' ? 'amount' : method)}>Custom</button>
        </div>
      </div>
      {method !== 'equal' && (
        <div className="custom-kind-toggle">
          <button type="button" className={method === 'amount' ? 'selected' : ''} onClick={() => setMethod('amount')}>Actual amounts</button>
          <button type="button" className={method === 'percentage' ? 'selected' : ''} onClick={() => setMethod('percentage')}>Percentages</button>
        </div>
      )}
      {method === 'equal' && selectedIds.length > 0 && amountMinor !== null && amountMinor > 0 && (
        <div className="split-preview">About {formatMoney(Math.floor(amountMinor / selectedIds.length), currency)} per person{amountMinor % selectedIds.length ? ' (with a few minor units adjusted)' : ''}</div>
      )}
      {method === 'percentage' && <div className="split-preview">Percentages must add up to exactly 100%.</div>}
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary">{existing ? 'Save changes' : 'Save expense'} <Icon name="arrow" size={15} /></button></div>
    </ModalFrame>
  )
}

function MembersModal({
  group,
  onClose,
  onAdd,
  onArchive,
  onRestore,
}: {
  group: Group
  onClose: () => void
  onAdd: (name: string) => void
  onArchive: (member: Member) => void
  onRestore: (id: string) => void
}) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const normalizedName = name.trim()
    if (!normalizedName) {
      setError('Enter a name.')
      return
    }
    if (group.members.some((member) => member.name.toLocaleLowerCase() === normalizedName.toLocaleLowerCase() && !member.archived)) {
      setError('Someone with that name is already in this space.')
      return
    }
    onAdd(normalizedName)
    setName('')
    setError('')
  }

  return (
    <ModalFrame title="People in this space" description="Removed people stay in past expenses and balances." onClose={onClose} onSubmit={submit}>
      <div className="manage-member-list">
        {group.members.map((member, index) => (
          <div className={`manage-member-row${member.archived ? ' archived-member' : ''}`} key={member.id}>
            <Avatar name={member.name} index={index} small />
            <span>{member.name}{member.archived ? <small>Removed from future splits</small> : null}</span>
            {member.archived
              ? <button type="button" className="member-restore" onClick={() => onRestore(member.id)}>Restore</button>
              : <button type="button" className="member-remove" onClick={() => onArchive(member)}>Remove</button>}
          </div>
        ))}
      </div>
      <label className="field-label" htmlFor="member-name">Add someone</label>
      <input id="member-name" className="field-input" autoFocus maxLength={40} placeholder="e.g. Taylor" value={name} onChange={(event) => { setName(event.target.value); setError('') }} required />
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="member-note"><Icon name="users" size={17} /> Removed people remain in historical math; restore them to include them in new splits.</div>
      <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Done</button><button type="submit" className="button button-primary">Add person <Icon name="arrow" size={15} /></button></div>
    </ModalFrame>
  )
}

function MemberSelectModal({
  group,
  selectedId,
  onSelect,
  onClose,
  required,
}: {
  group: Group
  selectedId?: string
  onSelect: (id: string) => void
  onClose: () => void
  required: boolean
}) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (!required && event.target === event.currentTarget) onClose() }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="member-select-title">
        <div className="modal-heading">
          <div><h2 id="member-select-title">{required ? 'Who are you?' : 'Switch person'}</h2><p>Choose your name on this device to attribute expenses and show your balance.</p></div>
          {!required && <button type="button" className="icon-button modal-close" aria-label="Close dialog" onClick={onClose}><Icon name="close" size={18} /></button>}
        </div>
        <div className="member-identity-list">
          {group.members.filter((member) => !member.archived).map((member, index) => (
            <button type="button" className={`member-identity-option${member.id === selectedId ? ' selected' : ''}`} key={member.id} onClick={() => onSelect(member.id)}>
              <Avatar name={member.name} index={index} />
              <span>{member.name}</span>
              <span className="radio-dot" />
            </button>
          ))}
        </div>
        <div className="invite-warning">Invite links don’t verify someone’s identity. Anyone with the link can choose any name.</div>
      </section>
    </div>
  )
}

function ConfirmationModal({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Keep expense',
  onCancel,
  onConfirm,
}: {
  title: string
  message: string
  confirmLabel: string
  cancelLabel?: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="modal-backdrop">
      <section className="modal confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <div className="modal-heading"><div><h2 id="confirm-title">{title}</h2><p>{message}</p></div></div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onCancel}>{cancelLabel}</button><button type="button" className="button button-danger" onClick={onConfirm}>{confirmLabel}</button></div>
      </section>
    </div>
  )
}

function SettlementModal({
  group,
  transfer,
  onClose,
  onRecordPayment,
}: {
  group: Group
  transfer: Transfer
  onClose: () => void
  onRecordPayment: () => void
}) {
  const breakdowns = getMemberBreakdowns(group, transfer.currency)
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="modal settlement-modal" role="dialog" aria-modal="true" aria-labelledby="settlement-title">
        <div className="modal-heading">
          <div><h2 id="settlement-title">How this adds up</h2><p>{group.name} · {transfer.currency}</p></div>
          <button type="button" className="icon-button modal-close" aria-label="Close dialog" onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
        <div className="settlement-explanation"><strong>{transfer.from.name} pays {transfer.to.name} {formatMoney(transfer.amountMinor, transfer.currency)}</strong><span>The suggestion matches remaining debts against credits, without converting currencies.</span></div>
        <div className="breakdown-table">
          <div className="breakdown-row breakdown-header"><span>Person</span><span>Paid</span><span>Share</span><span>Payment adj.</span><span>Net</span></div>
          {breakdowns.map(({ member, paidMinor, shareMinor, settlementAdjustmentMinor, balanceMinor }) => (
            <div className="breakdown-row" key={member.id}>
              <span>{member.name}{member.archived ? ' · removed' : ''}</span>
              <span>{formatMoney(paidMinor, transfer.currency)}</span>
              <span>{formatMoney(shareMinor, transfer.currency)}</span>
              <span className={settlementAdjustmentMinor > 0 ? 'positive' : settlementAdjustmentMinor < 0 ? 'negative' : 'neutral'}>
                {settlementAdjustmentMinor > 0 ? '+' : settlementAdjustmentMinor < 0 ? '−' : ''}{formatMoney(Math.abs(settlementAdjustmentMinor), transfer.currency)}
              </span>
              <strong className={balanceMinor > 0 ? 'positive' : balanceMinor < 0 ? 'negative' : 'neutral'}>
                {balanceMinor > 0 ? '+' : balanceMinor < 0 ? '−' : ''}{formatMoney(Math.abs(balanceMinor), transfer.currency)}
              </strong>
            </div>
          ))}
        </div>
        <div className="breakdown-formula">Net balance = expenses paid − shares + payments made − payments received. Positive balances are owed; negative balances owe.</div>
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Done</button><button type="button" className="button button-primary" onClick={onRecordPayment}>Record payment <Icon name="arrow" size={15} /></button></div>
      </section>
    </div>
  )
}

function RecordPaymentModal({
  group,
  initialTransfer,
  existing,
  onClose,
  onSave,
}: {
  group: Group
  initialTransfer?: Transfer
  existing?: Settlement
  onClose: () => void
  onSave: (settlement: Settlement) => void
}) {
  const activeMembers = group.members.filter((member) => !member.archived)
  const defaultCurrency = initialTransfer?.currency ?? Object.keys(getBalances(group))[0] ?? 'USD'
  const [paidBy, setPaidBy] = useState(existing?.paidBy ?? initialTransfer?.from.id ?? activeMembers[0]?.id ?? '')
  const [paidTo, setPaidTo] = useState(existing?.paidTo ?? initialTransfer?.to.id ?? activeMembers[1]?.id ?? '')
  const [currency, setCurrency] = useState(existing?.currency ?? defaultCurrency)
  const [amount, setAmount] = useState(existing
    ? formatMoneyInput(existing.amountMinor, existing.currency)
    : initialTransfer ? formatMoneyInput(initialTransfer.amountMinor, initialTransfer.currency) : '')
  const [date, setDate] = useState(existing?.date ?? getLocalDateInputValue())
  const [method, setMethod] = useState<SettlementMethod>(existing?.method ?? 'Bank transfer')
  const [error, setError] = useState('')
  const amountMinor = parseMoneyToMinorUnits(amount, currency)
  const availableMembers = group.members.filter((member) => !member.archived
    || (existing && [existing.paidBy, existing.paidTo].includes(member.id)))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!date) {
      setError('Choose the date of the payment.')
      return
    }
    if (paidBy === paidTo) {
      setError('Choose two different people for the payment.')
      return
    }
    if (amountMinor === null || !Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      setError(`Enter a valid amount in ${currency}.`)
      return
    }
    onSave({
      id: existing?.id ?? createId(),
      date,
      currency,
      amountMinor,
      paidBy,
      paidTo,
      method,
    })
  }

  return (
    <ModalFrame
      title={existing ? 'Edit payment' : 'Record a payment'}
      description={`Record a payment made in ${group.name}.`}
      onClose={onClose}
      onSubmit={submit}
    >
      <div className="form-two-cols">
        <div>
          <label className="field-label" htmlFor="payment-payer">Paid by</label>
          <select id="payment-payer" className="field-input" value={paidBy} onChange={(event) => { setPaidBy(event.target.value); setError('') }}>
            {availableMembers.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="payment-recipient">Paid to</label>
          <select id="payment-recipient" className="field-input" value={paidTo} onChange={(event) => { setPaidTo(event.target.value); setError('') }}>
            {availableMembers.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}
          </select>
        </div>
      </div>
      <div className="form-two-cols">
        <div>
          <label className="field-label" htmlFor="payment-amount">Amount paid</label>
          <input id="payment-amount" className="field-input" type="text" inputMode="decimal" placeholder={getCurrencyDigits(currency) ? '0.00' : '0'} value={amount} onChange={(event) => { setAmount(event.target.value); setError('') }} required />
        </div>
        <div>
          <label className="field-label" htmlFor="payment-currency">Currency</label>
          <select id="payment-currency" className="field-input" value={currency} onChange={(event) => { setCurrency(event.target.value); setError('') }}>
            {CURRENCY_OPTIONS.map((option) => <option value={option} key={option}>{option}</option>)}
          </select>
        </div>
      </div>
      <div className="form-two-cols">
        <div>
          <label className="field-label" htmlFor="payment-date">Date</label>
          <input id="payment-date" className="field-input" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
        </div>
        <div>
          <label className="field-label" htmlFor="payment-method">How was it paid?</label>
          <select id="payment-method" className="field-input" value={method} onChange={(event) => {
            const selectedMethod = SETTLEMENT_METHOD_OPTIONS.find((option) => option === event.target.value)
            if (selectedMethod) setMethod(selectedMethod)
          }}>
            {SETTLEMENT_METHOD_OPTIONS.map((option) => <option value={option} key={option}>{option}</option>)}
          </select>
        </div>
      </div>
      <div className="currency-note">Payments update balances in this currency only; they do not change expense totals.</div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="button button-primary">{existing ? 'Save changes' : 'Record payment'} <Icon name="arrow" size={15} /></button>
      </div>
    </ModalFrame>
  )
}

function ShareModal({ url, onClose }: { url: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setError('')
    } catch (caught) {
      console.error('Could not copy the invite link.', caught)
      setError('Copy was blocked by the browser. Select and copy the link above.')
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <div className="modal-heading">
          <div><h2 id="share-title">Invite people</h2><p>Share this link with everyone who belongs in this space.</p></div>
          <button type="button" className="icon-button modal-close" aria-label="Close dialog" onClick={onClose}><Icon name="close" size={18} /></button>
        </div>
        <label className="field-label" htmlFor="invite-url">Invite link</label>
        <input id="invite-url" className="field-input invite-url-input" value={url} readOnly onFocus={(event) => event.currentTarget.select()} />
        <div className="invite-warning">Anyone with this link can view and edit this space and choose a member name. Only share it with people you trust.</div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Done</button><button type="button" className="button button-primary" onClick={copyLink}>{copied ? 'Copied' : 'Copy link'} <Icon name="link" size={15} /></button></div>
      </section>
    </div>
  )
}

export default App
