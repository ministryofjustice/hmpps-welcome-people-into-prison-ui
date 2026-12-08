import type { Router } from 'express'

import auditedActions from './auditedActions'
import wpipRoutes from '../routes'
import bodyScanRoutes from '../bodyscan/routes'
import type { Services } from '../services'
import type { BodyScanServices } from '../bodyscan/services'

type Layer = {
  route?: { path: string | string[]; methods: Record<string, boolean> }
  name?: string
  handle?: { stack?: Layer[] }
}

/** Paths of all POST routes in a router, including those of routers nested within it */
function postRoutes(router: Router): string[] {
  const routesOf = (stack: Layer[]): string[] =>
    stack.flatMap(layer => {
      if (layer.route) {
        const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path]
        return layer.route.methods.post ? paths : []
      }
      if (layer.name === 'router' && layer.handle?.stack) {
        return routesOf(layer.handle.stack)
      }
      return []
    })

  return routesOf((router as unknown as { stack: Layer[] }).stack)
}

describe('auditedActions', () => {
  const appPostRoutes = [
    ...postRoutes(wpipRoutes({} as Services)),
    ...postRoutes(bodyScanRoutes({} as BodyScanServices)),
  ]
  const listedPaths = auditedActions.map(({ path }) => path)

  it('finds the forms in the app', () => {
    expect(appPostRoutes).toContain('/prisoners/:prisonNumber/check-transfer')
  })

  it.each(Array.from(new Set(appPostRoutes)))(
    'lists the form %s – add it to auditedActions.ts, with the action it should be audited as, or null if none',
    path => {
      expect(listedPaths).toContain(path)
    },
  )

  it.each(listedPaths)('lists %s, which is a form in the app', path => {
    expect(appPostRoutes).toContain(path)
  })

  it('lists each form once', () => {
    expect(new Set(listedPaths).size).toEqual(listedPaths.length)
  })

  it.each(auditedActions.filter(({ action }) => action))(
    'audits $path as $action, which starts with a prefix HMPPS Audit accepts',
    ({ action }) => {
      expect(action).toMatch(/^(CREATE|EDIT|DELETE|SEARCH|PRINT|DOWNLOAD)_[A-Z_]+$/)
    },
  )
})
