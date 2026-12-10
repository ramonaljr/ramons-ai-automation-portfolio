import type { ConnectorLightState, ConnectorStatus } from './actions'

export type ConnectorLight = { state: ConnectorLightState; label: string; tone: 'ok' | 'warn' | 'neutral'; hint: string }

/** The one place that decides what a connector's light says, so the header, Apps and Settings agree. */
export function connectorLight(connector: Pick<ConnectorStatus, 'enabled' | 'state'>): ConnectorLight {
  const state = connector.state ?? (connector.enabled ? 'unverified' : 'paused')

  switch (state) {
    case 'on':
      return { state, label: 'On', tone: 'ok', hint: 'Configured here and active in n8n' }
    case 'inactive_in_n8n':
      return { state, label: 'Off in n8n', tone: 'warn', hint: 'Configured here, but its n8n workflow is switched off' }
    case 'unverified':
      return {
        state,
        label: 'Not verified',
        tone: 'neutral',
        hint: 'Configured here; add N8N_API_KEY so Mission Control can check the n8n workflow'
      }
    default:
      return { state: 'paused', label: 'Paused', tone: 'neutral', hint: 'Not switched on in Mission Control' }
  }
}

/** Connectors that are really live: configured here and active in n8n. */
export function liveConnectorCount(connectors: Pick<ConnectorStatus, 'enabled' | 'state'>[]): number {
  return connectors.filter(connector => connectorLight(connector).state === 'on').length
}
