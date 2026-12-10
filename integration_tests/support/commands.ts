Cypress.Commands.add('verifyAuditEvents', (events: object[]) => {
  return cy.task('getSentAuditEvents', events.length).should('deep.equal', events)
})

Cypress.Commands.add('signIn', (options = { failOnStatusCode: true }) => {
  cy.request('/')
  return cy.task('getSignInUrl').then((url: string) => cy.visit(url, options))
})
