'use client'

import { Fragment, type ReactNode } from 'react'

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }

    const token = match[0]

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={`code-${match.index}`} className='mc-md-inline-code'>
          {token.slice(1, -1)}
        </code>
      )
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={`bold-${match.index}`}>{token.slice(2, -2)}</strong>)
    }

    lastIndex = pattern.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }

  return nodes.length > 0 ? nodes : [text]
}

type Block =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'code'; lang: string; code: string }
  | { type: 'list'; items: string[] }
  | { type: 'paragraph'; lines: string[] }

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i] ?? ''
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      const codeLines: string[] = []

      i += 1

      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[i] ?? '')
        i += 1
      }

      if (i < lines.length) i += 1
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') })
      continue
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed)

    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3

      blocks.push({ type: 'heading', level, text: headingMatch[2] })
      i += 1
      continue
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = []

      while (i < lines.length) {
        const current = (lines[i] ?? '').trim()
        const listMatch = /^[-*]\s+(.+)$/.exec(current)

        if (!listMatch) break
        items.push(listMatch[1])
        i += 1
      }

      blocks.push({ type: 'list', items })
      continue
    }

    const paragraphLines: string[] = []

    while (i < lines.length) {
      const current = lines[i] ?? ''
      const currentTrimmed = current.trim()

      if (
        !currentTrimmed ||
        currentTrimmed.startsWith('```') ||
        /^(#{1,3})\s+/.test(currentTrimmed) ||
        /^[-*]\s+/.test(currentTrimmed)
      ) {
        break
      }

      paragraphLines.push(currentTrimmed)
      i += 1
    }

    if (paragraphLines.length > 0) {
      blocks.push({ type: 'paragraph', lines: paragraphLines })
    } else {
      i += 1
    }
  }

  return blocks
}

export function MarkdownView({ content, className }: { content: string; className?: string }) {
  const blocks = parseBlocks(content)

  return (
    <div className={className ? `mc-md ${className}` : 'mc-md'}>
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          if (block.level === 1) return <h1 key={idx}>{renderInline(block.text)}</h1>
          if (block.level === 2) return <h2 key={idx}>{renderInline(block.text)}</h2>

          return <h3 key={idx}>{renderInline(block.text)}</h3>
        }

        if (block.type === 'code') {
          return (
            <pre key={idx} className='mc-md-pre'>
              {block.lang && <span className='mc-md-lang'>{block.lang}</span>}
              <code>{block.code}</code>
            </pre>
          )
        }

        if (block.type === 'list') {
          return (
            <ul key={idx} className='mc-md-list'>
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx}>{renderInline(item)}</li>
              ))}
            </ul>
          )
        }

        return (
          <p key={idx} className='mc-md-p'>
            {block.lines.map((line, lineIdx) => (
              <Fragment key={lineIdx}>
                {lineIdx > 0 && ' '}
                {renderInline(line)}
              </Fragment>
            ))}
          </p>
        )
      })}
    </div>
  )
}
