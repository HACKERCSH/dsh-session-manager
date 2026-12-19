/**
 * dsh-session-manager — Host half.
 *
 * One management service for sessions, shared by the Settings page
 * (`/api/session-manager/*` routes in client.js) and the agent tool
 * `session_manager`. It provides four operations:
 *
 *   - list: sessions with their title, working directory, workspace and state;
 *   - setWorkingDirectory: change a session's working directory (a live session
 *     moves through `ctx.workingDirectory.set`; a stored session is rebuilt
 *     under a new id, because the stored header is immutable, and its log is
 *     closed by a `workspace-root/change` event naming the new directory);
 *   - moveToWorkspace: create or resolve the target workspace, then move the
 *     session's working directory to that workspace's directory;
 *   - delete: permanently remove stored sessions after checking that nothing
 *     holds them live (refused for live sessions, never skipped).
 *
 * Only Node built-ins are imported: a linked local bundle resolves no Harness
 * package, so every Harness capability is read from the Cordis context.
 */

import { randomUUID } from 'node:crypto'
import { promises as fsp, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, resolve } from 'node:path'

export const name = 'session-manager'
export const inject = ['tools', 'sessionPersistence', 'workspaceRegistry']

/** Route namespace consumed by the Settings page. */
const ROUTE_BASE = '/api/session-manager'
const ROUTE_STATE = `${ROUTE_BASE}/state`
const ROUTE_MKDIR = `${ROUTE_BASE}/mkdir`
const ROUTE_CWD = `${ROUTE_BASE}/cwd`
const ROUTE_MOVE = `${ROUTE_BASE}/move`
const ROUTE_DELETE = `${ROUTE_BASE}/delete`
const ROUTE_STOP = `${ROUTE_BASE}/stop`
const ROUTE_DIRS = `${ROUTE_BASE}/dirs`
const ROUTE_CREATE_WORKSPACE = `${ROUTE_BASE}/workspace/create`

/** Largest JSON body accepted by a route. */
const MAX_JSON_BODY = 1024 * 1024

/**
 * Cold sessions whose directory changed are rebuilt under a new id (the stored
 * header is immutable). These process-local maps keep the old id usable for
 * this Host process: `rememberedAlias` maps an old id to its replacement, and
 * `deletedTitles` remembers titles of replaced or deleted ids for notices.
 */
const deletedTitles = new Map()

/** Error carrying a stable machine code for the UI and the agent tool. */
class SessionManagerError extends Error {
  /**
   * @param {string} code - stable failure code.
   * @param {string} message - human readable explanation.
   * @param {number} [status] - HTTP status used by the routes.
   */
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'SessionManagerError'
    this.code = code
    this.status = status
  }
}

const errorText = (error) => (error instanceof Error ? error.message : String(error))

/** Whether `path` is absolute in the local platform's spelling. */
function isAbsolutePath(path) {
  return typeof path === 'string' && path.length > 0 && isAbsolute(path)
}

/** Normalize a path for comparisons. */
function pathKey(path) {
  const normalized = String(path).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

/** Resolve an existing directory, throwing a coded error when it is not one. */
async function requireDirectory(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    throw new SessionManagerError('bad-args', 'directory path must not be empty')
  }
  if (!isAbsolutePath(rawPath.trim())) {
    throw new SessionManagerError('bad-args', `directory path must be absolute: ${rawPath}`)
  }
  const target = resolve(rawPath.trim())
  let info
  try {
    info = await fsp.stat(target)
  } catch {
    throw new SessionManagerError('missing-directory', `directory does not exist: ${target}`)
  }
  if (!info.isDirectory()) {
    throw new SessionManagerError('not-directory', `path is not a directory: ${target}`)
  }
  try {
    return await fsp.realpath(target)
  } catch {
    return target
  }
}

/** Whether an absolute path names an existing directory. */
function isDirectorySync(path) {
  try {
    return isAbsolutePath(path) && statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** JSON response with no-store caching. */
function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/** Map any thrown value to a route response. */
function errorResponse(error) {
  if (error instanceof SessionManagerError) {
    return jsonResponse({ ok: false, code: error.code, error: error.message }, error.status)
  }
  return jsonResponse({ ok: false, code: 'internal', error: errorText(error) }, 500)
}

/** Read and parse a bounded JSON request body. */
async function readJsonBody(request) {
  const text = await request.text()
  if (text.length > MAX_JSON_BODY) {
    throw new SessionManagerError('body-too-large', 'request body is too large', 413)
  }
  if (text.trim() === '') return {}
  try {
    const value = JSON.parse(text)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('body must be a JSON object')
    }
    return value
  } catch (error) {
    throw new SessionManagerError('bad-json', `invalid JSON body: ${errorText(error)}`, 400)
  }
}

/**
 * The working directory committed by a session log: the cwd of its last
 * `workspace-root/change`, otherwise the immutable header cwd.
 */
function committedCwd(header, events) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event && event.type === 'workspace-root/change' && event.data && typeof event.data.cwd === 'string') {
      return event.data.cwd
    }
  }
  return header.cwd
}

/** The latest title event in a stored log, when it has one. */
function titleFromEvents(events) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event && event.type === 'session/title' && typeof event.data?.title === 'string') return event.data.title
  }
  return ''
}

