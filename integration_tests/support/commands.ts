Cypress.Commands.add('verifyAuditEvents', (events: object[]) => {
  return cy.task('getSentAuditEvents', events.length).should('deep.equal', events)
})
