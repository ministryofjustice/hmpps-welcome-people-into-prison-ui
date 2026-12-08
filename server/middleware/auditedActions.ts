import type { Request } from 'express'

import type { ActionDescription } from './auditAction'
import { State as ArrivalState } from '../routes/bookedtoday/arrivals/state'
import sanitiseSearchCriteria from '../services/sanitiseSearch'

/** HMPPS Audit rejects subject ids longer than this */
const maxSubjectIdLength = 80

export interface AuditedAction {
  /** Express route pattern of the POST, exactly as it is defined in the routes */
  path: string
  /**
   * The audited action, which becomes the `what` of its events, e.g. CREATE_TRANSFER_IN_ATTEMPT,
   * CREATE_TRANSFER_IN_SUCCESS and CREATE_TRANSFER_IN_FAILURE. It should start with one of HMPPS Audit's
   * prefixes: CREATE_, EDIT_, DELETE_, SEARCH_, PRINT_ or DOWNLOAD_.
   *
   * `null` marks a form that does not create, change or search for data – e.g. a step that only updates the
   * details held for an arrival until it is confirmed – so is not audited.
   */
  action: string | null
  /** Subject and details of the action, where they cannot be taken from the :prisonNumber route parameter */
  describe?: (req: Request) => ActionDescription
}

function searchTerm(term: string | undefined): ActionDescription {
  return term
    ? { subjectType: 'SEARCH_TERM', subjectId: term.substring(0, maxSubjectIdLength) }
    : { subjectType: 'SEARCH_TERM' }
}

function existingRecordSearchOfArrival(req: Request): ActionDescription {
  let searchCriteria
  try {
    searchCriteria = ArrivalState.searchDetails.get(req)
  } catch {
    searchCriteria = undefined
  }
  return { subjectType: 'SEARCH_TERM', details: { searchCriteria } }
}

function existingRecordSearchOfUnexpectedArrival(req: Request): ActionDescription {
  return { subjectType: 'SEARCH_TERM', details: { searchCriteria: sanitiseSearchCriteria(req.body ?? {}) } }
}

/**
 * Every form submitted in the service, and the action it is audited as.
 *
 * A unit test checks this lists every POST route, so a new form cannot be added without deciding how it is audited.
 */
const auditedActions: AuditedAction[] = [
  // creating records
  { path: '/prisoners/:id/check-answers', action: 'CREATE_ARRIVAL' },
  { path: '/prisoners/:id/check-court-return', action: 'CREATE_COURT_RETURN' },
  { path: '/prisoners/:prisonNumber/check-transfer', action: 'CREATE_TRANSFER_IN' },
  { path: '/prisoners/:prisonNumber/check-temporary-absence', action: 'CREATE_TEMPORARY_ABSENCE_RETURN' },
  { path: '/prisoners/:prisonNumber/record-body-scan', action: 'CREATE_BODY_SCAN' },

  // searches
  { path: '/recent-arrivals', action: 'SEARCH_RECENT_ARRIVALS', describe: req => searchTerm(req.body?.searchQuery) },
  {
    path: '/recent-arrivals/search',
    action: 'SEARCH_RECENT_ARRIVALS',
    describe: req => searchTerm(req.body?.searchQuery),
  },
  {
    path: '/prisoners/:id/search-for-existing-record',
    action: 'SEARCH_EXISTING_RECORD',
    describe: existingRecordSearchOfArrival,
  },
  {
    path: '/manually-confirm-arrival/search-for-existing-record',
    action: 'SEARCH_EXISTING_RECORD',
    describe: existingRecordSearchOfUnexpectedArrival,
  },

  // steps in confirming an arrival, which only update the details held until it is confirmed
  { path: '/prisoners/:id/sex', action: null },
  { path: '/prisoners/:id/imprisonment-status', action: null },
  { path: '/prisoners/:id/imprisonment-status/:imprisonmentStatus', action: null },
  { path: '/prisoners/:id/possible-records-found', action: null },
  { path: '/prisoners/:id/review-per-details/change-name', action: null },
  { path: '/prisoners/:id/review-per-details/change-date-of-birth', action: null },
  { path: '/prisoners/:id/search-for-existing-record/change-name', action: null },
  { path: '/prisoners/:id/search-for-existing-record/change-date-of-birth', action: null },
  { path: '/prisoners/:id/search-for-existing-record/change-prison-number', action: null },
  { path: '/prisoners/:id/search-for-existing-record/change-pnc-number', action: null },
  { path: '/prisoners/:id/search-for-existing-record/record-found', action: null },
  { path: '/prisoners/:id/search-for-existing-record/no-record-found', action: null },
  { path: '/prisoners/:id/search-for-existing-record/possible-records-found', action: null },
  { path: '/manually-confirm-arrival/search-for-existing-record/no-record-found', action: null },
  { path: '/manually-confirm-arrival/search-for-existing-record/possible-records-found', action: null },
  { path: '/manually-confirm-arrival/add-personal-details', action: null },

  // other forms
  { path: '/feedback', action: null },
]

export default auditedActions
