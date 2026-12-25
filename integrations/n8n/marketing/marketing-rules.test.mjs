import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  agentJobInput,
  checkCharacterBounds,
  checkNoPersonalLeaks,
  checkNoSavingsPromises,
  checkSlotStillFree,
  findCompletedJob,
  formatQueueEntry,
  longDate,
  pickNextPostSlot,
  validateMarketingDraft
} from './marketing-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))
const dana = findCompletedJob(data.completedJobs, 'BF-1042')

const cleanDraft = {
  headline: 'Fresh 6.6 kW solar and 10 kWh battery in Bayside',
  post: 'Thanks to Dana in Bayside for welcoming our crew to install a 6.6 kW solar system and 10 kWh battery. The team explained the inverter app, checked every connection, and left the driveway spotless.',
  hashtags: ['#BrightfoldSolar', '#Bayside', '#HomeBattery'],
  reply: 'Thank you so much for the five-star review, Dana. We are glad our crew explained the inverter app clearly and left everything tidy.'
}

test('finds a completed job case-insensitively and separates private fields', () => {
  const job = findCompletedJob(data.completedJobs, ' bf-1042 ')

  assert.equal(job.jobNumber, 'BF-1042')
  assert.equal(job.firstName, 'Dana')
  assert.equal(job.suburb, 'Bayside')
  assert.deepEqual(job.privateInfo, {
    surname: 'Whitlock',
    streetAddress: '14 Harbour View Crescent'
  })
})

test('rejects unknown jobs, already queued jobs, missing permission, and bad rating', () => {
  assert.throws(() => findCompletedJob(data.completedJobs, 'BF-9999'), /No completed job has the number BF-9999/)
  assert.throws(
    () => findCompletedJob(data.completedJobs, 'BF-1042', [{ jobNumber: 'BF-1042', slotDate: '2027-01-19' }]),
    /already queued for 2027-01-19/
  )
  assert.throws(
    () => findCompletedJob([{ ...data.completedJobs[0], permissionToShare: false }], 'BF-1042'),
    /does not have customer permission/
  )
  assert.throws(
    () => findCompletedJob([{ ...data.completedJobs[0], rating: 6 }], 'BF-1042'),
    /whole number from 1 to 5/
  )
})

test('agentJobInput strips surname and street address before sending to AI agents', () => {
  const safeInput = agentJobInput(dana)

  assert.equal('surname' in safeInput, false)
  assert.equal('streetAddress' in safeInput, false)
  assert.equal('privateInfo' in safeInput, false)
  assert.equal(safeInput.firstName, 'Dana')
  assert.equal(safeInput.suburb, 'Bayside')
})

test('allows honest marketing copy without savings promises', () => {
  assert.deepEqual(checkNoSavingsPromises(cleanDraft.post), [])
  assert.deepEqual(checkNoSavingsPromises(cleanDraft.reply), [])
})

test('catches banned guaranteed savings and fixed bill claims', () => {
  assert.ok(checkNoSavingsPromises('Guaranteed yearly savings for every home').length > 0)
  assert.ok(checkNoSavingsPromises('You will save $2,400 every year').length > 0)
  assert.ok(checkNoSavingsPromises('Cut your power bill by 80% immediately').length > 0)
  assert.ok(checkNoSavingsPromises('Enjoy zero power bills once installed').length > 0)
  assert.ok(checkNoSavingsPromises('This battery pays for itself in 3 years').length > 0)
  assert.ok(checkNoSavingsPromises('We promise real savings from day one').length > 0)
})

test('allows first name and suburb while catching surname, address, email, and phone leaks', () => {
  assert.deepEqual(checkNoPersonalLeaks(cleanDraft.post, dana.privateInfo), [])
  assert.match(checkNoPersonalLeaks('Installed for Dana Whitlock today', dana.privateInfo)[0], /surname leaked/i)
  assert.match(checkNoPersonalLeaks('Visit 14 Harbour View Crescent to see it', dana.privateInfo)[0], /Street address leaked/i)
  assert.match(checkNoPersonalLeaks('Another happy roof on harbour view crescent', dana.privateInfo)[0], /Street name leaked/i)
  assert.match(checkNoPersonalLeaks('Write to dana@example.com for details', dana.privateInfo)[0], /Email address/i)
  assert.match(checkNoPersonalLeaks('Call us on 0412 345 678', dana.privateInfo)[0], /Phone number/i)
})