/** Rewrite self-referencing session ids when a session is rebuilt under a new id. */
function rewriteSelfReferences(event, oldId, newId) {
  if (typeof oldId !== 'string' || oldId === newId || event === null || typeof event !== 'object') return event
  if (event.data === null || typeof event.data !== 'object') return event
  if (event.data.sessionId !== oldId) return event
  if (
    event.type === 'session-log-deepseek/delivery-accepted'
    || event.type === 'feedback/message-put'
    || event.type === 'feedback/message-delete'
    || event.type === 'feedback/record'
  ) {
    return { ...event, data: { ...event.data, sessionId: newId } }
  }
  return event
}

/** Follow the replacement map: an old id resolves to the session rebuilt under the new id. */
function resolvedId(sessionId) {
  return resolveAlias(sessionId)
}

/** The title a replaced or deleted session id was known by, when one is remembered. */
function rememberedTitle(sessionId) {
  return deletedTitles.get(sessionId) ?? ''
}

/** Remember a title for notices, bounding the table. */
function rememberTitle(sessionId, title) {
  if (typeof title !== 'string' || title === '') return
  deletedTitles.set(sessionId, title)
  while (deletedTitles.size > 500) deletedTitles.delete(deletedTitles.keys().next().value)
}

/** Map an old session id to the id a directory change rebuilt it under (this Host process only). */
const rememberedAlias = new Map()

/** Remember an old id -> new id mapping, bounding the table. */
function rememberAlias(oldId, newId) {
  if (typeof oldId !== 'string' || typeof newId !== 'string' || oldId === '' || newId === '' || oldId === newId) return
  rememberedAlias.set(oldId, newId)
  while (rememberedAlias.size > 1000) rememberedAlias.delete(rememberedAlias.keys().next().value)
}

/** Follow alias chains without looping. */
function resolveAlias(sessionId) {
  let current = sessionId
  const seen = new Set()
  while (rememberedAlias.has(current) && !seen.has(current)) {
    seen.add(current)
    current = rememberedAlias.get(current)
  }
  return current
}

