import { PermissionsService } from '@ministryofjustice/hmpps-prison-permissions-lib'
import { createDprServices } from '@ministryofjustice/hmpps-digital-prison-reporting-frontend'
import { AuditServiceFactory } from '@ministryofjustice/hmpps-audit-client'
import logger from '../../logger'
import config from '../config'
import { dataAccess } from '../data'
import UserService from './userService'
import ExpectedArrivalsService from './expectedArrivalsService'
import TemporaryAbsencesService from './temporaryAbsencesService'
import ImprisonmentStatusesService from './imprisonmentStatusesService'
import TransfersService from './transfersService'
import PrisonService from './prisonService'
import NotificationService from './notificationService'
import { raiseAnalyticsEvent, type RaiseAnalyticsEvent } from './raiseAnalyticsEvent'
import { BodyScanInfoDecorator } from './bodyScanInfoDecorator'
import { MatchTypeDecorator } from './matchTypeDecorator'
import OffenceInfoDecorator from './offenceInfoDecorator'
import DprService from './dprService'

export const services = () => {
  const {
    applicationInfo,
    hmppsAuthClient,
    welcomeClientBuilder,
    prisonRegisterClientBuilder,
    bodyScanClientBuilder,
    xrayBodyScansApiClientBuilder,
    authenticationClient,
    notifyClient,
    lockManager,
    dprClients,
  } = dataAccess()

  const prisonPermissionsService = PermissionsService.create({
    prisonerSearchConfig: config.apis.prisonerSearch,
    authenticationClient,
  })

  const bodyScanInfoDecorator = new BodyScanInfoDecorator(
    hmppsAuthClient,
    bodyScanClientBuilder,
    xrayBodyScansApiClientBuilder,
  )
  const matchTypeDecorator = new MatchTypeDecorator()
  const offenceInfoDecorator = new OffenceInfoDecorator()

  const userService = new UserService(hmppsAuthClient, welcomeClientBuilder)
  // reads AUDIT_ENABLED, AUDIT_SQS_REGION, AUDIT_SQS_QUEUE_URL and AUDIT_SERVICE_NAME
  const auditService = AuditServiceFactory.configureFromEnv(logger)
  const notificationService = new NotificationService(notifyClient)
  const expectedArrivalsService = new ExpectedArrivalsService(
    hmppsAuthClient,
    welcomeClientBuilder,
    raiseAnalyticsEvent,
    bodyScanInfoDecorator,
    matchTypeDecorator,
    offenceInfoDecorator,
  )
  const temporaryAbsencesService = new TemporaryAbsencesService(
    hmppsAuthClient,
    welcomeClientBuilder,
    bodyScanInfoDecorator,
  )
  const imprisonmentStatusesService = new ImprisonmentStatusesService(hmppsAuthClient, welcomeClientBuilder)
  const transfersService = new TransfersService(hmppsAuthClient, welcomeClientBuilder, bodyScanInfoDecorator)
  const prisonService = new PrisonService(hmppsAuthClient, prisonRegisterClientBuilder)
  const dprService = new DprService(hmppsAuthClient, welcomeClientBuilder)

  return {
    applicationInfo,
    hmppsAuthClient,
    prisonPermissionsService,
    userService,
    auditService,
    notificationService,
    expectedArrivalsService,
    temporaryAbsencesService,
    imprisonmentStatusesService,
    transfersService,
    prisonService,
    raiseAnalyticsEvent,
    lockManager,
    dprService,
    dprServices: createDprServices(dprClients),
  }
}

export type Services = ReturnType<typeof services>

export {
  BodyScanInfoDecorator,
  MatchTypeDecorator,
  UserService,
  NotificationService,
  ExpectedArrivalsService,
  TemporaryAbsencesService,
  ImprisonmentStatusesService,
  TransfersService,
  PrisonService,
  RaiseAnalyticsEvent,
  OffenceInfoDecorator,
}
