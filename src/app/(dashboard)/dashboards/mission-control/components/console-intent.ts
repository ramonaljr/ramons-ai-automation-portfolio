/**
 * Lets the command palette open a Console tab (or one tool's page) whether or not the Console is on
 * screen yet: the intent waits here until the Console reads it, and an event tells a Console that is
 * already open.
 */

export type ConsoleIntent = { tab: 'hub' | 'tools' | 'runs'; tool?: string }

const EVENT = 'mc-console-intent'
let pending: ConsoleIntent | null = null

export function openConsole(intent: ConsoleIntent) {
  pending = intent
  window.dispatchEvent(new CustomEvent<ConsoleIntent>(EVENT, { detail: intent }))
}

export function takeConsoleIntent(): ConsoleIntent | null {
  const intent = pending

  pending = null

  return intent
}

export function onConsoleIntent(handler: (intent: ConsoleIntent) => void) {
  const listener = (event: Event) => {
    pending = null
    handler((event as CustomEvent<ConsoleIntent>).detail)
  }

  window.addEventListener(EVENT, listener)

  return () => window.removeEventListener(EVENT, listener)
}
