export type CronScheduleItem = {
  template: string
  cadence_days: number
  enabled: boolean
  next_at: string
  last_at: string | null
  last_mission: string | null
}
