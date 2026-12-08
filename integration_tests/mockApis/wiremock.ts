import superagent, { SuperAgentRequest, Response } from 'superagent'
import resetRedisDb from './redis'

const url = 'http://localhost:9091/__admin'

const stubFor = (mapping: Record<string, unknown>): SuperAgentRequest =>
  superagent.post(`${url}/mappings`).send(mapping)

const getRequests = (): SuperAgentRequest => superagent.get(`${url}/requests`)

const getMatchingRequests = body => superagent.post(`${url}/requests/find`).send(body)

const resetStubs = (): Promise<Array<Response>> =>
  Promise.all([superagent.delete(`${url}/mappings`), superagent.delete(`${url}/requests`), resetRedisDb()])

export const stubPing = (urlPrefix: string, httpStatus = 200): SuperAgentRequest =>
  stubFor({
    request: {
      method: 'GET',
      urlPath: `${urlPrefix}/health/ping`,
    },
    response: {
      status: httpStatus,
      headers: { 'Content-Type': 'application/json;charset=UTF-8' },
      jsonBody: { status: httpStatus === 200 ? 'UP' : 'DOWN' },
    },
  })

/**
 * Audit events sent to the stubbed SQS endpoint, oldest first.
 *
 * Events are identified by their SQS SendMessage payload rather than by position, so that
 * unrelated requests cannot shift the results.
 *
 * The app sends them fire-and-forget – and the access attempt only once the response has
 * closed – so this waits for `expectedCount` of them to arrive before returning.
 */
const getSentAuditEvents = async (expectedCount = 0): Promise<unknown[]> => {
  const readSentEvents = async (): Promise<unknown[]> => {
    const { requests } = (await getMatchingRequests({ method: 'POST', urlPath: '/' })).body as {
      requests: { body?: string }[]
    }
    return requests
      .filter(({ body }) => body?.includes('MessageBody'))
      .map(({ body }) => {
        const event = JSON.parse(JSON.parse(body).MessageBody)
        // vary per run, so cannot be asserted on
        delete event.correlationId
        delete event.when
        return event
      })
  }

  const waitForEvents = async (attemptsLeft: number): Promise<unknown[]> => {
    const events = await readSentEvents()
    if (events.length >= expectedCount || attemptsLeft <= 0) {
      return events
    }
    await new Promise(resolve => {
      setTimeout(resolve, 50)
    })
    return waitForEvents(attemptsLeft - 1)
  }

  return waitForEvents(100)
}

export { stubFor, getRequests, resetStubs, getMatchingRequests, getSentAuditEvents }
