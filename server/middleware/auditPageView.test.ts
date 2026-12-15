import express from 'express'
import request from 'supertest'

import { AuditService } from '@ministryofjustice/hmpps-audit-client'

import auditPageView from './auditPageView'

jest.mock('@ministryofjustice/hmpps-audit-client')

let auditService: jest.Mocked<AuditService>

const renderedHtml = '<html lang="en">page</html>'

/**
 * Minimal app mirroring app.ts’ ordering: user first, then the audit middleware, then routes.
 *
 * `res.render` is stubbed *before* the audit middleware so that the middleware wraps the stub,
 * exactly as it wraps the real nunjucks renderer in the running app.
 */
function appWithAuditing({
  user = { username: 'user1' } as Express.User,
  renderFails = false,
}: { user?: Express.User | null; renderFails?: boolean } = {}): express.Express {
  const app = express()

  app.use((req, res, next) => {
    req.id = 'request123'
    res.locals.user = user ?? undefined
    res.render = ((_view: string, _options?: object, callback?: (err: Error, html: string) => void) => {
      const error = renderFails ? new Error('render failed') : null
      if (callback) {
        callback(error, renderedHtml)
      } else if (error) {
        next(error)
      } else {
        res.send(renderedHtml)
      }
    }) as typeof res.render
    next()
  })

  app.get('*', auditPageView(auditService))

  app.get('/', (req, res) => res.render('pages/home'))
  app.get('/prisoners/:prisonNumber/image', (req, res) => {
    res.send('image')
  })
  app.get('/prisoners/:id/check-transfer', (req, res) => res.render('pages/transfers/checkTransfer'))
  app.get('/prisoners/:id/summary-with-record', (req, res) => res.render('pages/bookedtoday/summaryWithRecord'))
  app.get('/recent-arrivals/:prisonNumber/summary', (req, res) => res.render('pages/recentArrivals/summary'))
  app.get('/prisoners/:prisonNumber/check-temporary-absence', (req, res) => res.status(500).render('pages/error'))
  app.get('/prisoners/:prisonNumber/prisoner-returned', (req, res) => res.redirect('/autherror'))
  app.get('/prisoners/:id/review-per-details', (req, res) => res.redirect('/page-not-found'))
  app.get('/confirm-arrival/choose-prisoner/:id', (req, res) => res.redirect('/prisoners/abc-123/record-found'))
  app.get('/feedback', (req, res) => {
    res.status(304).end()
  })

  app.use((error: Error, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).send('error')
  })

  return app
}

/** audit events logged, in the order the audit service saw them, once the response has closed */
async function loggedEvents() {
  await new Promise(resolve => {
    setImmediate(resolve)
  })
  return auditService.logAuditEvent.mock.calls.map(([event]) => ({
    subject: { subjectType: event.subjectType, subjectId: event.subjectId },
    what: event.what,
    ...(event.details?.failureReason ? { failureReason: event.details.failureReason } : {}),
  }))
}

const forPrisoner = { subjectType: 'PRISONER_ID', subjectId: 'A1234BC' }

beforeEach(() => {
  auditService = new AuditService(null) as jest.Mocked<AuditService>
  auditService.logAuditEvent.mockResolvedValue(undefined)
})

describe('auditPageView', () => {
  it('logs an attempt then a success when a page renders', async () => {
    await request(appWithAuditing()).get('/prisoners/A1234BC/check-transfer').expect(200).expect(renderedHtml)

    expect(await loggedEvents()).toEqual([
      { subject: forPrisoner, what: 'VIEW_WPIP_ATTEMPT' },
      { subject: forPrisoner, what: 'VIEW_WPIP_SUCCESS' },
    ])
  })

  it('treats a page the browser already has as a success', async () => {
    await request(appWithAuditing()).get('/feedback').expect(304)

    expect((await loggedEvents()).map(event => event.what)).toEqual(['VIEW_WPIP_ATTEMPT', 'VIEW_WPIP_SUCCESS'])
  })

  it('passes the username, correlation id and page url to the audit service', async () => {
    await request(appWithAuditing()).get('/prisoners/A1234BC/check-transfer?arrivalId=abc-123').expect(200)

    expect(auditService.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        who: 'user1',
        correlationId: 'request123',
        details: { pageUrl: '/prisoners/A1234BC/check-transfer?arrivalId=abc-123' },
        ...forPrisoner,
      }),
      expect.anything(),
    )
  })

  it('picks up the prisoner number on recent arrivals pages', async () => {
    await request(appWithAuditing()).get('/recent-arrivals/A1234BC/summary').expect(200)

    expect((await loggedEvents())[0].subject).toEqual(forPrisoner)
  })

  it('has no subject for pages identified by arrival id, but records the url', async () => {
    await request(appWithAuditing()).get('/prisoners/1111-2222-3333/summary-with-record').expect(200)

    expect((await loggedEvents())[0].subject).toEqual({ subjectType: 'NOT_APPLICABLE', subjectId: undefined })
    expect(auditService.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ details: { pageUrl: '/prisoners/1111-2222-3333/summary-with-record' } }),
      expect.anything(),
    )
  })

  it('has no subject for a page not about a prisoner', async () => {
    await request(appWithAuditing()).get('/').expect(200)

    expect((await loggedEvents())[0].subject).toEqual({ subjectType: 'NOT_APPLICABLE', subjectId: undefined })
  })

  it.each([
    ['/prisoners/A1234BC/missing', 404, 'NOT_FOUND'],
    ['/prisoners/A1234BC/check-temporary-absence', 500, 'ERROR'],
    ['/prisoners/A1234BC/prisoner-returned', 302, 'USER_NOT_AUTHORISED'],
  ])('logs an attempt then a failure when %s responds %s', async (url, status, failureReason) => {
    await request(appWithAuditing()).get(url).expect(status)

    expect(await loggedEvents()).toEqual([
      { subject: forPrisoner, what: 'VIEW_WPIP_ATTEMPT' },
      { subject: forPrisoner, what: 'VIEW_WPIP_FAILURE', failureReason },
    ])
  })

  it('logs other redirects as a failure', async () => {
    await request(appWithAuditing()).get('/prisoners/abc-123/review-per-details').expect(302)

    expect((await loggedEvents())[1]).toEqual(
      expect.objectContaining({ what: 'VIEW_WPIP_FAILURE', failureReason: 'REDIRECTED' }),
    )
  })

  it.each(['/prisoners/A1234BC/image', '/confirm-arrival/choose-prisoner/abc-123'])(
    'does not audit %s, which is not a page view',
    async url => {
      await request(appWithAuditing()).get(url)

      expect(await loggedEvents()).toEqual([])
    },
  )

  it('does not audit when there is no signed-in user', async () => {
    await request(appWithAuditing({ user: null }))
      .get('/prisoners/A1234BC/check-transfer')
      .expect(200)

    expect(await loggedEvents()).toEqual([])
  })

  it('still serves the page when auditing fails', async () => {
    auditService.logAuditEvent.mockRejectedValue(new Error('SQS is down'))

    await request(appWithAuditing()).get('/prisoners/A1234BC/check-transfer').expect(200).expect(renderedHtml)
  })

  it('passes render errors to the error handler rather than swallowing them', async () => {
    await request(appWithAuditing({ renderFails: true }))
      .get('/prisoners/A1234BC/check-transfer')
      .expect(500)
  })
})