/** Create the session management operations shared by the routes and the tool. */
function createManager(ctx) {
  /** Serialize mutations so two operations never race the same session. */
  let queue = Promise.resolve()
  const serialize = (operation) => {
    const result = queue.then(operation, operation)
    queue = result.then(() => undefined, () => undefined)
    return result
  }

  const persistence = () => ctx.get('sessionPersistence')
  const registry = () => ctx.get('workspaceRegistry')
  const liveSessions = () => ctx.get('sessions')
  const liveAgents = () => ctx.get('agents')
  const workingDirectory = () => ctx.get('workingDirectory')

  /** Whether the id is attached in this process or owned by a live agent. */
  const isLive = (sessionId) => liveSessions()?.get?.(sessionId) !== undefined
    || liveAgents()?.get?.(sessionId) !== undefined
  /** A live agent currently executing a turn or a between-turn task. */
  const isRunning = (sessionId) => liveAgents()?.get?.(sessionId)?.status === 'running'

  /** Read one stored session: header, inherited cut, and full log; null when only the header reads. */
  const readStored = async (store, sessionId) => {
    const snapshot = await store.stat(sessionId)
    if (snapshot === undefined) return undefined
    let handle
    try {
      handle = await store.open(sessionId, 'read')
    } catch {
      return null
    }
    let read
    try {
      read = await handle.read(0)
    } catch {
      return null
    } finally {
      try {
        await handle.close()
      } catch {
        // a close failure after the read adds nothing
      }
    }
    return {
      header: snapshot.header,
      inheritedEventCount: handle.inheritedEventCount ?? 0,
      events: read.events,
      formatStatus: snapshot.formatStatus,
      eventCount: snapshot.eventCount ?? read.events.length,
    }
  }

  /** Live title (title service), then the stored title fold, then the query service. */
  const resolveTitle = async (sessionId, events) => {
    const live = liveSessions()?.get?.(sessionId)
    const titleService = ctx.get('sessionTitle')
    if (live !== undefined && typeof titleService?.get === 'function') {
      try {
        const snapshot = titleService.get(live)
        if (snapshot !== undefined && typeof snapshot.title === 'string') return snapshot.title
      } catch {
        // fall through to the stored fold
      }
    }
    if (events !== undefined) {
      const stored = titleFromEvents(events)
      if (stored !== '') return stored
    }
    const query = ctx.get('sessionQuery')
    if (typeof query?.readTitle === 'function') {
      try {
        const snapshot = await query.readTitle(sessionId)
        if (snapshot && typeof snapshot.title === 'string') return snapshot.title
      } catch {
        // A title is display metadata only.
      }
    }
    return ''
  }

  /** Workspace that accounts the session, when one does. */
  const workspaceOfSession = (sessionId) => {
    const reg = registry()
    if (reg === undefined) return undefined
    for (const workspace of reg.list()) {
      if (workspace.sessionIds.includes(sessionId)) return workspace
    }
    return undefined
  }

  /** Workspace owning a directory path, when one does. */
  const workspaceAtPath = async (path) => {
    const reg = registry()
    if (reg === undefined || !isAbsolutePath(path)) return undefined
    try {
      return await reg.resolveByPath(path)
    } catch {
      return undefined
    }
  }

  /** Build one list item; `pre` is a snapshot already read by the caller (header-only suffices). */
  const listItem = async (sessionId, pre) => {
    const read = pre ?? await readStored(persistence(), sessionId)
    if (read === null) {
      // The log cannot be read; fall back to the header so the list still works.
      const stored = await persistence().stat(sessionId)
      if (stored === undefined) return undefined
      const workspace = workspaceOfSession(sessionId)
      return {
        sessionId,
        title: await resolveTitle(sessionId, undefined),
        cwd: stored.header.cwd ?? '',
        headerCwd: stored.header.cwd ?? '',
        origin: stored.header.origin ?? '',
        agentPreset: stored.header.agentPreset ?? '',
        workspaceId: workspace === undefined ? '' : String(workspace.id),
        workspaceTitle: workspace === undefined ? '' : workspace.title,
        workspacePath: workspace === undefined ? '' : workspace.path,
        archived: registry()?.archivedSessionIds?.includes(sessionId) === true,
        pinned: registry()?.pinnedSessionIds?.includes(sessionId) === true,
        live: isLive(sessionId),
        running: isRunning(sessionId),
        createdAt: stored.header.createdAt,
        eventCount: stored.eventCount ?? 0,
        formatStatus: stored.formatStatus ?? 'current',
        unreadable: true,
      }
    }
    const snapshot = read
    if (snapshot === undefined) return undefined
    const { header } = snapshot
    let events
    let unreadable = false
    if (Array.isArray(snapshot.events)) {
      events = snapshot.events
    } else {
      const read = await readEvents(persistence(), sessionId)
      events = read.events
      unreadable = !read.ok
    }
    // The header cwd is authoritative for the list; a log that cannot be
    // decoded (corrupt or legacy artifact) never breaks the whole list.
    const cwd = committedCwd(header, events)
    let workspace = workspaceOfSession(sessionId)
    if (workspace === undefined && cwd !== undefined) workspace = await workspaceAtPath(cwd)
    const reg = registry()
    return {
      sessionId,
      title: await resolveTitle(sessionId, events),
      cwd: cwd ?? '',
      headerCwd: header.cwd ?? '',
      origin: header.origin ?? '',
      agentPreset: header.agentPreset ?? '',
      workspaceId: workspace === undefined ? '' : String(workspace.id),
      workspaceTitle: workspace === undefined ? '' : workspace.title,
      workspacePath: workspace === undefined ? '' : workspace.path,
      archived: reg?.archivedSessionIds?.includes(sessionId) === true,
      pinned: reg?.pinnedSessionIds?.includes(sessionId) === true,
      live: isLive(sessionId),
      running: isRunning(sessionId),
      createdAt: header.createdAt,
      eventCount: snapshot.eventCount ?? events.length,
      formatStatus: snapshot.formatStatus ?? 'current',
      ...(unreadable === true ? { unreadable: true } : {}),
    }
  }

  /** Read only a stored session's event log; [] when it cannot be read. */
  const readEvents = async (store, sessionId) => {
    try {
      const handle = await store.open(sessionId, 'read')
      try {
        const read = await handle.read(0)
        return { events: read.events, ok: true }
      } finally {
        await handle.close()
      }
    } catch {
      return { events: [], ok: false }
    }
  }

  /** List every stored session and the workspaces that can receive them. */
  const list = async () => {
    const store = persistence()
    if (store === undefined) throw new SessionManagerError('unavailable', 'session persistence is unavailable', 503)
    const snapshots = await store.list()
    const items = []
    const seen = new Set()
    for (const snapshot of snapshots) {
      const id = snapshot.header.id
      if (seen.has(id)) continue
      seen.add(id)
      let item
      try {
        item = await listItem(id, snapshot)
      } catch (error) {
        console.error('[session-manager] list item failed', id, errorText(error))
        item = {
          sessionId: id,
          title: '',
          cwd: snapshot.header.cwd ?? '',
          headerCwd: snapshot.header.cwd ?? '',
          origin: snapshot.header.origin ?? '',
          agentPreset: snapshot.header.agentPreset ?? '',
          workspaceId: '',
          workspaceTitle: '',
          workspacePath: '',
          archived: false,
          pinned: false,
          live: isLive(id),
          running: isRunning(id),
          createdAt: snapshot.header.createdAt,
          eventCount: snapshot.eventCount ?? 0,
          formatStatus: snapshot.formatStatus ?? 'current',
          unreadable: true,
        }
      }
      if (item !== undefined) items.push(item)
    }
    items.sort((left, right) => right.createdAt - left.createdAt)
    const reg = registry()
    const workspaces = (reg?.list?.() ?? []).map(workspace => ({
      workspaceId: String(workspace.id),
      title: workspace.title,
      path: workspace.path,
      sessionIds: [...workspace.sessionIds],
      sessionCount: workspace.sessionIds.length,
      exists: isDirectorySync(workspace.path),
    }))
    return {
      ok: true,
      sessions: items,
      workspaces,
      stats: {
        total: items.length,
        live: items.filter(item => item.live).length,
        running: items.filter(item => item.running).length,
        ungrouped: items.filter(item => item.workspaceId === '').length,
      },
      platform: process.platform,
      defaultDirectory: workingDirectory()?.defaultDirectory ?? '',
    }
  }

  /**
   * Rebuild a stored session under a new id with `target` as its directory.
   * The log is copied event by event and closed by `workspace-root/change`, so
   * the committed working directory moves; the old record is removed afterwards.
   */
  const rebuildStoredSession = async (store, snapshot, target, title) => {
    const oldId = snapshot.header.id
    const oldEvents = snapshot.events
    const lastSeq = oldEvents.length > 0 ? oldEvents[oldEvents.length - 1].seq : -1
    const newId = `session-${randomUUID()}`
    const newHeader = {
      ...snapshot.header,
      id: newId,
      cwd: target,
      // The rebuilt log is complete on its own and carries no fork prefix.
      isSeeded: false,
    }
    const changeEvent = {
      type: 'workspace-root/change',
      seq: lastSeq + 1,
      time: Date.now(),
      data: { cwd: target },
    }
    const handle = await store.create(newHeader)
    try {
      const events = [
        ...oldEvents.map(event => rewriteSelfReferences(event, oldId, newId)),
        rewriteSelfReferences(changeEvent, oldId, newId),
      ]
      await handle.append(events)
      await handle.flush()
    } catch (error) {
      try {
        await handle.close()
      } catch {
        // the write failure below is the actionable cause
      }
      if (typeof store.remove === 'function') {
        try {
          await store.remove(newId)
        } catch {
          // a partial copy stays visible in the list; removal is best effort
        }
      }
      throw new SessionManagerError('rewrite-failed', `could not store the moved session: ${errorText(error)}`, 500)
    }
    await handle.close()
    rememberAlias(oldId, newId)
    rememberTitle(newId, title)
    await removeStoredSession(store, oldId)
    return newId
  }

  /** Move a live session's working directory through the working-directory service. */
  const moveLiveSession = async (sessionId, target) => {
    const live = liveSessions()?.get?.(sessionId)
    const agent = liveAgents()?.get?.(sessionId)
    if (live === undefined) return undefined
    if (agent === undefined) {
      throw new SessionManagerError('live-without-agent', 'session is attached but has no live agent to move its directory', 409)
    }
    if (agent.status === 'running') {
      throw new SessionManagerError('busy', 'session is running; wait until it finishes before moving its directory', 409)
    }
    const service = workingDirectory()
    if (service === undefined) {
      throw new SessionManagerError('unavailable', 'working directory service is unavailable', 503)
    }
    const current = service.get(agent.session) ?? agent.session.header.cwd ?? ''
    if (pathKey(current) !== pathKey(target)) await service.set(agent, target)
    return current
  }

  /**
   * Ask the Host's registered session-stop providers to end one session's
   * active work. Workspace archival is NOT touched: only the turn/subagent/
   * job/schedule cancellation families registered for this event are asked,
   * exactly as when the user stops running work. The session remains in its
   * workspace and its stored conversation is preserved.
   */
  const stopRunning = async (sessionIds) => {
    const ids = [...new Set(
      (Array.isArray(sessionIds) ? sessionIds : [sessionIds])
        .filter(id => typeof id === 'string' && id.trim() !== '')
        .map(id => id.trim()),
    )]
    if (ids.length === 0) throw new SessionManagerError('bad-args', 'at least one sessionId is required')
    const targets = ids.map(id => resolvedId(id))
    return serialize(async () => {
      if (typeof ctx.parallel !== 'function') {
        throw new SessionManagerError('unavailable', 'this Host does not expose session activity control', 503)
      }
      const stopped = []
      const alreadyIdle = []
      const failed = []
      const targetsToStop = []
      for (const id of targets) {
        const agent = liveAgents()?.get?.(id)
        if (agent === undefined || agent.status !== 'running') continue
        targetsToStop.push({ id, agent })
      }
      if (targetsToStop.length === 0) {
        return { ok: true, stopped: [], alreadyIdle: [], failed: [] }
      }
      // Dispatch the Host's own stop event for each target. The installed
      // providers cancel that session's turn, subagent descendants, owned
      // background jobs and active schedules; the event contract does not
      // archive the session or alter its workspace membership.
      for (const { id, agent } of targetsToStop) {
        try {
          await ctx.parallel('workspace/session-stop', { sessionId: id })
          // Wait for the agent's own quiescence before reporting success; do
          // not report a still-running agent as ended or force-dispose it.
          if (typeof agent.whenIdle === 'function') await agent.whenIdle()
          const current = liveAgents()?.get?.(id)
          if (current !== agent || agent.status === 'running') {
            throw new Error('the session did not reach idle state')
          }
          stopped.push(id)
        } catch (error) {
          failed.push({ sessionId: id, error: errorText(error) })
        }
      }
      return { ok: failed.length === 0, stopped, alreadyIdle, failed }
    })
  }

  /** One session's working directory change. Caller holds no derived data. */
  const setWorkingDirectory = async (sessionId, rawPath) => {
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new SessionManagerError('bad-args', 'sessionId is required')
    }
    const target = await requireDirectory(rawPath)
    const store = persistence()
    if (store === undefined) throw new SessionManagerError('unavailable', 'session persistence is unavailable', 503)
    const originalId = sessionId
    const effectiveId = resolvedId(sessionId)
    return serialize(async () => {
      if (await store.stat(effectiveId) === undefined) {
        throw new SessionManagerError('not-found', `session not found: ${effectiveId}`, 404)
      }
      const snapshot = await readStored(store, effectiveId)
      if (snapshot === undefined) throw new SessionManagerError('not-found', `session not found: ${effectiveId}`, 404)
      if (snapshot === null) {
        throw new SessionManagerError('unreadable', `the stored log of ${effectiveId} cannot be read, so its directory cannot be changed`, 500)
      }
      const before = committedCwd(snapshot.header, snapshot.events) ?? ''
      const live = liveSessions()?.get?.(effectiveId)
      if (live !== undefined) {
        await moveLiveSession(effectiveId, target)
        return { ok: true, sessionId: effectiveId, requestedSessionId: originalId, previous: before, cwd: target, live: true, rebuilt: false }
      }
      if (pathKey(before) === pathKey(target)) {
        return { ok: true, sessionId: effectiveId, requestedSessionId: originalId, previous: before, cwd: target, live: false, rebuilt: false }
      }
      const newId = await rebuildStoredSession(store, snapshot, target, titleFromEvents(snapshot.events))
      return {
        ok: true,
        sessionId: newId,
        requestedSessionId: originalId,
        previous: before,
        cwd: target,
        live: false,
        rebuilt: true,
      }
    })
  }

  /** Create (or reuse) a workspace at one directory. */
  const ensureWorkspace = async (rawPath, title) => {
    const reg = registry()
    if (reg === undefined) throw new SessionManagerError('unavailable', 'workspace registry is unavailable', 503)
    const path = await requireDirectory(rawPath)
    const existing = await reg.resolveByPath(path)
    if (existing !== undefined) return { workspace: existing, created: false }
    const workspace = await reg.create(path, typeof title === 'string' && title.trim() !== '' ? title.trim() : undefined)
    return { workspace, created: true }
  }

  /** Move one session to another workspace (creating it when needed). */
  const moveToWorkspace = async (sessionId, request = {}) => {
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new SessionManagerError('bad-args', 'sessionId is required')
    }
    const reg = registry()
    if (reg === undefined) throw new SessionManagerError('unavailable', 'workspace registry is unavailable', 503)
    let targetPath = typeof request.workspacePath === 'string' ? request.workspacePath.trim() : ''
    const requestedWorkspaceId = typeof request.workspaceId === 'string' ? request.workspaceId.trim() : ''
    if (targetPath === '' && requestedWorkspaceId !== '') {
      const workspace = reg.get(requestedWorkspaceId)
      if (workspace === undefined) {
        throw new SessionManagerError('unknown-workspace', `workspace not found: ${request.workspaceId}`, 404)
      }
      targetPath = workspace.path
    }
    if (targetPath === '') {
      throw new SessionManagerError('bad-args', 'workspaceId or workspacePath is required')
    }
    const canonicalTarget = await requireDirectory(targetPath)
    const effectiveId = resolvedId(sessionId)
    const live = liveSessions()?.get?.(effectiveId)
    if (live !== undefined) {
      const existing = await reg.resolveByPath(canonicalTarget)
      if (existing !== undefined && existing.sessionIds.includes(effectiveId) && pathKey(existing.path) === pathKey(canonicalTarget)) {
        return {
          ok: true,
          sessionId: effectiveId,
          requestedSessionId: sessionId,
          rebuilt: false,
          live: true,
          workspaceId: String(existing.id),
          workspaceTitle: existing.title,
          workspacePath: existing.path,
          workspaceCreated: false,
          workspaceChanged: false,
          alreadyInDirectory: true,
        }
      }
      // A live session has an immutable header cwd, and DSH 0.3.0 exposes no
      // public per-agent dispose capability to the plugin. Never mutate the
      // working-directory projection here: that changes the displayed cwd
      // while leaving the sidebar workspace account on the old id. Refuse
      // clearly instead; the stored rebuild path below is the only safe move.
      throw new SessionManagerError('live-open', 'this session is open in the app; close it before moving it to another workspace, then retry', 409)
    }
    {
      const { workspace, created } = await ensureWorkspace(canonicalTarget, request.workspaceTitle)
      const moved = await setWorkingDirectory(effectiveId, workspace.path)
      let attached = false
      if (moved.rebuilt) {
        // The rebuilt log records the workspace directory as its committed and
        // header cwd, so the registry can validate and account it right away.
        try {
          await workspace.attachSession(moved.sessionId)
          attached = true
        } catch {
          // The registry accounts it on the next index pass once the directory
          // is reachable; the move itself already succeeded.
        }
        // The rebuilt session has a new id; remove the old id's account from
        // every workspace so the sidebar never shows the old row under the old
        // workspace while the new row joins the target workspace.
        for (const candidate of reg.list()) {
          if (candidate.sessionIds.includes(effectiveId)) {
            try {
              await candidate.detachSession(effectiveId)
            } catch {
              // stale membership is best-effort cleanup; the move already succeeded
            }
          }
        }
      }
      return {
        ok: true,
        sessionId: moved.sessionId,
        requestedSessionId: sessionId,
        rebuilt: moved.rebuilt,
        live: false,
        workspaceId: String(workspace.id),
        workspaceTitle: workspace.title,
        workspacePath: workspace.path,
        workspaceCreated: created,
        workspaceChanged: true,
        workspaceAttached: attached,
      }
    }
  }

  /** Delete stored sessions permanently; live sessions are refused, not skipped. */
  const remove = async (sessionIds, options = {}) => {
    const ids = [...new Set(
      (Array.isArray(sessionIds) ? sessionIds : [sessionIds])
        .filter(id => typeof id === 'string' && id.trim() !== '')
        .map(id => id.trim()),
    )]
    if (ids.length === 0) throw new SessionManagerError('bad-args', 'at least one sessionId is required')
    if (options.confirm !== true) {
      throw new SessionManagerError('confirmation-required', 'deletion is permanent; pass confirm: true to proceed')
    }
    const store = persistence()
    if (store === undefined) throw new SessionManagerError('unavailable', 'session persistence is unavailable', 503)
    return serialize(async () => {
      const targets = ids.map(id => resolvedId(id))
      const live = targets.filter(id => isLive(id))
      if (live.length > 0) {
        throw new SessionManagerError('live', `sessions still open in this process cannot be deleted: ${live.join(', ')}`, 409)
      }
      const deleted = []
      const removed = []
      const missing = []
      const failed = []
      for (const id of targets) {
        try {
          const stored = await store.stat(id)
          if (stored === undefined) {
            if (!missing.includes(id)) missing.push(id)
            continue
          }
          // Delete by the header alone: a log that cannot be read must still be removable.
          const title = rememberedTitle(id)
          await removeStoredSession(store, id)
          rememberTitle(id, title)
          removed.push({ sessionId: id, title })
          if (!deleted.includes(id)) deleted.push(id)
        } catch (error) {
          failed.push({ sessionId: id, code: error instanceof SessionManagerError ? error.code : 'delete-failed', error: errorText(error) })
        }
      }
      return {
        ok: failed.length === 0,
        deleted,
        deletedTitles: removed,
        missing,
        failed,
      }
    })
  }

  /** Remove one stored session's record and workspace bookkeeping. */
  const removeStoredSession = async (store, sessionId) => {
    if (typeof store.remove === 'function') {
      await store.remove(sessionId)
    } else {
      // The JSONL backend has no remove API; its artifact identifies the
      // session directory to delete. Read the snapshot first so a corrupt log
      // (which open() cannot decode) is still removable by its header location.
      await removeJsonlArtifact(store, sessionId)
    }
    const reg = registry()
    if (reg === undefined) return
    try {
      if (reg.archivedSessionIds.includes(sessionId)) await reg.unarchiveSession(sessionId)
    } catch {
      // archive cleanup is best effort; the session record is gone
    }
    for (const workspace of reg.list()) {
      if (workspace.sessionIds.includes(sessionId)) {
        try {
          await workspace.detachSession(sessionId)
        } catch {
          // detach is best effort; the record is gone
        }
      }
    }
  }

  /**
   * Delete one JSONL artifact directory without a backend removal API. The
   * location comes from the persistence service's own snapshot so every
   * supported format generation (v0/v1/v3/v4, zstd or plain) is covered.
   */
  const removeJsonlArtifact = async (store, sessionId) => {
    const snapshot = await store.stat(sessionId)
    if (snapshot === undefined) {
      throw new SessionManagerError('not-found', `session not found: ${sessionId}`, 404)
    }
    const location = snapshot.location
    if (location === undefined || typeof location.path !== 'string' || location.path === '') {
      throw new SessionManagerError('unsupported', 'this session persistence backend cannot locate sessions for deletion', 501)
    }
    if (location.kind !== 'jsonl') {
      throw new SessionManagerError('unsupported', 'this session persistence backend cannot delete sessions', 501)
    }
    const dir = dirname(resolve(location.path))
    // Refuse anything that is not a per-session directory beside its log file.
    if (basename(dir) !== sessionId) {
      throw new SessionManagerError('unsupported', `unexpected session location: ${location.path}`, 501)
    }
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 3 })
    // The backend re-lists artifacts through listArtifacts(); the deleted
    // directory simply stops appearing. Its caches are path-revision keyed and
    // self-heal, so no private field is touched here.
  }

  /** Create a directory (for the "new directory" input on the page). */
  const makeDirectory = async (rawPath) => {
    if (typeof rawPath !== 'string' || rawPath.trim() === '') {
      throw new SessionManagerError('bad-args', 'directory path must not be empty')
    }
    if (!isAbsolutePath(rawPath.trim())) {
      throw new SessionManagerError('bad-args', 'directory path must be absolute')
    }
    const target = resolve(rawPath.trim())
    await fsp.mkdir(target, { recursive: true })
    return { ok: true, path: await requireDirectory(target) }
  }

  /** Create a workspace at a directory. */
  const createWorkspace = async (request = {}) => {
    const { workspace, created } = await ensureWorkspace(request.path, request.title)
    return {
      ok: true,
      workspaceId: String(workspace.id),
      title: workspace.title,
      path: workspace.path,
      created,
    }
  }

  /** List the subdirectories of a path for the directory picker. */
  const listDirectories = async (rawPath) => {
    if (typeof rawPath !== 'string' || rawPath.trim() === '') {
      throw new SessionManagerError('bad-args', 'path must not be empty')
    }
    const target = await requireDirectory(rawPath)
    let entries = []
    try {
      entries = await fsp.readdir(target, { withFileTypes: true })
    } catch {
      entries = []
    }
    const dirs = entries
      .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
      .map(entry => entry.name)
      .sort((left, right) => left.localeCompare(right))
      .slice(0, 100)
      .map(name => {
        const child = resolve(target, name)
        return isDirectorySync(child) ? child : undefined
      })
      .filter(Boolean)
    return { ok: true, path: target, dirs }
  }

  return { list, setWorkingDirectory, moveToWorkspace, stopRunning, remove, makeDirectory, createWorkspace, listDirectories }
}

