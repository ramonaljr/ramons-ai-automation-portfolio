import layout from '@/content/demos/ai-review-replies.layout.json'
import { clock, dayFrom, slackLines, stamp } from '@/lib/demos/sample'
import type { DemoBundle, DemoLayout, DemoOutcome, DemoScenario } from '@/lib/demos/types'

/**
 * Reviews for Tarn & Thistle, the fictional restaurant the build was made for.
 *
 * This is the second of its two workflows: the first looks for new reviews and
 * starts one run of this per review. The guests, reviews and AI drafts are the
 * ones from the build's own test run. The two Google steps are switched off in
 * the build (they need a verified business), so the reply is saved in the
 * sheet beside the review, and items pass straight through those steps.
 */

const CHANNEL = 'operations'
const APP = 'Automation Bot'
const SIGN_OFF = 'The Tarn & Thistle team'
const FILE = 'Tarn & Thistle - Google Reviews'
const MODEL = 'gpt-6-luna'

const REVIEW_COLUMNS = [
  'Review ID',
  'Guest',
  'Stars',
  'Review',
  'Posted',
  'Last changed',
  'Owner reply',
  'Owner reply posted'
]

type Review = {
  reviewId: string
  guest: string
  stars: number
  review: string

  /** Days ago, and the time of day. */
  ago: number
  at: string
  tone: 'Happy' | 'Mixed' | 'Unhappy'
  about: string[]
  serious: boolean
  likelyProblem: string
  whatToCheck: string
  draft: string
  checkFirst: string
}

const MARISOL: Review = {
  reviewId: 'TT-1011',
  guest: 'Marisol Tan',
  stars: 5,
  review:
    "Took my parents here for their anniversary. The slow-cooked lamb shoulder was the best thing I've eaten all year, and our server looked after my dad, who is hard of hearing, without making a fuss about it. We'll be back in the new year.",
  ago: 1,
  at: '21:20',
  tone: 'Happy',
  about: ['Slow-cooked lamb shoulder', 'Attentive service'],
  serious: false,
  likelyProblem: '',
  whatToCheck: '',
  draft:
    'Hi Marisol, thank you for celebrating your parents’ anniversary with us. We’re so glad the slow-cooked lamb shoulder was a highlight and that your server made your dad feel comfortable. We truly appreciate your kind words and look forward to welcoming you back in the new year.',
  checkFirst: ''
}

const DEVIN: Review = {
  reviewId: 'TT-1010',
  guest: 'Devin Okoro',
  stars: 1,
  review:
    'Booked for 7 and we were not seated until 7:50. Nobody said sorry. My fish was cold in the middle when it finally came, and I had to ask twice for the bill. $140 for that? Not coming back.',
  ago: 1,
  at: '22:14',
  tone: 'Unhappy',
  about: ['Seating delay', 'Cold fish', 'Delayed bill'],
  serious: false,
  likelyProblem:
    'The group waited 50 minutes to be seated, the fish was cold in the middle, and the bill took two requests.',
  whatToCheck: 'Check the seating delay, the fish temperature, and the wait for the bill.',
  draft:
    'Hi Devin, I’m sorry you waited until 7:50 to be seated, that your fish was cold in the middle, and that you had to ask twice for the bill. I’m also sorry nobody apologized at the time. Please write to us at hello@tarnandthistle.example.',
  checkFirst: ''
}

const PRIYA: Review = {
  reviewId: 'TT-1009',
  guest: 'Priya Nand',
  stars: 5,
  review:
    'Lovely room and the mushroom pie is wonderful. One thing though, I was ill all night after the oysters and so was my sister. Thought you should know.',
  ago: 2,
  at: '10:05',
  tone: 'Mixed',
  about: ['Room', 'Mushroom pie', 'Illness after oysters'],
  serious: true,
  likelyProblem: 'The guest and her sister were ill all night after eating oysters.',
  whatToCheck: 'Check the oysters served during the visit.',
  draft:
    'Hi Priya, thank you for your kind words about the room and mushroom pie. I’m very sorry to hear what happened, and we take this seriously. Please write to us at hello@tarnandthistle.example so we can hear more.',
  checkFirst:
    'This may be a health, safety or legal matter. Talk to your team before you post. It has 5 stars, so it is easy to miss.'
}

