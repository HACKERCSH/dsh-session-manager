/**
 * dsh-session-manager — Client half.
 *
 * Registers a "Session manager" Settings page that lists every session with
 * its working directory and workspace, and lets the user change the working
 * directory, move sessions to another workspace, and delete sessions. All
 * data operations go through the Host routes under /api/session-manager and
 * the page shows the result of each operation. UI text goes through the
 * Client locale service; styles use the host theme tokens (--dsw-alias-*) and
 * mirror the host Modal/Button patterns under this plugin's own class prefix.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-manager',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useMemo, useRef, useCallback } = React
    const h = React.createElement

    const NS = 'sessionManager'
    const API_BASE = new URL('api/session-manager/', document.baseURI)
    const PREFIX = 'dsh-sm'

    const ZH = {
      nav: '会话管理',
      title: '会话管理',
      intro: '统一查看和管理本配置里的全部会话：查看与修改工作目录、迁移到新的工作区、删除不再需要的会话。',
      refresh: '刷新',
      refreshing: '刷新中…',
      loading: '正在读取会话…',
      loadFailed: '读取失败：{error}',
      search: '搜索标题、目录、工作区或会话 ID',
      stats: '{total} 个会话 · {running} 个运行中 · {live} 个已打开 · {ungrouped} 个未归属工作区',
      selectAll: '全选',
      clearSelection: '清空选择',
      selectedCount: '已选 {n} 个',
      colTitle: '会话',
      colDir: '工作目录',
      colWorkspace: '工作区',
      colActions: '操作',
      untitled: '（未命名）',
      noWorkspace: '未归属工作区',
      live: '已打开',
      running: '运行中',
      archived: '已归档',
      pinned: '已置顶',
      noSessions: '还没有会话',
      noMatch: '没有匹配的会话',
      setDir: '改目录',
      move: '迁移到工作区',
      delete: '删除',
      deleteSelected: '删除所选',
      stopSelected: '结束运行',
      stopSelectedConfirm: '结束所选会话的运行',
      stopConfirm: '将取消以下 {n} 个会话当前正在进行的回合、子任务和已启动的后台活动。会话不会被删除或归档，仍保留在原工作区和列表中；需时可重新开始。',
      stopConfirmBtn: '结束运行',
      stopRunningBtn: '结束中…',
      stopNoRunning: '所选会话当前没有正在运行的任务',
      stopped: '已结束 {n} 个会话的运行',
      stoppedNone: '所选会话当前没有正在运行的任务',
      stoppedFailed: '；{n} 个结束失败',
      dirHint: '填写本机已存在的绝对路径；目录不存在时，可在下方新建。',
      newDirPlaceholder: '新建目录的绝对路径，例如 D:\\work\\new-project',
      newDir: '新建目录',
      newDirBusy: '创建中…',
      newDirCreated: '已创建目录：{path}',
      newDirPrompt: '输入绝对路径后点「新建目录」，可创建多级目录。',
      subdirectories: '子目录（点击进入）',
      loadingDirs: '正在读取子目录…',
      dirsUnavailable: '暂时无法列出子目录（{reason}），可直接填写路径。',
      enterDirPlaceholder: '例如 D:\\work\\my-project',
      enterDir: '目标目录（绝对路径）',
      workspaceTitle: '新工作区标题（可留空）',
      workspaceTitlePlaceholder: '留空则使用目录名',
      chooseWorkspace: '选择已有工作区',
      chooseWorkspaceHint: '选择一个已有工作区，会话会迁移到该工作区的目录；也可以直接填写一个新目录。',
      workspaceMissing: '目录不存在',
      apply: '应用',
      cancel: '取消',
      close: '关闭',
      busy: '处理中…',
      workspaces: '工作区',
      workspaceCount: '{n} 个会话',
      addWorkspaceHint: '登记一个已存在的目录作为工作区。',
      alreadyRegistered: '该目录已是工作区',
      workspaceReady: '工作区「{title}」已就绪：{path}',
      deleteTitle: '删除会话',
      deleteConfirm: '将永久删除以下 {n} 个会话及其完整记录，无法恢复：',
      deleteLiveBlocked: '{n} 个会话仍在本进程中打开，需先关闭这些会话后才能删除。',
      deleteHint: '本进程中打开的会话不会被删除；如提示仍被占用，请先关闭对应会话再重试。',
      deleteRunning: '删除中…',
      deleteConfirmBtn: '永久删除',
      deleted: '已删除 {n} 个会话',
      deletedMissing: '；{n} 个已不存在',
      deletedFailed: '；{n} 个删除失败',
      movedOk: '已将会话「{title}」迁移到工作区「{workspace}」。请在侧栏刷新或重开应用后，使用新位置的条目打开；旧条目引用已停用的会话 ID，会提示找不到内容。',
      movedLive: '运行中的会话无法直接迁移；请先关闭该会话，再重试。',
      dirChanged: '工作目录已更新为 {path}',
      dirChangedRebuilt: '工作目录已更新为 {path}。该会话已用新的会话 ID 重建（{id}），原会话 ID 不再使用。请在侧栏刷新或重开应用，再从新位置打开会话；不要使用原来缓存中的旧行，否则会提示找不到内容。',
      dirUnchanged: '工作目录没有变化',
      liveNote: '打开的会话不能直接迁移；请先关闭它，再重试。改目录仍会在下次启动时生效。',
      unreadable: '日志无法读取',
      needDir: '请填写目录的绝对路径',
      needWorkspace: '请填写工作区目录或选择一个已有工作区',
      alreadyInWorkspace: '该会话的工作目录已经在这个工作区里。',
      confirmDirTitle: '修改工作目录',
      confirmMoveTitle: '迁移到工作区',
      errorGeneric: '操作失败',
      code_confirmation_required: '需要确认后才能删除',
      code_live: '会话正在本进程中打开，无法删除或移动',
      code_not_found: '会话不存在（可能已被删除）',
      code_missing_directory: '目录不存在',
      code_not_directory: '路径不是目录',
      code_bad_args: '参数不完整',
      code_busy: '会话正在运行，请等待结束后再改目录',
      code_unknown_workspace: '找不到该工作区',
      code_rewrite_failed: '保存移动后的会话失败',
      code_unsupported: '当前存储后端不支持该操作',
      code_live_without_agent: '会话已附加但无法移动目录',
      code_unreadable: '会话日志无法读取，无法修改其目录',
      code_live_open: '该会话正在应用中打开：请关闭它后重试迁移',
    }

    const EN = {
      nav: 'Session manager',
      title: 'Session manager',
      intro: 'See and manage every session in this profile in one place: view and change working directories, move sessions to a new workspace, and delete sessions you no longer need.',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      loading: 'Reading sessions…',
      loadFailed: 'Could not load: {error}',
      search: 'Search title, directory, workspace, or session id',
      stats: '{total} sessions · {running} running · {live} open · {ungrouped} without a workspace',
      selectAll: 'Select all',
      clearSelection: 'Clear selection',
      selectedCount: '{n} selected',
      colTitle: 'Session',
      colDir: 'Working directory',
      colWorkspace: 'Workspace',
      colActions: 'Actions',
      untitled: '(untitled)',
      noWorkspace: 'No workspace',
      live: 'Open',
      running: 'Running',
      archived: 'Archived',
      pinned: 'Pinned',
      noSessions: 'No sessions yet',
      noMatch: 'No session matches',
      setDir: 'Change directory',
      move: 'Move to workspace',
      delete: 'Delete',
      deleteSelected: 'Delete selected',
      stopSelected: 'End run',
      stopSelectedConfirm: 'End running work for selected sessions',
      stopConfirm: 'Cancel the active turn, subagents and started background activity for the following {n} session(s). They are not deleted or archived; they stay in their workspace and list and can be used again later.',
      stopConfirmBtn: 'End run',
      stopRunningBtn: 'Ending…',
      stopNoRunning: 'The selected sessions have no active work right now',
      stopped: 'Ended the run for {n} session(s)',
      stoppedNone: 'None of the selected sessions has active work right now',
      stoppedFailed: '; {n} failed to stop',
      dirHint: 'Enter an existing absolute path on this machine; create a missing directory below first.',
      newDirPlaceholder: 'Absolute path of a new directory, e.g. D:\\work\\new-project',
      newDir: 'New directory',
      newDirBusy: 'Creating…',
      newDirCreated: 'Directory created: {path}',
      newDirPrompt: 'Type an absolute path and press “New directory” to create it, including missing parents.',
      subdirectories: 'Subdirectories (click to open)',
      loadingDirs: 'Reading subdirectories…',
      dirsUnavailable: 'Could not list subdirectories ({reason}); you can type the path directly.',
      enterDirPlaceholder: 'e.g. D:\\work\\my-project',
      enterDir: 'Target directory (absolute path)',
      workspaceTitle: 'New workspace title (optional)',
      workspaceTitlePlaceholder: 'Empty uses the directory name',
      chooseWorkspace: 'Choose an existing workspace',
      chooseWorkspaceHint: 'Pick an existing workspace and the session moves to its directory, or type a new directory.',
      workspaceMissing: 'Directory missing',
      apply: 'Apply',
      cancel: 'Cancel',
      close: 'Close',
      busy: 'Working…',
      workspaces: 'Workspaces',
      workspaceCount: '{n} session(s)',
      addWorkspaceHint: 'Register an existing directory as a workspace.',
      alreadyRegistered: 'That directory is already a workspace',
      workspaceReady: 'Workspace “{title}” is ready: {path}',
      deleteTitle: 'Delete sessions',
      deleteConfirm: 'This permanently deletes the following {n} session(s) and their full records. This cannot be undone:',
      deleteLiveBlocked: '{n} session(s) are still open in this process; close them first.',
      deleteHint: 'Sessions open in this process are never deleted. If one is reported busy, close that session first and retry.',
      deleteRunning: 'Deleting…',
      deleteConfirmBtn: 'Delete permanently',
      deleted: 'Deleted {n} session(s)',
      deletedMissing: '; {n} were already gone',
      deletedFailed: '; {n} failed',
      movedOk: 'Moved “{title}” to workspace “{workspace}”. Refresh or reopen the app, then open it from its new sidebar location. The old cached entry refers to the retired session id and will report missing content.',
      movedLive: 'An open session cannot be moved directly; close it, then retry.',
      dirChanged: 'Working directory changed to {path}',
      dirChangedRebuilt: 'Working directory changed to {path}. The session was rebuilt under a new session id ({id}), and the old id is retired. Refresh or reopen the app, then open the session from its new sidebar location. An old cached row refers to the removed id and will report missing content.',
      dirUnchanged: 'The working directory did not change',
      liveNote: 'An open session cannot be moved directly; close it, then retry. Changing its directory still takes effect next time it starts.',
      unreadable: 'Log unreadable',
      needDir: 'Enter the absolute path of the directory',
      needWorkspace: 'Enter a workspace directory or choose an existing workspace',
      alreadyInWorkspace: 'The session’s working directory is already this workspace.',
      confirmDirTitle: 'Change working directory',
      confirmMoveTitle: 'Move to workspace',
      errorGeneric: 'The operation failed',
      code_confirmation_required: 'Deletion needs confirmation',
      code_live: 'The session is open in this process and cannot be deleted or moved',
      code_not_found: 'Session not found (it may have been deleted)',
      code_missing_directory: 'The directory does not exist',
      code_not_directory: 'The path is not a directory',
      code_bad_args: 'Missing arguments',
      code_busy: 'The session is running; wait until it finishes before changing its directory',
      code_unknown_workspace: 'Workspace not found',
      code_rewrite_failed: 'Could not save the moved session',
      code_unsupported: 'This storage backend cannot delete sessions',
      code_live_without_agent: 'The session is attached but cannot move its directory',
      code_unreadable: 'The stored log cannot be read, so its directory cannot be changed',
      code_live_open: 'This session is open in the app: close it before retrying the move',
    }

    /** The plugin's stylesheet: host theme tokens only, classes under one prefix. */
    const CSS = `
.${PREFIX}-page { display: flex; flex-direction: column; gap: 14px; min-width: 0; width: 100%; max-width: 100%; overflow-x: clip; }
.${PREFIX}-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.${PREFIX}-heading { margin: 0; font-size: 18px; line-height: 26px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.${PREFIX}-intro { margin: 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary); }
.${PREFIX}-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.${PREFIX}-search { flex: 1 1 200px; min-width: 140px; height: 32px; box-sizing: border-box; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; outline: none; }
.${PREFIX}-search:focus-visible { border-color: var(--dsw-alias-brand-primary); }
.${PREFIX}-btn { height: 32px; padding: 0 12px; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; line-height: 20px; cursor: pointer; white-space: nowrap; }
.${PREFIX}-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.${PREFIX}-btn:focus-visible, .${PREFIX}-link:focus-visible, .${PREFIX}-dir:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.${PREFIX}-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.${PREFIX}-primary { height: 32px; padding: 0 12px; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px; border: none; border-radius: 8px; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font-family: inherit; font-size: 13px; line-height: 20px; cursor: pointer; white-space: nowrap; }
.${PREFIX}-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary)); }
.${PREFIX}-primary:disabled { opacity: 0.4; cursor: not-allowed; }
.${PREFIX}-danger { height: 32px; padding: 0 12px; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px; border: none; border-radius: 8px; background: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-bg-base); font-family: inherit; font-size: 13px; line-height: 20px; cursor: pointer; white-space: nowrap; }
.${PREFIX}-danger:disabled { opacity: 0.4; cursor: not-allowed; }
.${PREFIX}-link { border: none; background: transparent; padding: 2px 5px; border-radius: 6px; cursor: pointer; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 12px; line-height: 18px; white-space: nowrap; }
.${PREFIX}-link:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-primary); }
.${PREFIX}-link-danger { border: none; background: transparent; padding: 2px 5px; border-radius: 6px; cursor: pointer; color: var(--dsw-alias-state-error-primary); font-family: inherit; font-size: 12px; line-height: 18px; white-space: nowrap; }
.${PREFIX}-link-danger:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.${PREFIX}-hint { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.${PREFIX}-error { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); }
.${PREFIX}-ok { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-success-primary); }
.${PREFIX}-warn { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-warn-primary); }
.${PREFIX}-stats { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.${PREFIX}-card { border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 10px; min-width: 0; background: var(--dsw-alias-bg-layer-1); }
.${PREFIX}-card-title { margin: 0; font-size: 14px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.${PREFIX}-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; width: 100%; }
.${PREFIX}-input { flex: 1 1 240px; min-width: 0; height: 32px; box-sizing: border-box; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; outline: none; }
.${PREFIX}-input:focus-visible { border-color: var(--dsw-alias-brand-primary); }
.${PREFIX}-select { flex: 1 1 100%; width: 100%; height: 32px; box-sizing: border-box; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 13px; cursor: pointer; outline: none; }
.${PREFIX}-select:focus-visible { border-color: var(--dsw-alias-brand-primary); }
.${PREFIX}-list { display: flex; flex-direction: column; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 12px; overflow: hidden; min-width: 0; background: var(--dsw-alias-bg-layer-1); }
.${PREFIX}-head, .${PREFIX}-item { display: grid; grid-template-columns: 24px minmax(0, 1.25fr) minmax(0, 1.35fr) minmax(0, 1.05fr) 280px; gap: 8px; padding: 8px 12px; align-items: center; min-width: 0; }
.${PREFIX}-head { font-size: 12px; color: var(--dsw-alias-label-secondary); border-bottom: 0.5px solid var(--dsw-alias-border-l2); }
.${PREFIX}-item { border-bottom: 0.5px solid var(--dsw-alias-border-l1); }
.${PREFIX}-item:last-child { border-bottom: none; }
.${PREFIX}-cell { display: flex; flex-direction: column; gap: 2px; min-width: 0; max-width: 100%; }
.${PREFIX}-cell-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--dsw-alias-label-primary); }
.${PREFIX}-cell-sub { font-size: 12px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.${PREFIX}-actions { display: flex; gap: 4px; align-items: center; flex-wrap: nowrap; justify-content: flex-end; min-width: 0; }
.${PREFIX}-tags { display: flex; gap: 3px; flex-wrap: wrap; justify-content: flex-end; grid-column: 1 / -1; }
.${PREFIX}-badge { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px; font-size: 11px; line-height: 18px; border: 0.5px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.${PREFIX}-badge-error { display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 999px; font-size: 11px; line-height: 18px; border: 0.5px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); white-space: nowrap; }
.${PREFIX}-empty { padding: 24px 12px; text-align: center; font-size: 13px; color: var(--dsw-alias-label-secondary); display: flex; flex-direction: column; align-items: center; gap: 8px; }
.${PREFIX}-check { width: 14px; height: 14px; cursor: pointer; accent-color: var(--dsw-alias-brand-primary); margin: 0; }
.${PREFIX}-cell-label { display: none; }
.${PREFIX}-ws-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; min-width: 0; }
.${PREFIX}-dir-box { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 3px; max-height: 104px; overflow-y: auto; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 4px; box-sizing: border-box; width: 100%; }
.${PREFIX}-dir { border: none; background: transparent; padding: 4px 6px; border-radius: 6px; cursor: pointer; color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12px; line-height: 18px; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 100%; }
.${PREFIX}-dir:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.${PREFIX}-inline-panel { display: flex; flex-direction: column; gap: 10px; min-width: 0; width: 100%; box-sizing: border-box; padding: 14px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); }
.${PREFIX}-inline-panel:focus { outline: none; }
.${PREFIX}-inline-panel:focus-visible { border-color: var(--dsw-alias-brand-primary); }
.${PREFIX}-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.${PREFIX}-dialog-title { margin: 0; font-size: 14px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.${PREFIX}-dialog-close { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: none; border-radius: 6px; background: transparent; cursor: pointer; color: var(--dsw-alias-label-secondary); font-family: inherit; font-size: 16px; line-height: 1; }
.${PREFIX}-dialog-close:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.${PREFIX}-dialog-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.${PREFIX}-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.${PREFIX}-field-label { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.${PREFIX}-dialog-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 2px; flex-wrap: wrap; }
.${PREFIX}-list-mini { display: flex; flex-direction: column; gap: 4px; max-height: 160px; overflow-y: auto; }
@media (max-width: 980px) {
  .${PREFIX}-head { display: none; }
  .${PREFIX}-item { grid-template-columns: 22px minmax(0, 1fr); gap: 10px 8px; padding: 12px; align-items: start; }
  .${PREFIX}-item > .${PREFIX}-check { margin-top: 3px; }
  .${PREFIX}-item > .${PREFIX}-cell { grid-column: 2; }
  .${PREFIX}-item > .${PREFIX}-tags { grid-column: 2; justify-content: flex-start; }
  .${PREFIX}-item > .${PREFIX}-actions { grid-column: 2; justify-content: flex-start; flex-wrap: wrap; gap: 6px; padding-top: 2px; }
  .${PREFIX}-cell-label { display: block; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
  .${PREFIX}-search { flex-basis: 100%; }
}
@media (max-width: 520px) {
  .${PREFIX}-item { padding: 12px 10px; }
  .${PREFIX}-inline-panel { padding: 12px 10px; }
}
`

    const errorText = error => (error instanceof Error ? error.message : String(error))

    /** One JSON API call; failures carry the Host's code for localization. */
    async function requestJson(path, init) {
      const response = await fetch(new URL(path, API_BASE), init)
      const text = await response.text()
      let value
      try {
        value = JSON.parse(text)
      } catch {
        value = undefined
      }
      if (!response.ok || value?.ok === false) {
        const error = new Error(value?.error ?? `HTTP ${response.status}: ${text.slice(0, 200)}`)
        error.code = value?.code ?? 'http'
        throw error
      }
      return value
    }

    const postJson = (path, body) => requestJson(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })

    /** Resolve a Host error to a localized sentence. */
    function codeText(t, error, fallback) {
      const code = typeof error?.code === 'string' ? error.code.replace(/-/g, '_') : ''
      if (code !== '') {
        const key = `code_${code}`
        const message = t(key)
        if (message !== key) return message
      }
      return fallback ?? errorText(error)
    }

    /** A docked editor panel inside the Session manager page (no modal or document portal). */
    function InlinePanel({ title, onClose, children, t }) {
      const ref = useRef(null)
      const previous = useRef(null)
      useEffect(() => {
        const onKey = event => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      useEffect(() => {
        previous.current = document.activeElement
        if (ref.current === null) return
        ref.current.focus({ preventScroll: true })
        return () => {
          const target = previous.current
          if (target !== null && typeof target.focus === 'function' && target.isConnected) target.focus()
        }
      }, [])
      return h('section', {
        className: `${PREFIX}-inline-panel`, role: 'region', 'aria-label': title, ref, tabIndex: -1,
      },
      h('div', { className: `${PREFIX}-dialog-head` },
        h('h2', { className: `${PREFIX}-dialog-title` }, title),
        h('button', {
          type: 'button', className: `${PREFIX}-dialog-close`, 'aria-label': t('close'), onClick: onClose,
        }, '✕')),
      h('div', { className: `${PREFIX}-dialog-body` }, children))
    }

    /** One session row. */
    function SessionRow({ item, selected, onToggle, onSetDir, onMove, onStop, onDelete, t }) {
      const title = item.title || t('untitled')
      return h('div', { className: `${PREFIX}-item` },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center' } },
          h('input', {
            type: 'checkbox', className: `${PREFIX}-check`, checked: selected, onChange: () => onToggle(item.sessionId),
            'aria-label': title,
          })),
        h('div', { className: `${PREFIX}-cell` },
          h('div', { className: `${PREFIX}-cell-text`, title }, title),
          h('div', { className: `${PREFIX}-cell-sub`, title: item.sessionId }, item.sessionId)),
        h('div', { className: `${PREFIX}-cell` },
          h('span', { className: `${PREFIX}-cell-label` }, t('colDir')),
          h('div', { className: `${PREFIX}-cell-text`, title: item.cwd }, item.cwd || '—')),
        h('div', { className: `${PREFIX}-cell` },
          h('span', { className: `${PREFIX}-cell-label` }, t('colWorkspace')),
          h('div', { className: `${PREFIX}-cell-text`, title: item.workspacePath }, item.workspaceTitle || t('noWorkspace')),
          item.workspaceTitle !== '' ? h('div', { className: `${PREFIX}-cell-sub`, title: item.workspacePath }, item.workspacePath) : null),
        (item.live || item.archived || item.pinned || item.unreadable)
          ? h('div', { className: `${PREFIX}-tags` },
          item.running ? h('span', { className: `${PREFIX}-badge` }, t('running')) : null,
          item.live && !item.running ? h('span', { className: `${PREFIX}-badge` }, t('live')) : null,
            item.archived ? h('span', { className: `${PREFIX}-badge` }, t('archived')) : null,
            item.pinned ? h('span', { className: `${PREFIX}-badge` }, t('pinned')) : null,
            item.unreadable ? h('span', { className: `${PREFIX}-badge-error`, title: t('unreadable') }, t('unreadable')) : null)
          : null,
        h('div', { className: `${PREFIX}-actions` },
          h('button', { type: 'button', className: `${PREFIX}-link`, onClick: () => onSetDir(item) }, t('setDir')),
          h('button', { type: 'button', className: `${PREFIX}-link`, onClick: () => onMove(item) }, t('move')),
          item.running ? h('button', { type: 'button', className: `${PREFIX}-link-danger`, onClick: () => onStop([item]) }, t('stopSelected')) : null,
          h('button', { type: 'button', className: `${PREFIX}-link-danger`, onClick: () => onDelete([item]) }, t('delete'))))
    }

    /** The page body; all state lives in this component per mount. */
    function PageBody({ t }) {
      const [state, setState] = useState(null)
      const [loadError, setLoadError] = useState('')
      const [loading, setLoading] = useState(false)
      const [filter, setFilter] = useState('')
      const [selected, setSelected] = useState(() => new Set())
      const [dirTarget, setDirTarget] = useState(null)
      const [moveTarget, setMoveTarget] = useState(null)
      const [deleteTargets, setDeleteTargets] = useState(null)
      const [stopTargets, setStopTargets] = useState(null)
      const [dirList, setDirList] = useState({ path: '', dirs: [], loading: false, error: '' })
      const [newDirPath, setNewDirPath] = useState('')
      const [newDirMessage, setNewDirMessage] = useState('')
      const [newDirBusy, setNewDirBusy] = useState(false)
      const [notice, setNotice] = useState(null)

      const reload = useCallback(async () => {
        setLoading(true)
        setLoadError('')
        try {
          const data = await requestJson('state')
          setState(data)
          setSelected(prev => {
            const ids = new Set(data.sessions.map(item => item.sessionId))
            const next = new Set([...prev].filter(id => ids.has(id)))
            return next.size === prev.size ? prev : next
          })
        } catch (failure) {
          setLoadError(errorText(failure))
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => { reload() }, [reload])

      const sessions = state?.sessions ?? []
      const workspaces = state?.workspaces ?? []
      const shown = useMemo(() => {
        const query = filter.trim().toLowerCase()
        if (query === '') return sessions
        return sessions.filter(item =>
          item.title.toLowerCase().includes(query)
          || item.cwd.toLowerCase().includes(query)
          || item.sessionId.toLowerCase().includes(query)
          || item.workspaceTitle.toLowerCase().includes(query)
          || item.workspacePath.toLowerCase().includes(query))
      }, [sessions, filter])

      const allShownSelected = shown.length > 0 && shown.every(item => selected.has(item.sessionId))
      const toggle = sessionId => setSelected(prev => {
        const next = new Set(prev)
        if (next.has(sessionId)) next.delete(sessionId)
        else next.add(sessionId)
        return next
      })
      const toggleAll = () => setSelected(prev => {
        const next = new Set(prev)
        if (allShownSelected) shown.forEach(item => next.delete(item.sessionId))
        else shown.forEach(item => next.add(item.sessionId))
        return next
      })

      /** List subdirectories of a path for the directory picker of the open dialog. */
      const browse = path => {
        if (typeof path !== 'string' || path.trim() === '') {
          setDirList({ path: '', dirs: [], loading: false, error: '' })
          return
        }
        const target = path.trim()
        setDirList({ path: target, dirs: [], loading: true, error: '' })
        requestJson(`dirs?path=${encodeURIComponent(target)}`)
          .then(value => setDirList(prev => (prev.path === target ? { path: target, dirs: value.dirs ?? [], loading: false, error: '' } : prev)))
          .catch(failure => setDirList(prev => (prev.path === target ? { ...prev, loading: false, error: codeText(t, failure, t('errorGeneric')) } : prev)))
      }

      const openDir = item => {
        setMoveTarget(null)
        setDeleteTargets(null)
        setStopTargets(null)
        setDirTarget({ item, value: item.cwd, busy: false, error: '' })
        setNewDirMessage('')
        browse(item.cwd)
      }
      const openMove = item => {
        setDirTarget(null)
        setDeleteTargets(null)
        setStopTargets(null)
        setMoveTarget({ item, workspaceId: '', path: '', title: '', busy: false, error: '' })
        setNewDirMessage('')
        browse(item.headerCwd || item.cwd)
      }

      const createDirectory = async () => {
        const target = newDirPath.trim()
        if (target === '') {
          setNewDirMessage(t('needDir'))
          return
        }
        setNewDirBusy(true)
        setNewDirMessage('')
        try {
          const value = await postJson('mkdir', { path: target })
          if (dirTarget !== null) setDirTarget(prev => (prev === null ? prev : { ...prev, value: value.path, error: '' }))
          if (moveTarget !== null) setMoveTarget(prev => (prev === null ? prev : { ...prev, path: value.path, workspaceId: '', error: '' }))
          setNewDirMessage(t('newDirCreated', { path: value.path }))
          browse(value.path)
        } catch (failure) {
          setNewDirMessage(codeText(t, failure, t('errorGeneric')))
        } finally {
          setNewDirBusy(false)
        }
      }

      const closeDir = () => {
        setDirTarget(null)
        setNewDirPath('')
        setNewDirMessage('')
      }
      const closeMove = () => {
        setMoveTarget(null)
        setNewDirPath('')
        setNewDirMessage('')
      }
      const closeDelete = () => setDeleteTargets(null)

      const applyDir = async () => {
        if (dirTarget === null) return
        const path = dirTarget.value.trim()
        if (path === '') {
          setDirTarget(prev => ({ ...prev, error: t('needDir') }))
          return
        }
        setDirTarget(prev => ({ ...prev, busy: true, error: '' }))
        try {
          const value = await postJson('cwd', { sessionId: dirTarget.item.sessionId, path })
          closeDir()
          const changed = value.cwd.toLowerCase() !== String(value.previous).toLowerCase()
          setNotice({
            tone: 'ok',
            text: !changed ? t('dirUnchanged')
              : value.rebuilt ? t('dirChangedRebuilt', { path: value.cwd, id: value.newSessionId })
                : t('dirChanged', { path: value.cwd }),
          })
          await reload()
        } catch (failure) {
          setDirTarget(prev => (prev === null ? prev : { ...prev, busy: false, error: codeText(t, failure, t('errorGeneric')) }))
        }
      }

      const applyMove = async () => {
        if (moveTarget === null) return
        const path = moveTarget.path.trim()
        const workspaceId = moveTarget.workspaceId.trim()
        if (moveTarget.item.live) {
          setMoveTarget(prev => ({ ...prev, error: t('code_live_open') }))
          return
        }
        if (path === '' && workspaceId === '') {
          setMoveTarget(prev => ({ ...prev, error: t('needWorkspace') }))
          return
        }
        setMoveTarget(prev => ({ ...prev, busy: true, error: '' }))
        try {
          const workspace = workspaces.find(item => item.workspaceId === workspaceId)
          if (workspace !== undefined && path === '' && String(workspace.path).toLowerCase() === String(moveTarget.item.cwd).toLowerCase()) {
            setMoveTarget(prev => ({ ...prev, busy: false, error: t('alreadyInWorkspace') }))
            return
          }
          const value = await postJson('move', {
            sessionId: moveTarget.item.sessionId,
            ...(workspaceId === '' ? { workspacePath: path } : { workspaceId }),
            ...(moveTarget.title.trim() === '' ? {} : { workspaceTitle: moveTarget.title.trim() }),
          })
          const movedTitle = moveTarget.item.title || t('untitled')
          closeMove()
          setNotice({
            tone: 'ok',
            text: value.alreadyInDirectory
              ? t('dirUnchanged')
              : t('movedOk', { title: movedTitle, workspace: value.workspaceTitle || value.workspacePath }),
          })
          await reload()
        } catch (failure) {
          setMoveTarget(prev => (prev === null ? prev : { ...prev, busy: false, error: codeText(t, failure, t('errorGeneric')) }))
        }
      }

      const applyDelete = async () => {
        if (deleteTargets === null) return
        const ids = deleteTargets.items.map(item => item.sessionId)
        setDeleteTargets(prev => ({ ...prev, busy: true, error: '' }))
        try {
          const value = await postJson('delete', { sessionIds: ids, confirm: true })
          closeDelete()
          setSelected(new Set())
          let text = t('deleted', { n: value.deleted.length })
          if (value.missing.length > 0) text += t('deletedMissing', { n: value.missing.length })
          if (value.failed.length > 0) text += t('deletedFailed', { n: value.failed.length })
          setNotice({ tone: value.failed.length > 0 ? 'warn' : 'ok', text })
          await reload()
        } catch (failure) {
          setDeleteTargets(prev => (prev === null ? prev : { ...prev, busy: false, error: codeText(t, failure, t('errorGeneric')) }))
        }
      }

      const openStop = items => {
        setDirTarget(null)
        setMoveTarget(null)
        setDeleteTargets(null)
        const running = items.filter(item => item.running)
        if (running.length === 0) {
          setNotice({ tone: 'warn', text: t('stopNoRunning') })
          return
        }
        setStopTargets({ items: running, busy: false, error: '' })
      }

      const applyStop = async () => {
        if (stopTargets === null) return
        setStopTargets(prev => (prev === null ? prev : { ...prev, busy: true, error: '' }))
        try {
          const value = await postJson('stop', { sessionIds: stopTargets.items.map(item => item.sessionId) })
          setStopTargets(null)
          setNotice({
            tone: value.failed.length > 0 ? 'warn' : 'ok',
            text: value.stopped.length > 0
              ? t('stopped', { n: value.stopped.length })
                + (value.failed.length > 0 ? t('stoppedFailed', { n: value.failed.length }) : '')
              : t('stoppedNone'),
          })
          await reload()
        } catch (failure) {
          setStopTargets(prev => (prev === null ? prev : { ...prev, busy: false, error: codeText(t, failure, t('errorGeneric')) }))
        }
      }

      const addWorkspace = async path => {
        const target = path.trim()
        if (target === '') {
          setNewDirMessage(t('needDir'))
          return
        }
        setNewDirBusy(true)
        setNewDirMessage('')
        try {
          const value = await postJson('workspace/create', { path: target })
          setNotice({
            tone: 'ok',
            text: value.created ? t('workspaceReady', { title: value.title, path: value.path }) : `${t('alreadyRegistered')}: ${value.title} (${value.path})`,
          })
          await reload()
        } catch (failure) {
          setNewDirMessage(codeText(t, failure, t('errorGeneric')))
        } finally {
          setNewDirBusy(false)
        }
      }

      /** The directory editor shared by the two inline panels: path field, new-directory field, and subdirectory list. */
      const directoryEditor = (value, onValue) => h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
        h('label', { className: `${PREFIX}-field` },
          h('span', { className: `${PREFIX}-field-label` }, t('enterDir')),
          h('input', {
            type: 'text', value, placeholder: t('enterDirPlaceholder'),
            className: `${PREFIX}-input`, spellCheck: false, autoComplete: 'off',
            onChange: event => { onValue(event.target.value) },
          })),
        h('div', { className: `${PREFIX}-row` },
          h('input', {
            type: 'text', value: newDirPath, placeholder: t('newDirPlaceholder'), className: `${PREFIX}-input`,
            'aria-label': t('newDirPlaceholder'), spellCheck: false, autoComplete: 'off',
            onChange: event => setNewDirPath(event.target.value),
            onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); createDirectory() } },
          }),
          h('button', {
            type: 'button', className: `${PREFIX}-btn`, disabled: newDirBusy, onClick: createDirectory,
          }, newDirBusy ? t('newDirBusy') : t('newDir'))),
        newDirMessage !== ''
          ? h('p', { className: `${PREFIX}-hint` }, newDirMessage)
          : h('p', { className: `${PREFIX}-hint` }, t('newDirPrompt')),
        dirList.loading
          ? h('p', { className: `${PREFIX}-hint`, role: 'status' }, t('loadingDirs'))
          : dirList.error !== ''
            ? h('p', { className: `${PREFIX}-hint` }, t('dirsUnavailable', { reason: dirList.error }))
            : dirList.dirs.length > 0
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
                h('span', { className: `${PREFIX}-hint` }, t('subdirectories')),
                h('div', { className: `${PREFIX}-dir-box`, role: 'listbox', 'aria-label': t('subdirectories') },
                  dirList.dirs.map(dir => h('button', {
                    key: dir, type: 'button', role: 'option', 'aria-selected': false, title: dir, className: `${PREFIX}-dir`,
                    onClick: () => { onValue(dir); browse(dir) },
                  }, dir))))
              : null)

      const panel = []
      if (dirTarget !== null) {
        panel.push(h(InlinePanel, {
          key: 'dir', title: `${t('confirmDirTitle')} · ${dirTarget.item.title || t('untitled')}`,
          onClose: closeDir, t,
        },
        h('p', { className: `${PREFIX}-hint` }, t('dirHint')),
        directoryEditor(dirTarget.value, value => {
          setDirTarget(prev => (prev === null ? prev : { ...prev, value, error: '' }))
          browse(value)
        }),
        dirTarget.error !== '' ? h('p', { className: `${PREFIX}-error` }, dirTarget.error) : null,
        dirTarget.item.live ? h('p', { className: `${PREFIX}-warn` }, t('liveNote')) : null,
        h('div', { className: `${PREFIX}-dialog-foot` },
          h('button', { type: 'button', className: `${PREFIX}-btn`, onClick: closeDir }, t('cancel')),
          h('button', {
            type: 'button', className: `${PREFIX}-primary`, disabled: dirTarget.busy, onClick: applyDir,
          }, dirTarget.busy ? t('busy') : t('apply')))))
      }
      if (moveTarget !== null) {
        const chosen = workspaces.find(workspace => workspace.workspaceId === moveTarget.workspaceId)
        panel.push(h(InlinePanel, {
          key: 'move', title: `${t('confirmMoveTitle')} · ${moveTarget.item.title || t('untitled')}`,
          onClose: closeMove, t,
        },
        h('p', { className: `${PREFIX}-hint` }, t('chooseWorkspaceHint')),
        h('label', { className: `${PREFIX}-field` },
          h('span', { className: `${PREFIX}-field-label` }, t('chooseWorkspace')),
          h('select', {
            value: moveTarget.workspaceId, className: `${PREFIX}-select`,
            onChange: event => {
              const workspaceId = event.target.value
              const workspace = workspaces.find(item => item.workspaceId === workspaceId)
              setMoveTarget(prev => ({ ...prev, workspaceId, path: '', error: '' }))
              browse(workspace?.path ?? '')
            },
          },
          h('option', { value: '' }, '—'),
          workspaces.map(workspace => h('option', { key: workspace.workspaceId, value: workspace.workspaceId },
            `${workspace.title || workspace.path}${workspace.exists === false ? ` · ${t('workspaceMissing')}` : ''}`)))),
        chosen !== undefined ? h('p', { className: `${PREFIX}-hint`, title: chosen.path }, chosen.path) : null,
        directoryEditor(moveTarget.path, value => {
          setMoveTarget(prev => (prev === null ? prev : { ...prev, path: value, workspaceId: '', error: '' }))
          browse(value)
        }),
        h('label', { className: `${PREFIX}-field` },
          h('span', { className: `${PREFIX}-field-label` }, t('workspaceTitle')),
          h('input', {
            type: 'text', value: moveTarget.title, placeholder: t('workspaceTitlePlaceholder'),
            className: `${PREFIX}-input`, spellCheck: false, autoComplete: 'off',
            onChange: event => setMoveTarget(prev => ({ ...prev, title: event.target.value })),
          })),
        moveTarget.error !== '' ? h('p', { className: `${PREFIX}-error` }, moveTarget.error) : null,
        moveTarget.item.live ? h('p', { className: `${PREFIX}-warn` }, t('liveNote')) : null,
        h('div', { className: `${PREFIX}-dialog-foot` },
          h('button', { type: 'button', className: `${PREFIX}-btn`, onClick: closeMove }, t('cancel')),
          h('button', {
              type: 'button', className: `${PREFIX}-primary`, disabled: moveTarget.busy, onClick: applyMove,
            }, moveTarget.busy ? t('busy') : t('apply')))))
      }
      if (stopTargets !== null) {
        panel.push(h(InlinePanel, {
          key: 'stop', title: t('stopSelectedConfirm'), onClose: () => setStopTargets(null), t,
        },
        h('p', { className: `${PREFIX}-hint` }, t('stopConfirm', { n: stopTargets.items.length })),
        h('div', { className: `${PREFIX}-list-mini` },
          stopTargets.items.map(item => h('div', { key: item.sessionId, className: `${PREFIX}-cell-sub`, title: item.sessionId },
            `${item.title || t('untitled')} — ${item.cwd || '—'}`))),
        stopTargets.error !== '' ? h('p', { className: `${PREFIX}-error` }, stopTargets.error) : null,
        h('div', { className: `${PREFIX}-dialog-foot` },
          h('button', { type: 'button', className: `${PREFIX}-btn`, onClick: () => setStopTargets(null) }, t('cancel')),
          h('button', {
            type: 'button', className: `${PREFIX}-primary`, disabled: stopTargets.busy, onClick: applyStop,
          }, stopTargets.busy ? t('stopRunningBtn') : t('stopConfirmBtn')))))
      }
      if (deleteTargets !== null) {
        const liveCount = deleteTargets.items.filter(item => item.live).length
        panel.push(h(InlinePanel, {
          key: 'delete', title: t('deleteTitle'), onClose: closeDelete, t,
        },
        h('p', { className: `${PREFIX}-hint` }, t('deleteConfirm', { n: deleteTargets.items.length })),
        h('div', { className: `${PREFIX}-list-mini` },
          deleteTargets.items.map(item => h('div', { key: item.sessionId, className: `${PREFIX}-cell-sub`, title: item.sessionId },
            `${item.title || t('untitled')} — ${item.cwd || '—'}${item.live ? ` · ${t('live')}` : ''}`))),
        liveCount > 0 ? h('p', { className: `${PREFIX}-warn` }, t('deleteLiveBlocked', { n: liveCount })) : null,
        h('p', { className: `${PREFIX}-hint` }, t('deleteHint')),
        deleteTargets.error !== '' ? h('p', { className: `${PREFIX}-error` }, deleteTargets.error) : null,
        h('div', { className: `${PREFIX}-dialog-foot` },
          h('button', { type: 'button', className: `${PREFIX}-btn`, onClick: closeDelete }, t('cancel')),
          h('button', {
            type: 'button', className: `${PREFIX}-danger`,
            disabled: deleteTargets.busy || liveCount > 0, onClick: applyDelete,
          }, deleteTargets.busy ? t('deleteRunning') : t('deleteConfirmBtn')))))
      }

      const noticeClass = notice === null ? null
        : notice.tone === 'error' ? `${PREFIX}-error`
          : notice.tone === 'warn' ? `${PREFIX}-warn`
            : `${PREFIX}-ok`
      const selectedItems = sessions.filter(item => selected.has(item.sessionId))
      const stats = state === null
        ? '…'
        : t('stats', { total: state.stats.total, live: state.stats.live, running: state.stats.running ?? 0, ungrouped: state.stats.ungrouped })

      return h('div', { className: `${PREFIX}-page` },
        h('div', { className: `${PREFIX}-header` },
          h('h1', { className: `${PREFIX}-heading` }, t('title')),
          h('div', { className: `${PREFIX}-toolbar` },
            h('button', {
              type: 'button', className: `${PREFIX}-btn`, disabled: loading, onClick: reload,
            }, loading ? t('refreshing') : t('refresh')),
            h('button', {
              type: 'button', className: `${PREFIX}-btn`, disabled: selected.size === 0,
              onClick: () => setDeleteTargets({ items: selectedItems, busy: false, error: '' }),
            }, `${t('deleteSelected')}${selected.size > 0 ? ` (${selected.size})` : ''}`),
            h('button', {
              type: 'button', className: `${PREFIX}-btn`, disabled: selected.size === 0,
              onClick: () => openStop(selectedItems),
            }, `${t('stopSelected')}${selected.size > 0 ? ` (${selected.size})` : ''}`))),
        h('p', { className: `${PREFIX}-intro` }, t('intro')),
        h('div', { className: `${PREFIX}-row` },
          h('input', {
            type: 'search', value: filter, placeholder: t('search'), className: `${PREFIX}-search`, 'aria-label': t('search'),
            onChange: event => setFilter(event.target.value),
          }),
          h('button', { type: 'button', className: `${PREFIX}-btn`, onClick: toggleAll }, allShownSelected ? t('clearSelection') : t('selectAll')),
          selected.size > 0 ? h('span', { className: `${PREFIX}-stats` }, t('selectedCount', { n: selected.size })) : null),
        h('p', { className: `${PREFIX}-stats` }, stats),
        notice !== null ? h('p', { className: noticeClass, role: 'status' }, notice.text) : null,
        loadError !== '' ? h('p', { className: `${PREFIX}-error` }, t('loadFailed', { error: loadError })) : null,
        panel,
        h('div', { className: `${PREFIX}-list` },
          h('div', { className: `${PREFIX}-head` },
            h('input', { type: 'checkbox', className: `${PREFIX}-check`, checked: allShownSelected, onChange: toggleAll, 'aria-label': t('selectAll') }),
            h('span', null, t('colTitle')),
            h('span', null, t('colDir')),
            h('span', null, t('colWorkspace')),
            h('span', null, t('colActions'))),
          shown.length === 0
            ? h('div', { className: `${PREFIX}-empty` }, loading ? t('loading') : sessions.length === 0 ? t('noSessions') : t('noMatch'))
            : shown.map(item => h(SessionRow, {
              key: item.sessionId, item, selected: selected.has(item.sessionId), t,
              onToggle: toggle, onSetDir: openDir, onMove: openMove,
              onStop: openStop,
              onDelete: items => setDeleteTargets({ items, busy: false, error: '' }),
            }))),
        h('div', { className: `${PREFIX}-card` },
          h('h2', { className: `${PREFIX}-card-title` }, t('workspaces')),
          h('p', { className: `${PREFIX}-hint` }, t('addWorkspaceHint')),
          workspaces.length === 0
            ? h('p', { className: `${PREFIX}-hint` }, '—')
            : workspaces.map(workspace => h('div', { key: workspace.workspaceId, className: `${PREFIX}-ws-row` },
              h('div', { className: `${PREFIX}-cell` },
                h('div', { className: `${PREFIX}-cell-text`, title: workspace.title || workspace.path }, workspace.title || workspace.path),
                h('div', { className: `${PREFIX}-cell-sub`, title: workspace.path }, workspace.path)),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flex: 'none' } },
                workspace.exists === false ? h('span', { className: `${PREFIX}-badge-error` }, t('workspaceMissing')) : null,
                h('span', { className: `${PREFIX}-stats` }, t('workspaceCount', { n: workspace.sessionCount })))))),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'session-manager: dictionaries')
        const styles = ctx.get('styles')
        if (styles !== undefined && typeof styles.insert === 'function') {
          ctx.effect(() => styles.insert(CSS), 'session-manager: styles')
        }
        const bound = ctx.locale.bind(NS)
        const t = (key, values) => bound(key, values)
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'session-manager',
          order: 27,
          label: () => t('nav'),
          locale: NS,
        }, props => h(PageBody, { t }))),
        'session-manager: settings page')
      },
    }
  },
})