/** Build the agent tool definition over the same manager operations. */
function createTool(manager) {
  return {
    name: 'session_manager',
    host: 'independent',
    description:
      'Manage DSH sessions: list them with their working directory and workspace, change a session\'s working directory, '
      + 'move a session to another workspace (created when the directory is new), stop running sessions, or permanently delete sessions. '
      + 'A stored session whose directory changes is rebuilt under a new session id; the old id is still accepted here. '
      + 'An open session must be closed in the app before it can be moved to another workspace; the move is refused rather than mutating the sidebar.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'set_cwd', 'move_workspace', 'stop_running', 'list_workspaces', 'delete'],
          description: 'list: sessions and workspaces. set_cwd: change one session\'s working directory. move_workspace: put one session into a workspace. stop_running: cancel active work for the session ids without archiving them. list_workspaces: workspaces only. delete: permanently remove sessions.',
        },
        sessionId: {
          type: 'string',
          description: 'Target session id for set_cwd, move_workspace, stop_running or delete.',
        },
        sessionIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target session ids for stop_running or delete (one or several; deletion is permanent).',
        },
        path: {
          type: 'string',
          description: 'Absolute existing directory for set_cwd; for move_workspace, the directory of a new or existing workspace (used when workspaceId is omitted).',
        },
        workspaceId: {
          type: 'string',
          description: 'Existing workspace id to move the session into (move_workspace).',
        },
        workspaceTitle: {
          type: 'string',
          description: 'Title for a workspace this call creates (move_workspace).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          text: { type: 'string' },
          data: { type: 'object', additionalProperties: true },
        },
        required: ['ok', 'action', 'text'],
        additionalProperties: true,
      },
      render: (_args, value) => {
        const text = typeof value?.text === 'string' && value.text.length > 0 ? value.text : JSON.stringify(value)
        return [{ type: 'text', text }]
      },
    },
    async execute(args) {
      const action = typeof args?.action === 'string' ? args.action : ''
      try {
        if (action === 'list' || action === 'list_workspaces') {
          const data = await manager.list()
          const lines = []
          if (action === 'list') {
            lines.push(`sessions: ${data.stats.total} (running ${data.stats.running}, live ${data.stats.live}, ungrouped ${data.stats.ungrouped})`)
            for (const item of data.sessions) {
              lines.push(
                `- ${item.sessionId} | ${item.title || '(untitled)'} | cwd=${item.cwd || '-'}`
                + ` | workspace=${item.workspaceTitle || '-'}${item.running ? ' | running' : ''}${item.live ? ' | open' : ''}${item.archived ? ' | archived' : ''}`,
              )
            }
          }
          lines.push('workspaces:')
          for (const item of data.workspaces) {
            lines.push(`- ${item.workspaceId} | ${item.title} | ${item.path} | ${item.sessionCount} session(s)${item.exists ? '' : ' | missing directory'}`)
          }
          return { ok: true, action, text: lines.join('\n'), data }
        }
        if (action === 'stop_running') {
          const ids = Array.isArray(args.sessionIds)
            ? args.sessionIds
            : typeof args.sessionId === 'string'
              ? args.sessionId.split(',').map(part => part.trim()).filter(Boolean)
              : []
          const data = await manager.stopRunning(ids)
          return {
            ok: data.ok,
            action,
            text: `stopped ${data.stopped.length} running session(s)`
              + `${data.failed.length > 0 ? `; failed: ${data.failed.map(item => `${item.sessionId} (${item.error})`).join(', ')}` : ''}`,
            data,
          }
        }
        if (action === 'set_cwd') {
          const requested = typeof args.sessionId === 'string' ? args.sessionId : ''
          const data = await manager.setWorkingDirectory(resolvedId(requested), args.path)
          const note = data.rebuilt
            ? ` (the session was rebuilt as ${data.sessionId}; the old id ${requested} now resolves to it)`
            : ''
          return { ok: true, action, text: `working directory of ${data.sessionId} is now ${data.cwd}${note}`, data }
        }
        if (action === 'move_workspace') {
          const requested = typeof args.sessionId === 'string' ? args.sessionId : ''
          const data = await manager.moveToWorkspace(resolvedId(requested), {
            workspaceId: args.workspaceId,
            workspacePath: typeof args.path === 'string' ? args.path : undefined,
            workspaceTitle: args.workspaceTitle,
          })
          const note = data.rebuilt ? `; the session was rebuilt as ${data.sessionId}` : ''
          return {
            ok: true,
            action,
            text: `moved ${requested} to workspace "${data.workspaceTitle}" (${data.workspacePath})`
              + `${data.workspaceCreated ? '; the workspace was created' : ''}${note}`,
            data,
          }
        }
        if (action === 'delete') {
          const ids = Array.isArray(args.sessionIds)
            ? args.sessionIds
            : typeof args.sessionId === 'string'
              ? args.sessionId.split(',').map(part => part.trim()).filter(Boolean)
              : []
          const data = await manager.remove(ids.map(id => resolvedId(id)), { confirm: true })
          return {
            ok: data.ok,
            action,
            text: `deleted ${data.deleted.length} session(s)`
              + `${data.missing.length > 0 ? `; missing: ${data.missing.join(', ')}` : ''}`
              + `${data.failed.length > 0 ? `; failed: ${data.failed.map(item => `${item.sessionId} (${item.code})`).join(', ')}` : ''}`,
            data,
          }
        }
        throw new SessionManagerError('bad-action', `unknown action: ${action}`)
      } catch (error) {
        const code = error instanceof SessionManagerError ? error.code : 'internal'
        return { ok: false, action, code, text: `session_manager failed (${code}): ${errorText(error)}` }
      }
    },
  }
}

