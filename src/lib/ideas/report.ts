import { autoName, fmtKpi, fmtNum, fmtRange, fmtUsd, netMonthOf, rangeOf } from './pure'
import type {
  AutomationDesign,
  BusinessBrief,
  BusinessIdea,
  BusinessRankItem,
  IdeaRunRow,
  OutcomeBrief,
  OutcomeImpactItem
} from './types'

export const xmlClean = (s: unknown) =>
  String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')

const xmlEsc = (s: unknown) =>
  xmlClean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)

  for (let n = 0; n < 256; n++) {
    let c = n

    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }

  return t
})()

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff

  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)

  return (c ^ 0xffffffff) >>> 0
}

export function zipStore(files: Array<{ name: string; data: string | Uint8Array }>): Uint8Array {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0

  for (const f of files) {
    const nameBytes = enc.encode(f.name)
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data
    const crc = crc32(data)
    const lh = new Uint8Array(30 + nameBytes.length)
    const dv = new DataView(lh.buffer)

    dv.setUint32(0, 0x04034b50, true)
    dv.setUint16(4, 20, true)
    dv.setUint32(14, crc, true)
    dv.setUint32(18, data.length, true)
    dv.setUint32(22, data.length, true)
    dv.setUint16(26, nameBytes.length, true)
    lh.set(nameBytes, 30)
    parts.push(lh, data)

    const ch = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(ch.buffer)

    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, data.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    ch.set(nameBytes, 46)
    central.push(ch)
    offset += lh.length + data.length
  }

  const cSize = central.reduce((s, b) => s + b.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)

  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, cSize, true)
  ev.setUint32(16, offset, true)

  const total = offset + cSize + eocd.length
  const out = new Uint8Array(total)
  let pos = 0

  for (const b of [...parts, ...central, eocd]) {
    out.set(b, pos)
    pos += b.length
  }

  return out
}

type DocBlock = { t: 'h1' | 'h2' | 'p'; text: string }

function buildMinimalDocx(title: string, blocks: DocBlock[]): Uint8Array {
  const body = blocks
    .map(b => {
      const sz = b.t === 'h1' ? 32 : b.t === 'h2' ? 24 : 21
      const bold = b.t !== 'p' ? '<w:b/>' : ''

      return `<w:p><w:r><w:rPr>${bold}<w:sz w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${xmlEsc(b.text)}</w:t></w:r></w:p>`
    })
    .join('')

  const docXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` +
    `<w:p><w:r><w:rPr><w:b/><w:sz w:val="40"/></w:rPr><w:t>${xmlEsc(title)}</w:t></w:r></w:p>` +
    body +
    `<w:sectPr/></w:body></w:document>`

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `</Types>`

  const rels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`

  return zipStore([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: docXml }
  ])
}

export function buildBusinessDocx(row: IdeaRunRow): { name: string; mime: string; bytes: Uint8Array } {
  const d = row.data
  const title = String(row.input?.text ?? row.run)
  const blocks: DocBlock[] = [{ t: 'p', text: `Prepared by Ramon Vallejera · ${d.date ?? row.created_at.slice(0, 10)}` }]
  const ranking = (d.ranking ?? []) as BusinessRankItem[]
  const ideas = (d.ideas ?? []) as BusinessIdea[]
  const briefs = (d.briefs ?? []) as BusinessBrief[]

  blocks.push({ t: 'h1', text: 'Ranked ideas' })

  for (const r of ranking) {
    const idea = ideas.find(i => i.id === r.id)

    blocks.push({
      t: 'p',
      text: `#${r.rank ?? '?'} ${idea?.title ?? r.id} — Score ${r.total ?? '—'}${r.recommendation ? ` [${r.recommendation}]` : ''}`
    })
  }

  if (briefs.length) {
    blocks.push({ t: 'h1', text: 'Briefs' })

    for (const b of briefs) {
      const idea = ideas.find(i => i.id === b.id)

      blocks.push({ t: 'h2', text: `${b.id}: ${idea?.title ?? b.id}` })
      if (b.problem) blocks.push({ t: 'p', text: `Problem: ${b.problem}` })
      if (b.solution) blocks.push({ t: 'p', text: `Solution: ${b.solution}` })
      if (b.mvp) blocks.push({ t: 'p', text: `MVP: ${b.mvp}` })
      if (b.first_customers) blocks.push({ t: 'p', text: `First customers: ${b.first_customers}` })

      if (b.economics) {
        blocks.push({
          t: 'p',
          text: `Economics: ${b.economics.pricing_model ?? ''} | WTP: ${b.economics.target_wtp_evidence ?? ''} | Build: ${b.economics.estimated_build_cost ?? ''} | $10k MRR: ${b.economics.path_to_first_10k_mrr ?? ''}`
        })
      }

      if (b.risks) blocks.push({ t: 'p', text: `Risks: ${b.risks}` })
    }
  }

  return {
    name: `${row.run}.docx`,
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes: buildMinimalDocx(`Business ideas report: ${title}`, blocks)
  }
}