test('enforces character bounds on headline, post, and review reply', () => {
  assert.deepEqual(checkCharacterBounds(cleanDraft), [])
  assert.match(checkCharacterBounds({ ...cleanDraft, headline: 'Solar' })[0], /Headline is too short/)
  assert.match(checkCharacterBounds({ ...cleanDraft, headline: 'A'.repeat(85) })[0], /Headline is too long/)
  assert.match(checkCharacterBounds({ ...cleanDraft, post: 'Too short post.' })[0], /Spotlight post is too short/)
  assert.match(checkCharacterBounds({ ...cleanDraft, post: 'A'.repeat(520) })[0], /Spotlight post is too long/)
  assert.match(checkCharacterBounds({ ...cleanDraft, reply: 'Thanks!' })[0], /Review reply is too short/)
  assert.match(checkCharacterBounds({ ...cleanDraft, reply: 'A'.repeat(360) })[0], /Review reply is too long/)
})

test('validateMarketingDraft passes a clean draft and reports failing checks clearly', () => {
  const passed = validateMarketingDraft(cleanDraft, dana.privateInfo)

  assert.equal(passed.ok, true)
  assert.equal(passed.errors.length, 0)
  assert.equal(passed.checks.length, 3)
  assert.ok(passed.checks.every(check => check.ok))

  const failed = validateMarketingDraft(
    {
      headline: 'Solar',
      post: 'Dana Whitlock at 14 Harbour View Crescent now gets guaranteed yearly savings on power.',
      hashtags: [],
      reply: 'Thanks Dana for choosing us for your solar and battery installation in Bayside!'
    },
    dana.privateInfo
  )

  assert.equal(failed.ok, false)
  assert.ok(failed.checks.every(check => !check.ok))
  assert.ok(failed.errors.length >= 3)
})

test('picks the next free weekday posting slot skipping weekends and booked dates', () => {
  // 2027-01-13 (Wed) -> skips 14 (Thu), 15 (Fri), 16-17 (weekend), 18 (Mon) -> 2027-01-19 (Tue)
  assert.equal(pickNextPostSlot('2027-01-13', data.postingQueue, data.postLog), '2027-01-19')
  // Friday moves straight to Monday when queue is empty
  assert.equal(pickNextPostSlot('2027-01-15', []), '2027-01-18')
  // Post log dates also block slots
  assert.equal(
    pickNextPostSlot('2027-01-13', data.postingQueue, [{ jobNumber: 'BF-1041', slotDate: '2027-01-19' }]),
    '2027-01-20'
  )
})

test('rejects invalid queue dates or missing date column', () => {
  assert.throws(() => pickNextPostSlot('2027-01-13', [{ date: '19/01/2027' }]), /YYYY-MM-DD/)
  assert.throws(() => pickNextPostSlot('2027-01-13', [{ Date: '2027-01-14', title: 'x' }]), /no date column/)
  assert.equal(pickNextPostSlot('2027-01-13', [{}]), '2027-01-14')
})

test('re-checks slot availability after approval before saving', () => {
  const plan = { jobNumber: 'BF-1042', slotDate: '2027-01-19' }

  assert.doesNotThrow(() => checkSlotStillFree([{}], plan))
  assert.doesNotThrow(() => checkSlotStillFree([{ jobNumber: 'BF-1043', slotDate: '2027-01-20' }], plan))
  assert.throws(() => checkSlotStillFree([{ jobNumber: 'BF-1042', slotDate: '2027-01-22' }], plan), /already queued/)
  assert.throws(() => checkSlotStillFree([{ jobNumber: 'BF-1043', slotDate: '2027-01-19' }], plan), /was taken while the post waited/)
})

test('formats queue entry and long date with first name only and no em dashes', () => {
  assert.equal(longDate('2027-01-19'), 'Tuesday 19 January 2027')

  const formatted = formatQueueEntry({
    job: dana,
    draft: cleanDraft,
    slotDate: '2027-01-19',
    platform: 'Instagram'
  })

  assert.equal(formatted.row.firstName, 'Dana')
  assert.equal(formatted.row.status, 'approved_draft')
  assert.equal(formatted.row.slotDate, '2027-01-19')
  assert.equal(formatted.preview.subject, 'Spotlight post draft for Tuesday 19 January 2027 (not published)')
  assert.doesNotMatch(JSON.stringify(formatted), /Whitlock|Harbour View|\u2014/)
})
