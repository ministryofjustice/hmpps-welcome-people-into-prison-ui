import express from 'express'
import request from 'supertest'

import { AuditService } from '@ministryofjustice/hmpps-audit-client'

import auditAction, { addActionAuditDetails } from './auditAction'
import type { AuditedAction } from './auditedActions'

jest.mock('@ministryofjustice/hmpps-audit-client')

let auditService: jest.Mocked<AuditService>

const auditedActions: AuditedAction[] = [
  { path: '/prisoners/:prisonNumber/check-transfer', action: 'CREATE_TRANSFER_IN' },
  { path: '/prisoners/:id/check-answers', action: 'CREATE_ARRIVAL' },
  { path: '/prisoners/:prisonNumber/check-temporary-absence', action: 'CREATE_TA' },
  { path: '/prisoners/:prisonNumber/record-body-scan', action: 'CREATE_BODY_SCAN' },
  { path: '/prisoners/:id/check-court-return', action: 'CREATE_COURT_RETURN' },
  { path: '/prisoners/:prisonNumber/refused', action: 'CREATE_REFUSED' },
  { path: '/prisoners/:id/sex', action: null },
  {
    path: '/recent-arrivals/search',
    action: 'SEARCH_RECENT_ARRIVALS',
    describe: req => ({ subjectType: 'SEARCH_TERM', subjectId: req.body.searchQuery }),
  },
]

/** Minimal app mirroring app.ts’ ordering: user first, then the audit middleware, then routes. */
function appWithAuditing({ user = { username: 'user1' } as Express.User }: { user?: Express.User | null } = {}) {
  const app = express()
  app.use(express.urlencoded({ extended: true }))

  app.use((req, res, next) => {
    req.id = 'request123'
    res.locals.user = user ?? undefined
    next()
  })

  app.post('*', auditAction(auditService, auditedActions))

  app.post('/prisoners/:prisonNumber/check-transfer', (req, res) => {
    res.redirect(`/prisoners/${req.params.prisonNumber}/confirm-transfer`)
  })
  app.post('/prisoners/:id/check-answers', (req, res) => {
    addActionAuditDetails(res, { subjectType: 'PRISONER_ID', subjectId: 'A1234BC' })
    res.redirect(`/prisoners/${req.params.id}/confirmation`)
  })
  app.post('/prisoners/:prisonNumber/check-temporary-absence', (req, res) => {
    res.redirect('/feature-not-available')
  })
  app.post('/prisoners/:prisonNumber/record-body-scan', (req, res) => {
    req.errors = [{ href: '#date' }]
    res.redirect(`/prisoners/${req.params.prisonNumber}/record-body-scan`)
  })
  app.post('/prisoners/:id/check-court-return', () => {
    throw new Error('API unavailable')
  })
  app.post('/prisoners/:prisonNumber/refused', (req, res) => {
    res.redirect('/autherror')
  })
  app.post('/prisoners/:id/sex', (req, res) => {
    res.redirect(`/prisoners/${req.params.id}/imprisonment-status`)
  })
  app.post('/recent-arrivals/search', (req, res) => {
    addActionAuditDetails(res, { details: { results: { resultCount: 0 } } })
    res.redirect('/recent-arrivals/search')
  })
  app.post('/unlisted', (req, res) => {
    res.redirect('/')
  })

  app.use((error: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).send('error')
  })

  return app
}

/** audit events logged, in order, once the response has closed */
async function loggedEvents() {
  await new Promise(resolve => {
    setImmediate(resolve)
  })
  return auditService.logAuditEvent.mock.calls.map(([event]) => event)
}

beforeEach(() => {
  auditService = new AuditService(null) as jest.Mocked<AuditService>
  auditService.logAuditEvent.mockResolvedValue(undefined)
})