const EVERYONE = [MARISOL, DEVIN, PRIYA]

function scenarios(now: Date): DemoScenario[] {
  const posted = (review: Review) => `${dayFrom(now, -review.ago)} ${review.at}`

  /** One review from arriving to the reply being saved. `reminded`: nobody answered for a day. */
  function run(review: Review, reminded = false) {
    const urgent = review.serious || review.stars <= 3
    const when = posted(review)
    const answered = reminded ? new Date(now.getTime() + 86_400_000 + 9 * 60_000) : new Date(now.getTime() + 9 * 60_000)
    const reply = `${review.draft}\n\n${SIGN_OFF}`
    const title = `${review.guest}, ${review.stars} ${review.stars === 1 ? 'star' : 'stars'}`
    const logId = `${review.reviewId} | ${when}`
    const note = 'The owner approved the reply.'
    const quoted = reply.split('\n').map(line => `> ${line}`)

    const rest = [
      `> ${review.review}`,
      ...(urgent ? [`*Likely problem:* ${review.likelyProblem}`, `*Worth checking:* ${review.whatToCheck}`] : []),
      ...(review.checkFirst ? ['', ':warning: *Check first*', `• ${review.checkFirst}`] : []),
      '',
      '*Reply ready for you:*',
      ...quoted,
      '',
      '*Nothing is posted until you approve.*'
    ]

    const message = [urgent ? `:rotating_light: *Urgent review: ${title}*` : `:star: *New review: ${title}*`, ...rest]
    const reminder = [`:alarm_clock: *Reminder: this review has waited 24 hours: ${title}*`, ...rest]
    const result = [`:white_check_mark: *Reply posted: ${title}*`, note, ...quoted]

    const asked = {
      logId,
      type: 'New review',
      reviewId: review.reviewId,
      guest: review.guest,
      stars: review.stars,
      review: review.review,
      postedAt: when,
      changedAt: when,
      oldReply: ''
    }

    const answer = { data: { Reply: reply, Decision: 'Approve and post' } }
    const read = { approved: true, status: 'Approved', note, reply }
    const askNode = urgent ? 'Urgent: Ask The Owner' : 'Ask The Owner'
    const formNode = reminded ? 'Reminder: Ask Again' : askNode

    const rows = EVERYONE.map(other => ({
      'Review ID': other.reviewId,
      Guest: other.guest,
      Stars: other.stars,
      Review: other.review,
      Posted: posted(other),
      'Last changed': posted(other),
      'Owner reply': '',
      'Owner reply posted': ''
    }))

    const saved = {
      okToPost: true,
      status: 'Posted',
      note,
      reply,
      reviewId: review.reviewId,
      at: stamp(answered)
    }

    const output: Record<string, unknown> = {
      'When A Review Comes In': asked,
      Settings: {
        company: 'Tarn & Thistle',
        about: 'A neighborhood restaurant',
        contactEmail: 'hello@tarnandthistle.example',
        signOff: SIGN_OFF,
        timezone: 'America/Chicago'
      },
      'AI Model': { model: MODEL },
      'Read It And Draft A Reply': {
        output: {
          tone: review.tone,
          about: review.about,
          serious: review.serious,
          likelyProblem: review.likelyProblem,
          whatToCheck: review.whatToCheck,
          language: 'English',
          reviewInEnglish: '',
          reply: review.draft,
          replyInEnglish: ''
        }
      },
      'Check The Draft': {
        urgent,
        reply,
        title,
        tone: review.tone,
        about: review.about.join(', '),
        checkFirst: review.checkFirst
      },
      'Save The Draft': {
        'Log ID': logId,
        Status: 'Waiting for the owner',
        Tone: review.tone,
        About: review.about.join(', '),
        'Check first': review.checkFirst,
        'AI draft': reply
      },
      'Urgent?': { urgent },
      [askNode]: reminded ? {} : answer,
      ...(urgent && { 'Answered?': reminded ? {} : answer }),
      ...(reminded && { 'Reminder: Ask Again': answer }),
      'Read The Answer': read,
      'Approved?': read,
      'Read It Again On Google': read,
      'Read The Review Again': rows,
      'Still OK To Post?': saved,
      'OK To Post?': saved,
      'Save Reply Next To The Review': {
        'Review ID': review.reviewId,
        'Owner reply': reply,
        'Owner reply posted': stamp(answered)
      },
      'Post The Reply On Google': {
        'Review ID': review.reviewId,
        'Owner reply': reply,
        'Owner reply posted': stamp(answered)
      },
      'Write Down The Result': {
        'Log ID': logId,
        Status: 'Posted',
        'Final reply': reply,
        'Finished at': stamp(answered),
        'What happened': note,
        slack: result.join('\n')
      },
      'Update Reply Log': {
        'Log ID': logId,
        Status: 'Posted',
        'Final reply': reply,
        'Finished at': stamp(answered),
        'What happened': note
      },
      'Slack: Tell The Team': { ok: true, channel: CHANNEL }
    }

    const outcomes: DemoOutcome[] = [
      {
        kind: 'slack',
        node: askNode,
        channel: CHANNEL,
        app: APP,
        time: clock(now),
        text: slackLines(message.join('\n')),
        buttons: ['Read and reply']
      },
      ...(reminded
        ? [
            {
              kind: 'slack' as const,
              node: 'Reminder: Ask Again',
              channel: CHANNEL,
              app: APP,
              time: `Next day, ${clock(now)}`,
              text: slackLines(reminder.join('\n')),
              buttons: ['Read and reply']
            }
          ]
        : []),
      {
        kind: 'form',
        node: formNode,
        title: 'Tarn & Thistle: reply to a review',
        fields: [
          { label: 'Reply', value: reply },
          { label: 'Decision', value: 'Approve and post' }
        ]
      },
      {
        kind: 'slack',
        node: 'Slack: Tell The Team',
        channel: CHANNEL,
        app: APP,
        time: clock(answered),
        text: slackLines(result.join('\n'))
      },
      {
        kind: 'sheets',
        node: 'Save Reply Next To The Review',
        file: FILE,
        table: 'Reviews',
        columns: REVIEW_COLUMNS,
        rows: EVERYONE.map(other => [
          other.reviewId,
          other.guest,
          other.stars,
          other.review,
          posted(other),
          posted(other),
          other === review ? reply : '',
          other === review ? stamp(answered) : ''
        ]),
        highlight: EVERYONE.indexOf(review)
      }
    ]

    return {
      output,
      outcomes,
      branch: { 'Urgent?': urgent ? 0 : 1, 'Answered?': reminded ? 1 : 0, 'Approved?': 0, 'OK To Post?': 0 },
      waits: {
        [askNode]: reminded
          ? 'Waiting for the owner. Nobody answers for 24 hours'
          : 'Waiting for the owner to read and approve',
        ...(reminded && { 'Reminder: Ask Again': 'Reminder sent. Waiting for the owner to read and approve' })
      }
    }
  }

  return [
    {
      id: 'ill',
      label: '5 stars, but a guest was ill',
      hint: 'The stars look good, but the words do not. It goes to the owner as urgent, with a warning.',
      ...run(PRIYA)
    },
    {
      id: 'happy',
      label: '5 stars, happy guest',
      hint: 'A normal message with a warm reply, ready for the owner to approve.',
      ...run(MARISOL)
    },
    {
      id: 'unhappy',
      label: '1 star, no answer for a day',
      hint: 'An urgent alert. When nobody answers in 24 hours, the owner gets a reminder.',
      ...run(DEVIN, true)
    }
  ]
}

export const aiReviewReplies: DemoBundle = { layout: layout as DemoLayout, scenarios }
