import express, { type Request, type RequestHandler, type Response } from 'express'
import type { AuditEvent, AuditService, SubjectType } from '@ministryofjustice/hmpps-audit-client'

import logger from '../../logger'
import defaultAuditedActions, { type AuditedAction } from './auditedActions'

export type ActionAuditEvent = Omit<AuditEvent, 'what'>

/** Subject and details of an action, where they cannot be taken from the route parameters */
export type ActionDescription = Partial<Pick<ActionAuditEvent, 'subjectType' | 'subjectId' | 'details'>>

type ActionMatch = { auditedAction: AuditedAction; params: Record<string, string> }

/** Where a redirect after a form tells us it did not succeed */
const redirectFailureReasons: [RegExp, string][] = [
  [/^\/autherror\b/i, 'USER_NOT_AUTHORISED'],
  [/\/sign-in\b/, 'USER_NOT_AUTHENTICATED'],
  // where confirmations go when the API rejects them
  [/^\/feature-not-available\b/, 'REJECTED'],
  [/^\/page-not-found\b/, 'NOT_FOUND'],
  [/^\/duplicate-booking-prevention\b/, 'ALREADY_CONFIRMED'],
]

/**
 * Audits user actions – forms that create or search for data – to HMPPS Audit.
 *
 * Emits <action>_ATTEMPT as soon as a form is submitted, then once the response has been sent either
 * <action>_SUCCESS, or <action>_FAILURE with a `failureReason` when it failed validation, was rejected,
 * errored, or was refused by authorisation.
 *
 * Which forms are audited, and as what, is listed in `auditedActions`. The subject is taken from the
 * :prisonNumber route parameter, and any :id of an expected arrival is recorded in the details.
 * Handlers may add more using `addActionAuditDetails`.
 *
 * Mount for all POSTs after authentication but before authorisation, so that refused requests are still audited.
 */
export default function auditAction(
  auditService: AuditService,
  auditedActions: AuditedAction[] = defaultAuditedActions,
): RequestHandler {
  const findAction = actionMatcher(auditedActions)

  return (req, res, next) => {
    const who = res.locals.user?.username
    if (!who) {
      next()
      return
    }

    findAction(req, res, match => {
      const action = match?.auditedAction.action
      if (!action) {
        next()
        return
      }

      const { params } = match
      res.locals.auditAction = {
        event: withDescription(
          {
            who,
            correlationId: req.id,
            ...subjectOfParams(params),
            details: isArrivalId(params.id) ? { arrivalId: params.id } : {},
          },
          match.auditedAction.describe?.(req),
        ),
      }

      log(auditService, res.locals.auditAction.event, `${action}_ATTEMPT`)

      // sent once the response is complete, so auditing never delays the user
      res.once('close', () => {
        const { event } = res.locals.auditAction
        const reason = failureReason(req, res)
        if (reason) {
          log(auditService, withDescription(event, { details: { failureReason: reason } }), `${action}_FAILURE`)
        } else {
          log(auditService, event, `${action}_SUCCESS`)
        }
      })

      next()
    })
  }
}

/**
 * Adds to the subject or details of the audited action – e.g. the prison number allocated to a new prisoner,
 * or the results of a search. Optional: actions are audited without it. Has no effect on requests not audited.
 */
export function addActionAuditDetails(res: Response, description: ActionDescription): void {
  const audited = res.locals.auditAction
  if (!audited) return

  audited.event = withDescription(audited.event, description)
}

/** Finds the audited action for a request using the same route matching as the app itself */
function actionMatcher(auditedActions: AuditedAction[]) {
  const router = express.Router()
  const matches = new WeakMap<Request, ActionMatch>()

  auditedActions.forEach(auditedAction => {
    router.post(auditedAction.path, (req, _res, next) => {
      matches.set(req, { auditedAction, params: { ...req.params } })
      next('router')
    })
  })

  return (req: Request, res: Response, callback: (match: ActionMatch | undefined) => void) => {
    router(req, res, () => {
      const match = matches.get(req)
      matches.delete(req)
      callback(match)
    })
  }
}

function subjectOfParams(params: Record<string, string>): { subjectType: SubjectType; subjectId?: string } {
  const { prisonNumber } = params
  return prisonNumber ? { subjectType: 'PRISONER_ID', subjectId: prisonNumber } : { subjectType: 'NOT_APPLICABLE' }
}

/** unexpected arrivals share some expected arrival routes, using this in place of an id */
function isArrivalId(id: string | undefined): boolean {
  return Boolean(id) && id !== 'unexpected-arrivals'
}

function withDescription(event: ActionAuditEvent, description: ActionDescription = {}): ActionAuditEvent {
  const { details, ...subject } = description
  return { ...event, ...subject, details: { ...event.details, ...details } }
}

/** Why the action did not succeed, or undefined if it did */
function failureReason(req: Request, res: Response): string | undefined {
  if (!res.writableFinished) {
    return 'REQUEST_ABORTED'
  }
  if (req.errors?.length) {
    return 'VALIDATION_FAILED'
  }

  const status = res.statusCode
  if (status >= 500) {
    return 'ERROR'
  }
  if (status === 401 || status === 403) {
    return 'USER_NOT_AUTHORISED'
  }
  if (status >= 400) {
    return 'BAD_REQUEST'
  }

  if (status >= 300 && status < 400) {
    const redirectedTo = String(res.get('Location') ?? '')
    return redirectFailureReasons.find(([pattern]) => pattern.test(redirectedTo))?.[1]
  }

  return undefined
}

function log(auditService: AuditService, event: ActionAuditEvent, what: string): void {
  // auditing must not be able to break the user's action, so never throw
  auditService.logAuditEvent({ ...event, what }, { throwOnError: false, logOnError: true }).catch(error => {
    logger.error(error, `Failed to audit ${what}`)
  })
}