describe('auditAction', () => {
  it('logs an attempt then a success, about the prisoner in the url', async () => {
    await request(appWithAuditing()).post('/prisoners/A1234BC/check-transfer').expect(302)

    const prisoner = { who: 'user1', correlationId: 'request123', subjectType: 'PRISONER_ID', subjectId: 'A1234BC' }
    expect(await loggedEvents()).toEqual([
      { ...prisoner, what: 'CREATE_TRANSFER_IN_ATTEMPT', details: {} },
      { ...prisoner, what: 'CREATE_TRANSFER_IN_SUCCESS', details: {} },
    ])
    expect(auditService.logAuditEvent).toHaveBeenCalledWith(expect.anything(), {
      throwOnError: false,
      logOnError: true,
    })
  })

  it('records the arrival id, and any subject the handler adds', async () => {
    await request(appWithAuditing()).post('/prisoners/abc-123/check-answers').expect(302)

    const [attempt, success] = await loggedEvents()
    expect(attempt).toEqual(
      expect.objectContaining({ subjectType: 'NOT_APPLICABLE', details: { arrivalId: 'abc-123' } }),
    )
    expect(success).toEqual(
      expect.objectContaining({
        what: 'CREATE_ARRIVAL_SUCCESS',
        subjectType: 'PRISONER_ID',
        subjectId: 'A1234BC',
        details: { arrivalId: 'abc-123' },
      }),
    )
  })

  it('does not treat unexpected arrivals as an arrival id', async () => {
    await request(appWithAuditing()).post('/prisoners/unexpected-arrivals/check-answers').expect(302)

    const [attempt] = await loggedEvents()
    expect(attempt.details).toEqual({})
  })

  it.each([
    ['/prisoners/A1234BC/check-temporary-absence', 'CREATE_TA_FAILURE', 'REJECTED'],
    ['/prisoners/A1234BC/record-body-scan', 'CREATE_BODY_SCAN_FAILURE', 'VALIDATION_FAILED'],
    ['/prisoners/abc-123/check-court-return', 'CREATE_COURT_RETURN_FAILURE', 'ERROR'],
    ['/prisoners/A1234BC/refused', 'CREATE_REFUSED_FAILURE', 'USER_NOT_AUTHORISED'],
  ])('logs a failure with a reason when %s does not succeed', async (url, what, failureReason) => {
    await request(appWithAuditing()).post(url)

    const events = await loggedEvents()
    expect(events).toHaveLength(2)
    expect(events[1].what).toEqual(what)
    expect(events[1].details).toEqual(expect.objectContaining({ failureReason }))
  })

  it('uses the subject described for the action, and any details the handler adds', async () => {
    await request(appWithAuditing()).post('/recent-arrivals/search').type('form').send({ searchQuery: 'Smith' })

    const [attempt, success] = await loggedEvents()
    expect(attempt).toEqual(
      expect.objectContaining({
        what: 'SEARCH_RECENT_ARRIVALS_ATTEMPT',
        subjectType: 'SEARCH_TERM',
        subjectId: 'Smith',
      }),
    )
    expect(success).toEqual(
      expect.objectContaining({
        what: 'SEARCH_RECENT_ARRIVALS_SUCCESS',
        subjectType: 'SEARCH_TERM',
        subjectId: 'Smith',
        details: { results: { resultCount: 0 } },
      }),
    )
  })

  it.each(['/prisoners/abc-123/sex', '/unlisted'])('does not audit %s, which is not an audited action', async url => {
    await request(appWithAuditing()).post(url).expect(302)

    expect(await loggedEvents()).toEqual([])
  })

  it('does not audit when there is no signed-in user', async () => {
    await request(appWithAuditing({ user: null }))
      .post('/prisoners/A1234BC/check-transfer')
      .expect(302)

    expect(await loggedEvents()).toEqual([])
  })

  it('still completes the action when auditing fails', async () => {
    auditService.logAuditEvent.mockRejectedValue(new Error('SQS is down'))

    await request(appWithAuditing())
      .post('/prisoners/A1234BC/check-transfer')
      .expect(302)
      .expect('Location', '/prisoners/A1234BC/confirm-transfer')
  })
})

describe('addActionAuditDetails', () => {
  it('does nothing for requests that are not audited', () => {
    const res = { locals: {} } as express.Response

    addActionAuditDetails(res, { subjectId: 'A1234BC' })

    expect(res.locals.auditAction).toBeUndefined()
  })
})
