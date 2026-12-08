import type { AuditService, SubjectType } from '@ministryofjustice/hmpps-audit-client'
import type { Request, RequestHandler, Response } from 'express'

import logger from '../../logger'

/**
 * Requests that are not page views: prisoner images, and routes that only redirect on to a page.
 * Health checks and static resources are mounted earlier in app.ts so never reach here.
 */
const notPageViews = [
  /^\/prisoners\/[^/]+\/image\b/,
  /^\/confirm-arrival\/choose-prisoner\/[^/?]+/,
  /^\/prisoners\/[^/]+\/start-confirmation\b/,
  /^\/prisoners\/[^/]+\/review-per-details\/new\b/,
  /^\/prisoners\/[^/]+\/search-for-existing-record\/(new|remove-prison-number|remove-pnc-number)\b/,
]

/**
 * Prisoner numbers appear in the path of pages about an existing prisoner, e.g.
 * /prisoners/A1234AB/check-transfer or /recent-arrivals/A1234AB/summary.
 * Pages for expected arrivals use an arrival id instead, which remains visible in the page url.
 */
const prisonerNumberInPath = /\/(?:prisoners|recent-arrivals)\/([A-Z][0-9]{4}[A-Z]{2})(?=[/?]|$)/

type Subject = { subjectType: SubjectType; subjectId?: string }

type What = 'VIEW_WPIP_ATTEMPT' | 'VIEW_WPIP_SUCCESS' | 'VIEW_WPIP_FAILURE'

/**
 * Audits page views to HMPPS Audit.
 *
 * Emits VIEW_WPIP_ATTEMPT as soon as the request arrives, then once the response has been sent either
 * VIEW_WPIP_SUCCESS when the page was shown, or VIEW_WPIP_FAILURE with a `failureReason` when it was not –
 * e.g. redirects, errors and requests refused downstream by the authorisation middleware.
 *
 * Mount after authentication but before authorisation, so that refused requests are still audited.
 */
export default function auditPageView(auditService: AuditService): RequestHandler {
  return (req, res, next) => {
    const who = res.locals.user?.username
    if (!who || notPageViews.some(pattern => pattern.test(req.originalUrl))) {
      next()
      return
    }

    res.locals.auditEvent = {
      who,
      correlationId: req.id,
      details: { pageUrl: req.originalUrl },
      ...subjectOfRequest(req),
    }

    logPageView(auditService, res.locals.auditEvent, 'VIEW_WPIP_ATTEMPT')

    // sent once the response is complete, so auditing never delays a page
    res.once('close', () => {
      const reason = failureReason(res)
      if (reason) {
        logPageView(auditService, res.locals.auditEvent, 'VIEW_WPIP_FAILURE', { failureReason: reason })
      } else {
        logPageView(auditService, res.locals.auditEvent, 'VIEW_WPIP_SUCCESS')
      }
    })

    next()
  }
}

function subjectOfRequest(req: Request): Subject {
  const prisonerNumber = req.originalUrl.match(prisonerNumberInPath)?.[1]
  if (prisonerNumber) {
    return { subjectType: 'PRISONER_ID', subjectId: prisonerNumber }
  }
  return { subjectType: 'NOT_APPLICABLE' }
}

/** Why the page was not shown, or undefined if it was */
function failureReason(res: Response): string | undefined {
  if (!res.writableFinished) {
    return 'REQUEST_ABORTED'
  }

  const status = res.statusCode
  // 304: the browser already has the page and is showing it
  if ((status >= 200 && status < 300) || status === 304) {
    return undefined
  }
  if (status >= 300 && status < 400) {
    return /^\/autherror\b/i.test(String(res.get('Location') ?? '')) ? 'USER_NOT_AUTHORISED' : 'REDIRECTED'
  }
  if (status === 401 || status === 403) {
    return 'USER_NOT_AUTHORISED'
  }
  if (status === 404) {
    return 'NOT_FOUND'
  }
  if (status >= 500) {
    return 'ERROR'
  }
  return 'BAD_REQUEST'
}

function logPageView(
  auditService: AuditService,
  auditEvent: Express.Locals['auditEvent'],
  what: What,
  extraDetails: Record<string, unknown> = {},
): void {
  if (!auditEvent) return

  const event = { ...auditEvent, what, details: { ...auditEvent.details, ...extraDetails } }

  // auditing must not be able to break page rendering, so never throw
  auditService.logAuditEvent(event, { throwOnError: false, logOnError: true }).catch(error => {
    logger.error(error, 'Failed to audit page view')
  })
}
