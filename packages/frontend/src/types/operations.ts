import type { OpsLiveSessionsSnapshot } from '@lucky/shared/constants'

export type { OpsLiveSession } from '@lucky/shared/constants'

export type OpsLiveReading =
    | { available: true; snapshot: OpsLiveSessionsSnapshot }
    | { available: false; reason: 'no_snapshot' | 'unreadable' }

export type OpsIssue = {
    id: string
    shortId: string
    title: string
    culprit: string
    level: string
    count: number
    userCount: number
    firstSeen: string
    lastSeen: string
    permalink: string
}

export type OpsErrorsReading =
    | { source: string; available: true; issues: OpsIssue[] }
    | {
          source: string
          available: false
          reason: 'not_configured' | 'request_failed'
      }

export type OpsReading = {
    live: OpsLiveReading
    errors: OpsErrorsReading
}
