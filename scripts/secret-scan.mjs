#!/usr/bin/env node
// Looks for secrets before they reach a commit. With no arguments it checks the lines added in the
// staged changes; with file paths it checks those files whole. A line that holds a known example on
// purpose can end with `secret-scan: allow`. Exits 1 when it finds something.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

export const RULES = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{20,}\b/],
  ['Slack token', /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/],
  ['Stripe live key', /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/],
  ['OpenAI or Anthropic key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}\b/],
  ['JSON web token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  [
    'hard-coded secret',
    /\b(?:api[_-]?key|secret|password|passwd|service[_-]?role[_-]?key|access[_-]?token)\b\s*[:=]\s*['"][^'"\s]{16,}['"]/i
  ]
]

const BLOCKED_FILES = [/(^|\/)\.env(\.(?!example$)[^/]*)?$/, /\.(pem|p12|pfx|key)$/, /(^|\/)id_(rsa|ed25519)$/]

export function scanText(text, file = '') {
  const hits = []

  text.split('\n').forEach((line, index) => {
    if (/secret-scan: allow/.test(line)) return

    for (const [name, rule] of RULES) {
      if (rule.test(line)) hits.push({ file, line: index + 1, rule: name })
    }
  })

  return hits
}

export function blockedFile(file) {
  return BLOCKED_FILES.some(rule => rule.test(file))
}

function staged() {
  const names = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)

  const hits = names.filter(blockedFile).map(file => ({ file, line: 0, rule: 'file that should never be committed' }))

  for (const file of names) {
    const diff = execFileSync('git', ['diff', '--cached', '-U0', '--', file], { encoding: 'utf8' })

    const added = diff
      .split('\n')
      .filter(line => line.startsWith('+') && !line.startsWith('+++'))
      .map(line => line.slice(1))
      .join('\n')

    hits.push(...scanText(added, file).map(hit => ({ ...hit, line: 0 })))
  }

  return hits
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())

if (isMain) {
  const files = process.argv.slice(2)

  const hits = files.length
    ? files.flatMap(file =>
        blockedFile(file)
          ? [{ file, line: 0, rule: 'file that should never be committed' }]
          : scanText(readFileSync(file, 'utf8'), file)
      )
    : staged()

  if (hits.length) {
    for (const hit of hits) console.error(`secret-scan: ${hit.rule} in ${hit.file}${hit.line ? `:${hit.line}` : ''}`)
    console.error('secret-scan: commit stopped. Move the value to an environment variable.')
    process.exit(1)
  }

  console.log('secret-scan: nothing found')
}