/**
 * Register the session manager: the agent tool, and, when this profile has a
 * browser connection, the authenticated routes behind the Settings page.
 * @param {object} ctx - Host context.
 */
export function apply(ctx) {
  const manager = createManager(ctx)

  ctx.effect(() => ctx.tools.register(createTool(manager)), 'session-manager: tool session_manager')

  ctx.inject(['connection'], (connectionCtx) => {
    const route = (path, methods, requestBody, fetch) => {
      connectionCtx.effect(
        () => connectionCtx.connection.fetch.register({ path, methods, requestBody, fetch }),
        `session-manager: route ${path}`,
      )
    }
    route(ROUTE_STATE, ['GET'], 'buffered', async () => {
      try {
        return jsonResponse(await manager.list())
      } catch (error) {
        return errorResponse(error)
      }
    })
    route(ROUTE_DIRS, ['GET'], 'buffered', async (request) => {
      try {
        const path = new URL(request.url).searchParams.get('path') ?? ''
        return jsonResponse(await manager.listDirectories(path))
      } catch (error) {
        return errorResponse(error)
      }
    })
    route(ROUTE_MKDIR, ['POST'], 'buffered', async (request) => {
      try {
        const body = await readJsonBody(request)
        return jsonResponse(await manager.makeDirectory(body.path))
      } catch (error) {
        return errorResponse(error)
      }
    })
    route(ROUTE_CWD, ['POST'], 'buffered', async (request) => {
      try {
        const body = await readJsonBody(request)
        const requested = typeof body.sessionId === 'string' ? body.sessionId : ''
        if (requested === '') throw new SessionManagerError('bad-args', 'sessionId is required')
        const value = await manager.setWorkingDirectory(resolvedId(requested), body.path)
        return jsonResponse({
          ...value,
          sessionId: requested,
          newSessionId: value.sessionId,
          changedId: value.sessionId !== requested,
          title: rememberedTitle(value.sessionId) || rememberedTitle(requested) || '',
        })
      } catch (error) {
        return errorResponse(error)
      }
    })
    route(ROUTE_MOVE, ['POST'], 'buffered', async (request) => {
      try {
        const body = await readJsonBody(request)
        const requested = typeof body.sessionId === 'string' ? body.sessionId : ''
        if (requested === '') throw new SessionManagerError('bad-args', 'sessionId is required')
        const value = await manager.moveToWorkspace(resolvedId(requested), {
          workspaceId: body.workspaceId,
          workspacePath: body.workspacePath,
          workspaceTitle: body.workspaceTitle,
        })
        return jsonResponse({
          ...value,
          sessionId: requested,
          newSessionId: value.sessionId,
          changedId: value.sessionId !== requested,
          title: rememberedTitle(value.sessionId) || rememberedTitle(requested) || '',
        })
      } catch (error) {
        return errorResponse(error)
      }
    })
    route(ROUTE_DELETE, ['POST'], 'buffered', async (request) => {
      try {
        const body = await readJsonBody(request)
        const requested = (Array.isArray(body.sessionIds) ? body.sessionIds : typeof body.sessionId === 'string' ? [body.sessionId] : [])
          .filter(id => typeof id === 'string' && id !== '')
        return jsonResponse(await manager.remove(requested.map(id => resolvedId(id)), { confirm: body.confirm === true }))
      } catch (error) {
        return errorResponse(error)
      }
    })
    route(ROUTE_STOP, ['POST'], 'buffered', async (request) => {
      try {
        const body = await readJsonBody(request)
        const requested = (Array.isArray(body.sessionIds) ? body.sessionIds : typeof body.sessionId === 'string' ? [body.sessionId] : [])
          .filter(id => typeof id === 'string' && id !== '')
        return jsonResponse(await manager.stopRunning(requested))
      } catch (error) {
        return errorResponse(error)
      }
    })
    route(ROUTE_CREATE_WORKSPACE, ['POST'], 'buffered', async (request) => {
      try {
        const body = await readJsonBody(request)
        return jsonResponse(await manager.createWorkspace({ path: body.path, title: body.title }))
      } catch (error) {
        return errorResponse(error)
      }
    })
  })
}
