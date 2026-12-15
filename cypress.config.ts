import { defineConfig } from 'cypress'

import { resetStubs, getSentAuditEvents } from './integration_tests/mockApis/wiremock'

import components from './integration_tests/mockApis/components'

import auth from './integration_tests/mockApis/auth'
import tokenVerification from './integration_tests/mockApis/tokenVerification'
import welcome from './integration_tests/mockApis/welcome'
import prisonRegister from './integration_tests/mockApis/prisonRegister'
import bodyscan from './integration_tests/mockApis/bodyScan'
import xrayBodyScansApi from './integration_tests/mockApis/xrayBodyScansApi'
import prisonerSearch from './integration_tests/mockApis/prisonerSearch'

export default defineConfig({
  chromeWebSecurity: false,
  fixturesFolder: 'integration_tests/fixtures',
  screenshotsFolder: 'integration_tests/screenshots',
  videosFolder: 'integration_tests/videos',
  reporter: 'cypress-multi-reporters',
  reporterOptions: {
    configFile: 'reporter-config.json',
  },
  taskTimeout: 60000,
  e2e: {
    // We've imported your old cypress plugins here.
    // You may want to clean this up later by importing these.
    setupNodeEvents(on) {
      on('task', {
        reset: resetStubs,
        getSentAuditEvents,

        getSignInUrl: auth.getSignInUrl,
        stubSignIn: role => auth.stubSignIn(role),

        // API header and footer components.
        stubComponents: components.stubComponents,
        stubComponentsFail: components.stubComponentsFail,

        stubAuthUser: auth.stubUser,
        stubAuthPing: auth.stubPing,
        stubManageUsersApiPing: auth.stubManageUsersPing,

        stubTokenVerificationPing: tokenVerification.stubPing,

        stubUserCaseLoads: welcome.stubUserCaseLoads,
        stubExpectedArrival: welcome.stubExpectedArrival,
        stubExpectedArrivals: welcome.stubExpectedArrivals,
        stubRecentArrivals: welcome.stubRecentArrivals,
        stubTransfers: welcome.stubTransfers,
        stubTransfer: welcome.stubTransfer,
        stubConfirmTransfer: welcome.stubConfirmTransfer,
        stubConfirmTransferReturnsError: welcome.stubConfirmTransferReturnsError,
        stubWelcomeApiPing: welcome.stubPing,
        stubTemporaryAbsences: welcome.stubTemporaryAbsences,
        stubTemporaryAbsence: welcome.stubTemporaryAbsence,
        stubConfirmTemporaryAbsence: welcome.stubConfirmTemporaryAbsence,
        stubConfirmTemporaryAbsenceReturnsError: welcome.stubConfirmTemporaryAbsenceReturnsError,
        getTemporaryAbsenceConfirmationRequest: welcome.getTemporaryAbsenceConfirmationRequest,
        stubConfirmCourtReturn: welcome.stubConfirmCourtReturn,
        stubConfirmCourtReturnsError: welcome.stubConfirmCourtReturnsError,
        stubPrisonerImage: welcome.stubPrisonerImage,
        stubMissingPrisonerImage: welcome.stubMissingPrisonerImage,
        stubCreateOffenderRecordAndBooking: ({ arrivalId, prisonNumber, location }) =>
          welcome.stubCreateOffenderRecordAndBooking(arrivalId, prisonNumber, location),
        stubConfirmUnexpectedArrval: ({ prisonNumber, location }) =>
          welcome.stubConfirmUnexpectedArrval({ prisonNumber, location }),
        stubCreateOffenderRecordAndBookingReturnsError: welcome.stubCreateOffenderRecordAndBookingReturnsError,
        stubImprisonmentStatus: welcome.stubImprisonmentStatus,
        stubMatchedRecords: welcome.stubMatchedRecords,
        stubUnexpectedArrivalsMatchedRecords: welcome.stubUnexpectedArrivalsMatchedRecords,
        stubPrisonerDetails: welcome.stubPrisonerDetails,
        getCourtReturnConfirmationRequest: welcome.getCourtReturnConfirmationRequest,
        getConfirmationRequest: welcome.getConfirmationRequest,
        getUnexpectedConfirmationRequest: welcome.getUnexpectedConfirmationRequest,
        getTransferConfirmationRequest: welcome.getTransferConfirmationRequest,

        // prison register stubs
        stubPrison: prisonRegister.stubPrison,
        stubPrisonRegisterApiPing: prisonRegister.stubPing,

        // body-scan
        stubBodyScanApiPing: bodyscan.stubPing,
        stubXrayBodyScansApiPing: xrayBodyScansApi.stubPing,
        stubGetXrayBodyScan: xrayBodyScansApi.stubGetBodyScan,
        stubBulkGetXrayBodyScans: xrayBodyScansApi.stubBulkGetBodyScans,
        stubPrisonerSearchPing: prisonerSearch.stubPing,
        stubGetPrisoner: prisonerSearch.stubGetPrisoner,
        stubSubmitBodyScan: bodyscan.stubSubmitBodyScan,
        stubRetrieveBodyScanRequest: bodyscan.stubRetrieveBodyScanRequest,
        stubBodyScanPrisonerDetails: bodyscan.stubBodyScanPrisonerDetails,
        stubRetrieveMultipleBodyScans: bodyscan.stubRetrieveMultipleBodyScans,
        stubGetBodyScan: bodyscan.stubGetBodyScan,
      })
    },
    baseUrl: 'http://localhost:3007',
    excludeSpecPattern: '**/!(*.cy).ts',
    specPattern: 'integration_tests/integration/**/*.cy.{js,jsx,ts,tsx}',
    supportFile: 'integration_tests/support/index.ts',
    experimentalRunAllSpecs: true,
  },
})
