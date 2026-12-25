'use client'

import { useMemo, useState, type CSSProperties, type FormEvent } from 'react'

import { Plus } from 'lucide-react'

import { BUILT_ROLES_COUNT, HELPER_ACCESS_OPTIONS, ROLE_COUNTS } from '../data'
import { useDashboard } from '../store'
import type { TeamMember } from '../types'
import {
  BadgePill,
  EmptyNotice,
  FaceAvatar,
  KpiCard,
  Modal,
  PageHeader,
  PillTabs,
  SearchField
} from '../ui'

type TeamFilter = 'all' | 'owner' | 'guest'

export function TeamView() {
  const { teamMembers, inviteTeamMember, updateTeamAccess } = useDashboard()
  const [filter, setFilter] = useState<TeamFilter>('all')
  const [query, setQuery] = useState('')

  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteName, setInviteName] = useState('')
  const [inviteRole, setInviteRole] = useState('Outside help')
  const [inviteAccess, setInviteAccess] = useState<string>(HELPER_ACCESS_OPTIONS[0])

  const [editingMember, setEditingMember] = useState<TeamMember | null>(null)
  const [nextAccess, setNextAccess] = useState<string>(HELPER_ACCESS_OPTIONS[0])

  const activePeople = useMemo(() => teamMembers.filter(member => member.active).length, [teamMembers])
  const pendingInvites = useMemo(() => teamMembers.filter(member => !member.active).length, [teamMembers])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()

    return teamMembers.filter(member => {
      const matchesFilter = filter === 'all' || member.group === filter

      if (!matchesFilter) return false
      if (!q) return true

      return `${member.name} ${member.role} ${member.summary} ${member.access}`
        .toLowerCase()
        .includes(q)
    })
  }, [filter, query, teamMembers])

  const options = [
    { id: 'all' as const, label: 'Everyone' },
    { id: 'owner' as const, label: 'Owner' },
    { id: 'guest' as const, label: 'Helpers' }
  ]

  const handleInviteSubmit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = inviteName.trim()

    if (!trimmed) return

    inviteTeamMember(trimmed, inviteRole.trim() || 'Outside help', inviteAccess)
    setInviteName('')
    setInviteRole('Outside help')
    setInviteAccess(HELPER_ACCESS_OPTIONS[0])
    setInviteOpen(false)
  }

  const openChangeModal = (member: TeamMember) => {
    setEditingMember(member)
    setNextAccess(member.access)
  }

  const handleAccessSave = (event: FormEvent) => {
    event.preventDefault()
    if (!editingMember) return

    updateTeamAccess(editingMember.id, nextAccess)
    setEditingMember(null)
  }

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="Team Members"
        description="One owner runs Brightfold Solar. Outside helpers can view their area, and only you can approve what goes out."
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button type="button" className="bfs-btn" onClick={() => setInviteOpen(true)}>
              <Plus aria-hidden="true" />
              Invite
            </button>
          </div>
        }
      />

      <div className="bfs-kpis bfs-kpis-4">
        <KpiCard
          title="People"
          value={activePeople}
          detail={`1 owner, ${Math.max(activePeople - 1, 0)} helpers`}
        />
        <KpiCard
          title="Built roles"
          value={BUILT_ROLES_COUNT}
          detail={`${ROLE_COUNTS.ai} AI agents, ${ROLE_COUNTS.automation} automations`}
        />
        <KpiCard title="Invites" value={pendingInvites} detail="Waiting for an answer" />
        <KpiCard title="Can approve" value="1" detail="Only you" />
      </div>

      <div className="bfs-tools">
        <PillTabs
          options={options}
          value={filter}
          onChange={setFilter}
          layoutId="bfs-team-filter"
          ariaLabel="Filter team members"
        />
        <SearchField value={query} onChange={setQuery} placeholder="Search people" />
      </div>

      <section className="bfs-card overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyNotice text="Nothing matches that." />
        ) : (
          <div className="bfs-tbl" style={{ '--c': '2fr 1.3fr 1fr .8fr auto' } as CSSProperties}>
            <div className="bfs-tr bfs-th">
              <span>Name</span>
              <span>Access</span>
              <span>Last seen</span>
              <span>Status</span>
              <span />
            </div>
            {filtered.map(member => (
              <div key={member.id} className="bfs-tr">
                <div className="bfs-who">
                  <FaceAvatar name={member.name} color={member.avatarColor} />
                  <span className="bfs-mid">
                    <b>{member.name}</b>
                    <span>{member.summary}</span>
                  </span>
                </div>
                <span className="bfs-x">{member.access}</span>
                <span className="bfs-x">{member.lastSeen}</span>
                <BadgePill tone={member.active ? 'g' : 'k'}>
                  {member.active ? 'Active' : 'Invited'}
                </BadgePill>
                <span className="bfs-ctl">
                  {member.group === 'guest' && (
                    <button
                      type="button"
                      className="bfs-sm"
                      onClick={() => openChangeModal(member)}
                    >
                      Change
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite a helper"
        description="Helpers receive view-only access in this sample company. Approvals stay locked to the owner."
        footer={
          <>
            <button type="button" className="bfs-sm" onClick={() => setInviteOpen(false)}>
              Cancel
            </button>
            <button
              type="submit"
              form="bfs-invite-form"
              className="bfs-btn"
              disabled={!inviteName.trim()}
            >
              Send sample invite
            </button>
          </>
        }
      >
        <form id="bfs-invite-form" className="bfs-modal-form" onSubmit={handleInviteSubmit}>
          <label className="bfs-fld">
            <span>Name or role</span>
            <input
              value={inviteName}
              onChange={event => setInviteName(event.target.value)}
              placeholder="Example: Permit coordinator"
              required
            />
          </label>
          <label className="bfs-fld">
            <span>Relationship</span>
            <input
              value={inviteRole}
              onChange={event => setInviteRole(event.target.value)}
              placeholder="Outside help"
            />
          </label>
          <label className="bfs-fld">
            <span>View-only access scope</span>
            <select value={inviteAccess} onChange={event => setInviteAccess(event.target.value)}>
              {HELPER_ACCESS_OPTIONS.map(scope => (
                <option key={scope} value={scope}>
                  {scope}
                </option>
              ))}
            </select>
          </label>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={editingMember ? `Change access for ${editingMember.name}` : 'Change access'}
        description="Choose a view-only scope. Only the owner can approve outgoing quotes or site visit plans."
        footer={
          <>
            <button type="button" className="bfs-sm" onClick={() => setEditingMember(null)}>
              Cancel
            </button>
            <button type="submit" form="bfs-access-form" className="bfs-btn">
              Update access
            </button>
          </>
        }
      >
        <form id="bfs-access-form" className="bfs-modal-form" onSubmit={handleAccessSave}>
          <label className="bfs-fld">
            <span>View-only scope</span>
            <select value={nextAccess} onChange={event => setNextAccess(event.target.value)}>
              {HELPER_ACCESS_OPTIONS.map(scope => (
                <option key={scope} value={scope}>
                  {scope}
                </option>
              ))}
            </select>
          </label>
        </form>
      </Modal>
    </div>
  )
}
