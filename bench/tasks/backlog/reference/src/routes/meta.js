import { sendJson } from '../http.js'
import { tagCounts } from '../search.js'

export function metaRoutes(router, store) {
  router.add('GET', '/tags', async ({ res }) => {
    sendJson(res, 200, tagCounts(await store.listLive()))
  })

  router.add('GET', '/health', async ({ res }) => {
    sendJson(res, 200, { status: 'ok', notes: (await store.listLive()).length })
  })
}
