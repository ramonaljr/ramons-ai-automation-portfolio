'use client'

import { useMemo, useState, type CSSProperties, type FormEvent } from 'react'

import { Plus } from 'lucide-react'

import { useDataset } from '../dataset-context'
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
  const dataset = useDataset()
  const { teamMembers, inviteTeamMember, updateTeamAccess } = useDashboard()
  const [filter, setFilter] = useState<TeamFilter>('all')
  const [query, setQuery] = useState('')

  const defaultAccess = dataset.helperAccessOptions[0] ?? dataset.copy.team.defaultHelperAccessFallback
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteName, setInviteName] = useState('')
  const [inviteRole, setInviteRole] = useState(dataset.copy.team.defaultHelperRole)
  const [inviteAccess, setInviteAccess] = useState<string>(defaultAccess)

  const [editingMember, setEditingMember] = useState<TeamMember | null>(null)
  const [nextAccess, setNextAccess] = useState<string>(defaultAccess)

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

  const ownerRoleHeading = dataset.copy.team.ownerRoleHeading ?? dataset.ownerLabel

  const options = [
    { id: 'all' as const, label: 'Everyone' },
    { id: 'owner' as const, label: ownerRoleHeading },
    { id: 'guest' as const, label: 'Helpers' }
  ]

  const handleInviteSubmit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = inviteName.trim()

    if (!trimmed) return

    inviteTeamMember(trimmed, inviteRole.trim() || dataset.copy.team.defaultHelperRole, inviteAccess)
    setInviteName('')
    setInviteRole(dataset.copy.team.defaultHelperRole)
    setInviteAccess(defaultAccess)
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
    <div className="bfs-view">
      <PageHeader
        title="Team Members"
        description={dataset.copy.team.description}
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
          detail={`1 ${ownerRoleHeading.toLowerCase()}, ${Math.max(activePeople - 1, 0)} helpers`}
        />
        <KpiCard
          title="Built roles"
          value={dataset.builtRolesCount}
          detail={`${dataset.roleCounts.ai} AI agents, ${dataset.roleCounts.automation} automations`}
        />
        <KpiCard title="Invites" value={pendingInvites} detail="Waiting for an answer" />
        <KpiCard title="Can approve" value="1" detail={`Only ${dataset.ownerLabel}`} />
      </div>

      <div className="bfs-tools">
        <PillTabs
          options={options}
          value={filter}
          onChange={setFilter}
          layoutId={`bfs-team-filter-${dataset.id}`}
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
        description={dataset.copy.team.inviteModalDesc}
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
              placeholder={dataset.copy.team.invitePlaceholder}
              required
            />
          </label>
          <label className="bfs-fld">
            <span>Relationship</span>
            <input
              value={inviteRole}
              onChange={event => setInviteRole(event.target.value)}
              placeholder={dataset.copy.team.defaultHelperRole}
            />
          </label>
          <label className="bfs-fld">
            <span>View-only access scope</span>
            <select value={inviteAccess} onChange={event => setInviteAccess(event.target.value)}>
              {dataset.helperAccessOptions.map(scope => (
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
        description={dataset.copy.team.changeModalDesc}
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
              {dataset.helperAccessOptions.map(scope => (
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