export function buildAutomationZip(
  row: IdeaRunRow,
  { pricing = false }: { pricing?: boolean } = {}
): { name: string; mime: string; bytes: Uint8Array } {
  const d = row.data
  const title = String(row.input?.text ?? row.run)
  const blocks: DocBlock[] = [{ t: 'p', text: `Prepared by Ramon Vallejera · ${d.date ?? row.created_at.slice(0, 10)}` }]
  const autos = (d.automations ?? []) as AutomationDesign[]
  const impact = (d.impact ?? []) as OutcomeImpactItem[]
  const briefs = (d.briefs ?? []) as OutcomeBrief[]

  if (d.map?.targets?.length) {
    blocks.push({ t: 'h1', text: 'Targets' })

    for (const t of d.map.targets) {
      blocks.push({
        t: 'p',
        text: `${t.kpi}: Baseline ${fmtKpi(rangeOf(t.baseline), t.unit)} -> Target ${fmtKpi(rangeOf(t.target), t.unit)}`
      })
    }
  }

  blocks.push({ t: 'h1', text: 'Workflows' })

  for (const imp of impact) {
    const a = autos.find(x => x.id === imp.id)
    const net = netMonthOf(imp)
    const pb = rangeOf(imp.payback_weeks)

    blocks.push({
      t: 'p',
      text: `${imp.id} ${autoName(a, imp.id)}: Net ${fmtUsd(net)}/mo | ${fmtRange(rangeOf(imp.effort_hours))} build hrs | Payback ${pb ? `${fmtRange(pb)} wks` : imp.payback_note ?? 'n/a'} | ${imp.outcome_per_hour != null ? `$${fmtNum(imp.outcome_per_hour)}/hr` : 'n/a'}`
    })
  }

  for (const b of briefs) {
    const a = autos.find(x => x.id === b.id)

    blocks.push({ t: 'h2', text: `${b.id}: ${autoName(a, b.id)}` })
    if (b.promise) blocks.push({ t: 'p', text: b.promise })
    if (b.pilot) blocks.push({ t: 'p', text: `Pilot: ${b.pilot}` })

    if (pricing && b.pricing) {
      blocks.push({
        t: 'p',
        text: `Pricing offer: Setup ${fmtUsd(rangeOf(b.pricing.setup_usd))}, Monthly ${fmtUsd(rangeOf(b.pricing.monthly_usd))}/mo. ${b.pricing.math ?? ''}`
      })
    }
  }

  const docx = buildMinimalDocx(`Automation report: ${title}`, blocks)
  const files: Array<{ name: string; data: string | Uint8Array }> = [{ name: 'report.docx', data: docx }]
  const made: string[] = []

  for (const [id, ex] of Object.entries(d.exports ?? {})) {
    if (ex.n8n) {
      const fn = `exports/${id}.n8n.json`

      files.push({ name: fn, data: JSON.stringify(ex.n8n, null, 2) })
      made.push(`${fn} (importable n8n workflow)`)
    }

    if (ex.checklist) {
      const fn = `exports/${id}.checklist.md`

      files.push({ name: fn, data: ex.checklist })
      made.push(`${fn} (n8n setup checklist)`)
    }

    if (ex.make) {
      const fn = `exports/${id}.make.guide.json`

      files.push({ name: fn, data: JSON.stringify(ex.make, null, 2) })
      made.push(`${fn} (Make manual build guide — beta)`)
    }

    if (ex.zapier) {
      const fn = `exports/${id}.zapier.guide.json`

      files.push({ name: fn, data: JSON.stringify(ex.zapier, null, 2) })
      made.push(`${fn} (Zapier manual build guide)`)
    }
  }

  files.push({
    name: 'README.txt',
    data: [`Automation report: ${title}`, '', 'report.docx — Written report', ...made].join('\n')
  })

  return { name: `${row.run}.zip`, mime: 'application/zip', bytes: zipStore(files) }
}
