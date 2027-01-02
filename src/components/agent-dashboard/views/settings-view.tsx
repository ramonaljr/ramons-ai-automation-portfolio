'use client'

import { useState, type CSSProperties } from 'react'

import { Save } from 'lucide-react'

import { useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import { BadgePill, PageHeader, PillTabs, ToggleSwitch } from '../ui'

type SettingsTab = 'gen' | 'ai' | 'safe'

export function SettingsView() {
  const dataset = useDataset()

  const {
    settings,
    updateSettings,
    saveSettings,
    emergencyPaused,
    toggleEmergencyPause,
    governanceState,
    toggleGovernanceSwitch,
    showToast
  } = useDashboard()

  const [tab, setTab] = useState<SettingsTab>('gen')

  const options = [
    { id: 'gen' as const, label: 'General' },
    { id: 'ai' as const, label: 'AI models' },
    { id: 'safe' as const, label: 'Safety & Governance' }
  ]

  const lockedToast = () => showToast('This safety rule always stays on.')

  return (
    <div className="bfs-view">
      <PageHeader
        title="Settings"
        description={dataset.copy.settings.description}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button type="button" className="bfs-btn" onClick={saveSettings}>
              <Save aria-hidden="true" />
              Save changes
            </button>
          </div>
        }
      />

      <div className="bfs-tools">
        <PillTabs
          options={options}
          value={tab}
          onChange={setTab}
          layoutId={`bfs-settings-tab-${dataset.id}`}
          ariaLabel="Settings sections"
        />
      </div>

      {tab === 'gen' && (
        <div className="bfs-two bfs-set">
          <section className="bfs-card">
            <h2>Company</h2>
            <label className="bfs-fld">
              <span>Name</span>
              <input
                value={settings.companyName}
                onChange={event => updateSettings({ companyName: event.target.value })}
              />
            </label>
            <label className="bfs-fld">
              <span>Reply language</span>
              <select
                value={settings.language}
                onChange={event => updateSettings({ language: event.target.value })}
              >
                {dataset.copy.settings.languageOptions.map(lang => (
                  <option key={lang}>{lang}</option>
                ))}
              </select>
            </label>
            <label className="bfs-fld">
              <span>Working days</span>
              <select
                value={settings.workingDays}
                onChange={event => updateSettings({ workingDays: event.target.value })}
              >
                <option>Monday to Friday</option>
                <option>Every day</option>
              </select>
            </label>
          </section>

          <section className="bfs-card">
            <h2>How it reaches you</h2>
            <div className="bfs-opt">
              <span className="bfs-mid">
                <b>Slack</b>
                <span>Approval forms</span>
              </span>
              <ToggleSwitch
                label="Slack approval forms"
                checked={settings.slackAlerts}
                onToggle={() => updateSettings({ slackAlerts: !settings.slackAlerts })}
              />
            </div>
            <div className="bfs-opt">
              <span className="bfs-mid">
                <b>Email</b>
                <span>A summary each morning</span>
              </span>
              <ToggleSwitch
                label="Morning email summary"
                checked={settings.emailSummary}
                onToggle={() => updateSettings({ emailSummary: !settings.emailSummary })}
              />
            </div>
            <div className="bfs-opt">
              <span className="bfs-mid">
                <b>Quiet hours</b>
                <span>Nothing between 8 PM and 7 AM</span>
              </span>
              <ToggleSwitch
                label="Quiet hours"
                checked={settings.quietHours}
                onToggle={() => updateSettings({ quietHours: !settings.quietHours })}
              />
            </div>
          </section>
        </div>
      )}

      {tab === 'ai' && (
        <div className="bfs-two bfs-set">
          <section className="bfs-card">
            <h2>AI models</h2>
            <div className="bfs-opt">
              <span className="bfs-mid">
                <b>Free models</b>
                <span>Used by all {dataset.roleCounts.ai} built agents</span>
              </span>
              <BadgePill tone="g">In use</BadgePill>
            </div>
            <div className="bfs-opt">
              <span className="bfs-mid">
                <b>Paid models</b>
                <span>Off, so AI never adds to the bill</span>
              </span>
              <ToggleSwitch
                label="Paid models"
                checked={settings.paidModels}
                onToggle={() => updateSettings({ paidModels: !settings.paidModels })}
              />
            </div>
          </section>

          <section className="bfs-card">
            <h2>Writing style</h2>
            <div className="bfs-opt">
              <span className="bfs-mid">
                <b>Creativity</b>
                <span>Low keeps answers close to the facts</span>
              </span>
              <output htmlFor="bfs-creativity-slider">{settings.creativity.toFixed(1)}</output>
            </div>
            <input
              id="bfs-creativity-slider"
              className="bfs-rng"
              type="range"
              min="0"
              max="1"
              step="0.1"
              value={settings.creativity}
              style={{ '--p': `${settings.creativity * 100}%` } as CSSProperties}
              aria-label="Creativity"
              onChange={event => updateSettings({ creativity: Number(event.target.value) })}
            />
            <div className="bfs-opt">
              <span className="bfs-mid">
                <b>Try again once</b>
                <span>If an answer cannot be read</span>
              </span>
              <ToggleSwitch
                label="Try again once"
                checked={settings.retryOnce}
                onToggle={() => updateSettings({ retryOnce: !settings.retryOnce })}
              />
            </div>
          </section>
        </div>
      )}

      {tab === 'safe' && (
        <div className="bfs-side2 bfs-set">
          <section className="bfs-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2>Safety &amp; Governance</h2>
                <p className="text-[0.84rem] text-[var(--bfs-text)]">
                  Pause all AI agents in one click or control individual safety guardrails. Locked rules cannot be turned off.
                </p>
              </div>
              <BadgePill tone={emergencyPaused ? 'w' : 'g'}>
                {emergencyPaused ? 'Paused' : 'Online'}
              </BadgePill>
            </div>

            <div className="bfs-opt">
              <span className="bfs-mid">
                <b>Emergency Pause All AI Agents</b>
                <span>Immediately halts AI drafting across all departments while keeping deterministic safety checks inspectable</span>
              </span>
              <ToggleSwitch
                label="Emergency Pause All AI Agents"
                checked={emergencyPaused}
                onToggle={toggleEmergencyPause}
              />
            </div>

            <div className="divide-y divide-[var(--bfs-hair)] border-t border-[var(--bfs-hair)]">
              {dataset.brain.governanceSwitches.map(sw => {
                const isOn = Boolean(governanceState[sw.id])

                return (
                  <div key={sw.id} className="bfs-opt">
                    <span className="bfs-mid">
                      <b className="inline-flex flex-wrap items-center gap-2">
                        {sw.label}
                        <BadgePill tone={sw.locked ? 'w' : 'n'}>
                          {sw.locked ? 'Locked' : sw.scope}
                        </BadgePill>
                      </b>
                      <span>{sw.description}</span>
                    </span>
                    <ToggleSwitch
                      label={sw.label}
                      checked={sw.locked ? true : isOn}
                      locked={sw.locked}
                      onToggle={() => toggleGovernanceSwitch(sw.id)}
                    />
                  </div>
                )
              })}

              <div className="bfs-opt">
                <span className="bfs-mid">
                  <b className="inline-flex flex-wrap items-center gap-2">
                    Ask before sending
                    <BadgePill tone="w">Locked</BadgePill>
                  </b>
                  <span>Nothing goes out without {dataset.ownerLabel} sign-off</span>
                </span>
                <ToggleSwitch
                  label="Ask before sending"
                  checked
                  locked
                  onToggle={lockedToast}
                />
              </div>

              <div className="bfs-opt">
                <span className="bfs-mid">
                  <b className="inline-flex flex-wrap items-center gap-2">
                    {dataset.copy.settings.safetyCheckTitle}
                    <BadgePill tone="w">Locked</BadgePill>
                  </b>
                  <span>{dataset.copy.settings.safetyCheckDesc}</span>
                </span>
                <ToggleSwitch
                  label={dataset.copy.settings.safetyCheckTitle}
                  checked
                  locked
                  onToggle={lockedToast}
                />
              </div>
            </div>
          </section>

          <section className="bfs-card">
            <h2>Limits</h2>
            <label className="bfs-fld">
              <span>Send work back at most</span>
              <select
                value={settings.maxSendBacks}
                onChange={event => updateSettings({ maxSendBacks: event.target.value })}
              >
                <option>2 times, then ask you</option>
                <option>1 time, then ask you</option>
              </select>
            </label>
            <label className="bfs-fld">
              <span>Wait for your answer</span>
              <select
                value={settings.waitDays}
                onChange={event => updateSettings({ waitDays: event.target.value })}
              >
                <option>2 days</option>
                <option>1 day</option>
              </select>
            </label>
          </section>
        </div>
      )}
    </div>
  )
}
