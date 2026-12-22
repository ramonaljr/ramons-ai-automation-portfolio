'use client'

// Third-party Imports
import { useEffect, useState } from 'react'

import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'

// Type Imports
import type { ContactFormValues } from './contact-form-schema'
import { contactFormSchema, SERVICE_OPTIONS } from './contact-form-schema'

// Component Imports
import { ArrowIcon } from '@/components/landing/motion'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup } from '@/components/ui/select'

// Util Imports
import { formatSlotLocal, isManilaClock, slotInstant } from '@/lib/booking-policy'
import { PROFILE } from '@/lib/portfolio'
import { cn } from '@/lib/utils'

/**
 * Every failure toast offers email, the one route to Ramon that does not run
 * through n8n, so a visitor is never told to retry a form that cannot work.
 */
const EMAIL_FALLBACK = {
  duration: 12_000,
  action: {
    label: 'Email me',
    onClick: () => {
      window.location.href = `mailto:${PROFILE.email}`
    }
  }
}

type ContactFormProps = {
  className?: string
}

// Landing-page field chrome: hairline on white, a plain sentence-case label
// above (the mono caps labels went in the premium pass).
const FIELD =
  'h-12 rounded-xl border-rule bg-surface text-[14px] text-ink placeholder:text-ink-4 focus-visible:border-rule-strong focus-visible:ring-0'

const LABEL = 'text-[13px] font-medium text-ink-2'

const ContactForm = ({ className }: ContactFormProps) => {
  // A slot arriving in the query string is what separates a booking from a
  // general enquiry, so it is held in state rather than only read once to
  // prefill the message: submit needs it to choose an endpoint.
  const [slot, setSlot] = useState<{ date: string; time: string } | null>(null)
  const [pending, setPending] = useState(false)

  const form = useForm<ContactFormValues>({
    resolver: zodResolver(contactFormSchema),
    defaultValues: {
      name: '',
      email: '',
      service: '',
      message: ''
    }
  })

  // The booking panel on the landing page links here carrying a chosen slot.
  // Read it from location rather than useSearchParams so /contact stays static.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const date = params.get('date')
    const time = params.get('time')
    const topic = params.get('topic')

    if (topic) {
      const match = SERVICE_OPTIONS.find(o => o.toLowerCase().startsWith(topic.toLowerCase()))

      form.setValue('service', match ?? SERVICE_OPTIONS[0])
    }

    if (date && time) {
      const readable = new Date(`${date}T00:00:00`).toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric'
      })

      // eslint-disable-next-line react-hooks/set-state-in-effect -- read after mount, so the server and first client render match
      setSlot({ date, time })

      // Both clocks, so neither side has to convert: the visitor's own time
      // first, and the Manila time the booking is actually made in.
      const theirs = isManilaClock(slotInstant(date, time)) ? null : formatSlotLocal(date, time)

      form.setValue(
        'message',
        `I'd like to book the ${time} slot on ${readable} (PH time)${theirs ? `, which is ${theirs} my time` : ''}.\n\nThe process I want to automate:\n`
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onSubmit = async (values: ContactFormValues) => {
    if (pending) return

    setPending(true)

    // With a slot the submission books a real calendar event; without one it
    // is an enquiry. Same form, two endpoints, decided by what the landing
    // page passed through.
    const booking = slot !== null

    const endpoint = booking ? '/api/booking' : '/api/contact'

    const payload = booking
      ? {
          name: values.name,
          email: values.email,
          date: slot.date,
          time: slot.time,
          topic: values.service,
          notes: values.message
        }
      : values

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        message?: string
        reference?: string
      } | null

      if (res.ok && data?.ok) {
        toast.success(
          booking
            ? `Booked for ${slot.time} on ${slot.date}. Check your email for the calendar invite${data.reference ? ` (reference ${data.reference})` : ''}.`
            : "Message sent. I'll get back to you as soon as possible."
        )
        form.reset()
        setSlot(null)

        return
      }

      // 409 is the interesting one: the slot went while the form was open.
      // Saying so beats a generic failure, because the fix is to pick again.
      if (res.status === 409) {
        toast.error(data?.message ?? 'That slot is no longer free. Please pick another time.')

        return
      }

      if (res.status === 429) {
        toast.error('Too many booking attempts. Please wait a few minutes and try again.')

        return
      }

      if (booking && res.status === 400) {
        toast.error('That booking time is no longer valid. Please return to the calendar and choose another slot.')

        return
      }

      toast.error(
        res.status === 503
          ? `Cannot reach the booking service right now. Please email me at ${PROFILE.email}.`
          : `Something went wrong sending that. Please try again, or email me at ${PROFILE.email}.`,
        EMAIL_FALLBACK
      )
    } catch {
      toast.error(`Network error. Please try again, or email me at ${PROFILE.email}.`, EMAIL_FALLBACK)
    } finally {
      setPending(false)
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className={cn('space-y-6', className)}>
        <FormField
          control={form.control}
          name='name'
          render={({ field }) => (
            <FormItem className='gap-2'>
              <FormLabel className={LABEL}>Your name</FormLabel>
              <FormControl>
                <Input placeholder='Dana Whitfield' className={FIELD} {...field} />
              </FormControl>
              <FormMessage className='text-[12px]' />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name='email'
          render={({ field }) => (
            <FormItem className='gap-2'>
              <FormLabel className={LABEL}>Email</FormLabel>
              <FormControl>
                <Input type='email' placeholder='you@company.com' className={FIELD} {...field} />
              </FormControl>
              <FormMessage className='text-[12px]' />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name='service'
          render={({ field }) => (
            <FormItem className='gap-2'>
              <FormLabel className={LABEL}>What you need</FormLabel>
              {/* `null`, not `undefined`: Base UI decides controlled-ness from
                  the first render and treats only `undefined` as uncontrolled.
                  With `|| undefined` the prefill below flipped the Select from
                  uncontrolled to controlled and it warned. */}
              <Select value={field.value || null} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger className={cn(FIELD, 'h-12! w-full')}>
                    <SelectValue placeholder='Pick the closest fit' />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  <SelectGroup>
                    {SERVICE_OPTIONS.map(service => (
                      <SelectItem key={service} value={service}>
                        {service}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FormMessage className='text-[12px]' />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name='message'
          render={({ field }) => (
            <FormItem className='gap-2'>
              <FormLabel className={LABEL}>The process you want to automate</FormLabel>
              <FormControl>
                <Textarea
                  placeholder='What happens today, who does it, and how often. Rough is fine.'
                  className={cn(FIELD, 'min-h-36 py-3 leading-relaxed')}
                  {...field}
                />
              </FormControl>
              <FormMessage className='text-[12px]' />
            </FormItem>
          )}
        />

        <button
          type='submit'
          disabled={pending}
          className='group bg-ink text-ground hover:bg-ink/90 inline-flex w-full items-center justify-center gap-3 rounded-full py-2 pr-2 pl-6 text-[13px] tracking-wide transition-colors disabled:opacity-60'
        >
          {pending ? 'Sending…' : slot ? 'Confirm this slot' : 'Send it over'}
          <span className='flex h-9 w-9 items-center justify-center rounded-full bg-white/15 transition-colors group-hover:bg-white/25'>
            <ArrowIcon />
          </span>
        </button>
      </form>
    </Form>
  )
}

export default ContactForm
