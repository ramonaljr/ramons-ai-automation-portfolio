import { DemoMotion } from '@/components/landing/demo-motion'
import type { SampleDemo } from '@/lib/sample-demos'

/** A sample website's picture, which plays a scroll through the whole site when wanted. */
export function DemoPreview({ demo, isLead, reduced }: { demo: SampleDemo; isLead: boolean; reduced: boolean }) {
  return (
    <div className='relative aspect-[16/10] w-full overflow-hidden'>
      <img
        src={demo.preview}
        alt={demo.previewAlt}
        width={1280}
        height={800}
        loading={isLead ? 'eager' : 'lazy'}
        decoding='async'
        className='h-full w-full object-cover object-top'
      />
      <DemoMotion
        clip={`/images/demos/clips/${demo.id}.mp4`}
        page={`/images/demos/scroll/${demo.id}.webp`}
        lead={isLead}
        reduced={reduced}
      />
    </div>
  )
}
