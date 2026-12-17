/* Artifacts panel shell: state, header/controls, data loading, actions, overflow menu. */
;(function () {
  var AV = window.AV
  var M = AV.model
  var api = window.orca
  var $ = function (id) { return document.getElementById(id) }
  var VIEW_ORDER = ['list', 'cards', 'sessions']
  var VIEW_LABELS = { list: 'リスト', cards: 'カード', sessions: 'チャットごと' }
  var SCOPES = ['all', 'repo', 'worktree']
  var STORE = 'av.prefs'

  var state = {
    view: 'list',
    scope: 'all',
    kind: 'all',
    source: '',
    groupBy: 'date',
    q: '',
    pinsOnly: false,
    // the "消したもの" view: only items the owner removed from the list, each with "戻す"
    showHidden: false,
    // inline rename: the item being renamed and what is typed so far (kept across re-renders)
    renamingKey: null,
    // 'title' (名前を変える) or 'url' (開く先を変える): what the inline field edits
    renameMode: 'title',
    renameDraft: '',
    renameFresh: false,
    // the item whose "ファイルも削除" confirmation is open
    confirmDeleteKey: null,
    // items whose tabs are being opened right now, key -> title
    opening: new Map(),
    data: null,
    loading: true,
    requestError: '',
    selectedKey: null,
    refreshing: false,
    // last known item count per scope, for the scope toggle; reset when the worktree changes
    scopeCounts: { all: null, repo: null, worktree: null },
    countsFor: null
  }

  try {
    var saved = JSON.parse(localStorage.getItem(STORE) || '{}')
    if (VIEW_ORDER.indexOf(saved.view) >= 0) state.view = saved.view
    if (SCOPES.indexOf(saved.scope) >= 0) state.scope = saved.scope
    if (typeof saved.source === 'string') state.source = saved.source
    if (['all', 'claude', 'visual'].indexOf(saved.kind) >= 0) state.kind = saved.kind
    if (saved.groupBy === 'date' || saved.groupBy === 'session') state.groupBy = saved.groupBy
  } catch (e) {}

  function persist() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ view: state.view, scope: state.scope, kind: state.kind, source: state.source, groupBy: state.groupBy }))
    } catch (e) {}
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }

  function availableViews() {
    return VIEW_ORDER.filter(function (id) { return AV.views && AV.views[id] && typeof AV.views[id].render === 'function' })
  }

  // ---- toast ----
  var toastTimer
  /**
   * action: optional { label, run } shown as a button (e.g. 元に戻す); the toast then stays longer.
   * busy: shows a spinner and stays until the next toast or `hideToast`.
   */
  function toast(text, action, busy) {
    var t = $('av-toast')
    t.textContent = ''
    t.classList.toggle('is-busy', !!busy)
    if (busy) t.appendChild(AV.icon('refresh', 'sm'))
    t.appendChild(el('span', null, text))
    if (action) {
      var b = el('button', 'av-btn av-toast-act', action.label)
      b.type = 'button'
      b.addEventListener('click', function () {
        t.hidden = true
        action.run()
      })
      t.appendChild(b)
    }
    t.hidden = false
    clearTimeout(toastTimer)
    if (!busy) toastTimer = setTimeout(hideToast, action ? 7000 : 3500)
  }
  /** Hides the toast, or goes back to "開いています…" while a tab is still being opened. */
  function hideToast() {
    var titles = Array.from(state.opening.values())
    if (titles.length) toast('開いています… ' + titles[titles.length - 1], null, true)
    else $('av-toast').hidden = true
  }

  // ---- data ----
  var reqSeq = 0
  function itemByKey(key) {
    var items = (state.data && state.data.items) || []
    for (var i = 0; i < items.length; i++) if (items[i].key === key) return items[i]
    return null
  }

  // ---- thumbnails ----
  var THUMB_W = 480
  var THUMB_H = 300
  var thumbRenderTimer

  var thumbQ = M.createThumbQueue({
    request: function (method, params) { return api.plugin.request(method, params) },
    downscale: function (res) { return downscale(res) },
    now: function () { return Date.now() },
    onChange: function () { scheduleThumbRender() },
    max: 3
  })

  function thumbUrl(key) { return thumbQ.url(key) }
  function thumbReason(key) { return thumbQ.reason(key) }

  function scheduleThumbRender() {
    clearTimeout(thumbRenderTimer)
    thumbRenderTimer = setTimeout(function () {
      if (menuEl) return scheduleThumbRender()
      render()
    }, 150)
  }

  function loadImage(src) {
    return new Promise(function (resolve, reject) {
      var img = new Image()
      img.onload = function () { resolve(img) }
      img.onerror = function () { reject(new Error('image decode failed')) }
      img.src = src
    })
  }

  /** Crop + cover/top-anchor a raw capture to 480x300 JPEG (q0.8, retry q0.6 above 200 KB). */
  function downscale(res) {
    return loadImage(res.dataUrl).then(function (img) {
      var t0 = now()
      try { return downscaleImage(img, res) } finally {
        noteWork('downscale ' + img.naturalWidth + 'x' + img.naturalHeight, now() - t0)
      }
    })
  }

  function downscaleImage(img, res) {
    var r = M.coverCropRect(img.naturalWidth, img.naturalHeight, res.crop, THUMB_W, THUMB_H)
    var c = document.createElement('canvas')
    c.width = THUMB_W
    c.height = THUMB_H
    var ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, THUMB_W, THUMB_H)
    ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, THUMB_W, THUMB_H)
    var out = c.toDataURL('image/jpeg', 0.8)
    if (M.dataUrlBytes(out) > 200 * 1024) out = c.toDataURL('image/jpeg', 0.6)
    return out
  }

  // ---- responsiveness diagnostics ----
  // Orca pings the panel every 10 s while it is visible and suspends it when a pong takes > 5 s.
  // Log slow work and main-thread stalls (only while visible) so a suspension can be traced.
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now() }
  var lastWork = 'start'
  function noteWork(what, ms) {
    lastWork = what + ' ' + Math.round(ms) + 'ms'
    if (ms > 300) console.warn('[artifacts] slow ' + lastWork + diagContext())
  }
  function diagContext() {
    var d = state.data
    return ' (view=' + state.view + ', items=' + (d && d.items ? d.items.length : 0) +
      ', thumbsInFlight=' + thumbQ.inFlight() + ', visible=' + document.visibilityState + ')'
  }
  ;(function watchStalls() {
    var last = now()
    var wasVisible = !document.hidden
    setInterval(function () {
      var t = now()
      var lag = t - last - 1000
      var visible = !document.hidden
      if (lag > 1500 && visible && wasVisible) {
        console.warn('[artifacts] main thread stalled ~' + Math.round(lag) + 'ms; last work: ' + lastWork + diagContext())
      }
      last = t
      wasVisible = visible
    }, 1000)
    document.addEventListener('visibilitychange', function () {
      lastWork = 'visibility ' + document.visibilityState + ' (after ' + lastWork + ')'
    })
  })()

  function wantThumb(key) {
    if (!api || !api.plugin) return
    thumbQ.want(itemByKey(key))
  }

  function load() {
    var seq = ++reqSeq
    if (!api || !api.plugin) {
      state.loading = false
      state.requestError = 'Orca とのつながりがありません（プラグインの橋渡しが使えません）。'
      render()
      return Promise.resolve()
    }
    return api.plugin.request('artifacts.list', { scope: state.scope }).then(function (res) {
      if (seq !== reqSeq) return
      state.loading = false
      if (res && Array.isArray(res.items) && Array.isArray(res.pins) && res.context) {
        var prevPath = state.data && state.data.context && state.data.context.worktreePath
        if (res.scope !== 'all' && prevPath && prevPath !== res.context.worktreePath) state.selectedKey = null
        // The worker re-announces the list whenever any transcript grows; skip the full
        // re-render (and its visible blink) when nothing the panel shows has changed.
        var sig = M.viewSignature(res)
        var same = state.data && !state.requestError && sig === state.dataSig
        state.data = res
        state.dataSig = sig
        updateScopeCounts(res)
        thumbQ.bumpList()
        state.requestError = ''
        if (same) {
          renderHeader()
          renderFooter(lastFootShown)
          return
        }
      } else {
        state.data = null
        state.requestError = 'プラグインの返事が想定と違いました'
      }
      render()
    }).catch(function (err) {
      if (seq !== reqSeq) return
      state.loading = false
      state.data = null // never keep another workspace's items on screen
      state.requestError = '一覧を読み込めませんでした' + (err && (err.message || err.code) ? ': ' + (err.message || err.code) : '。')
      render()
    })
  }

  function updateScopeCounts(res) {
    // counted as rows: removed items left out, same-titled items once
    var rows = M.mergeSameTitle(M.filterItems(res.items, { hidden: res.hidden }, res.pins))
    if (res.scope === 'all') state.scopeCounts.all = rows.length
    var wp = res.context.worktreePath
    if (state.countsFor !== wp) {
      state.countsFor = wp
      state.scopeCounts = { all: state.scopeCounts.all, repo: null, worktree: null }
    }
    if (!wp) return
    if (res.scope === 'repo') {
      state.scopeCounts.repo = rows.length
      state.scopeCounts.worktree = M.countInWorktree(rows, res.sessions, wp)
    } else if (res.scope === 'worktree') {
      state.scopeCounts.worktree = rows.length
    }
  }

  var changedTimer
  function scheduleLoad() {
    clearTimeout(changedTimer)
    changedTimer = setTimeout(load, 300)
  }

  function hasPlugin() {
    if (api && api.plugin && typeof api.plugin.request === 'function') return true
    toast('プラグインが動いていません')
    return false
  }

  function errMsg(err, fallback) {
    return (err && (err.message || err.code)) || fallback
  }

  function refresh() {
    if (state.refreshing || !hasPlugin()) return
    state.refreshing = true
    renderHeader()
    api.plugin.request('artifacts.refresh', {}).then(function (r) {
      if (r && r.started === false && r.reason) toast(String(r.reason))
    }).catch(function (err) {
      toast('読み込み直しに失敗しました: ' + errMsg(err, '原因不明'))
    }).then(function () {
      state.refreshing = false
      return load()
    })
  }

  // ---- actions ----
  var copyDlg = null
  function closeCopyDialog() {
    if (copyDlg) copyDlg.remove()
    copyDlg = null
  }

  function showCopyDialog(text, label) {
    closeCopyDialog()
    var d = el('div', 'av-copydlg')
    d.setAttribute('role', 'dialog')
    d.setAttribute('aria-label', label + 'をコピー')
    d.appendChild(el('div', 'av-copydlg-h', 'Ctrl+C で' + label + 'をコピーしてください'))
    var inp = document.createElement('input')
    inp.type = 'text'
    inp.readOnly = true
    inp.value = text
    inp.setAttribute('aria-label', label)
    d.appendChild(inp)
    var b = el('button', 'av-btn', '閉じる')
    b.type = 'button'
    b.addEventListener('click', closeCopyDialog)
    d.appendChild(b)
    d.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeCopyDialog() }
    })
    document.body.appendChild(d)
    copyDlg = d
    inp.focus()
    inp.select()
  }

  function copyText(text, label) {
    function fallback() {
      var t = document.createElement('textarea')
      t.value = text
      t.style.position = 'fixed'
      t.style.opacity = '0'
      document.body.appendChild(t)
      t.select()
      var ok = false
      try { ok = document.execCommand('copy') } catch (e) {}
      t.remove()
      if (ok) toast(label + 'をコピーしました')
      else showCopyDialog(text, label)
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(label + 'をコピーしました') }, fallback)
    } else fallback()
  }

  function copy(key) {
    var it = itemByKey(key)
    if (!it) return toast('一覧にもうありません。読み込み直してください')
    if (it.openUrl) copyText(it.openUrl, 'リンク')
    else if (it.kind === 'claude') copyText(it.url, 'リンク')
    else copyText(it.filePath || it.url, 'ファイルの場所')
  }

  /** Marks the rows being opened without drawing the list again. */
  function markOpening() {
    document.querySelectorAll('.av-list-item').forEach(function (n) {
      var on = state.opening.has(n.getAttribute('data-key'))
      n.classList.toggle('is-opening', on)
      if (on) n.setAttribute('aria-busy', 'true')
      else n.removeAttribute('aria-busy')
    })
  }

  /**
   * The worker opens the first item beside the current pane and later ones as tabs in that same pane.
   * It runs the Orca CLI, which takes seconds, so the row and a toast say so from the click on.
   */
  function open(key, mode) {
    if (!hasPlugin()) return
    var it = itemByKey(key)
    if (it && it.missing && !it.openUrl) return toast('このファイルは消えています（チャットの作業フォルダが片付けられました）')
    if (state.opening.has(key)) return // a second click while it opens would make a second tab
    state.opening.set(key, (it && it.title) || '')
    markOpening()
    hideToast()
    var done = function (text) {
      state.opening.delete(key)
      markOpening()
      if (text) toast(text)
      else if ($('av-toast').classList.contains('is-busy')) hideToast()
    }
    var input = { key: key, mode: mode === 'tab' ? 'tab' : 'beside', clickedAt: Date.now() }
    api.plugin.request('artifacts.open', input, { timeoutMs: 120000 }).then(function (r) {
      if (!r || !r.ok) done((r && r.reason) || '開けませんでした')
      else done(r.where === 'external' ? 'Orca の中で開けなかったので、いつものブラウザで開きました' : null)
    }).catch(function (err) { done('開けませんでした: ' + errMsg(err, '原因不明')) })
  }

  var canOpenExternal = !!(api && api.shell && typeof api.shell.openExternal === 'function')

  function openExternal(key) {
    var it = itemByKey(key)
    if (!it) return toast('一覧にもうありません。読み込み直してください')
    if (!canOpenExternal) return
    var target = it.openUrl || it.url
    if (!it.openUrl && (it.kind !== 'claude' || !M.isClaudeArtifactUrl(it.url))) return toast('いつものブラウザで開けるのは claude.ai のアーティファクトだけです')
    api.shell.openExternal(target).then(function (r) {
      if (!r || r.opened) return
      if (r.reason === 'cancelled') return
      toast('ブラウザを開けませんでした' + (r.reason ? ': ' + r.reason : ''))
    }).catch(function (err) { toast('ブラウザを開けませんでした: ' + errMsg(err, '原因不明')) })
  }

  function pin(key, pinned) {
    if (!state.data || !hasPlugin()) return
    var before = state.data.pins.slice()
    var next = before.filter(function (k) { return k !== key })
    if (pinned) next.unshift(key)
    state.data.pins = next
    render()
    api.plugin.request('artifacts.pin', { key: key, pinned: !!pinned }).then(function (r) {
      if (r && Array.isArray(r.pins) && state.data) {
        state.data.pins = r.pins
        render()
      }
    }).catch(function (err) {
      if (state.data) state.data.pins = before
      render()
      toast('ピン留めを変えられませんでした: ' + errMsg(err, '原因不明'))
    })
  }

  function select(key) {
    state.selectedKey = key
    render()
  }

  // ---- remove from the list / bring back ----
  var CLAUDE_STAYS = 'claude.ai 上の本体は消えません（一覧から消すだけ）'

  // row key -> the (possibly merged) row shown for it in the last render
  var rowByKey = new Map()

  function isHidden(key) {
    return !!(state.data && (state.data.hidden || []).indexOf(key) >= 0)
  }

  /** Only the plugin's own list of removed keys changes; nothing on disk or on claude.ai. */
  function hide(key, hidden, quiet, keysArg) {
    if (!state.data || !hasPlugin()) return
    var it = itemByKey(key)
    // a merged row stands for every item with its title: remove / bring back all of them
    var keys = keysArg || M.rowKeys(rowByKey.get(key) || { key: key })
    var before = (state.data.hidden || []).slice()
    var next = before
    keys.forEach(function (k) { next = M.toggleHidden(next, k, hidden) })
    state.data.hidden = next
    if (keys.indexOf(state.selectedKey) >= 0) state.selectedKey = null
    if (keys.indexOf(state.confirmDeleteKey) >= 0) state.confirmDeleteKey = null
    render()
    keys.reduce(function (p, k) {
      return p.then(function () { return api.plugin.request('artifacts.hide', { key: k, hidden: !!hidden }) })
    }, Promise.resolve()).then(function (r) {
      if (r && Array.isArray(r.hidden) && state.data) {
        state.data.hidden = r.hidden
        render()
      }
      if (quiet) return
      var undo = { label: '元に戻す', run: function () { hide(key, !hidden, true, keys) } }
      if (!hidden) toast('一覧に戻しました', undo)
      else if (it && it.kind === 'claude') toast('一覧から消しました。' + CLAUDE_STAYS, undo)
      else toast('一覧から消しました（ファイルはそのままです）', undo)
    }).catch(function (err) {
      if (state.data) state.data.hidden = before
      render()
      toast((hidden ? '一覧から消せませんでした: ' : '一覧に戻せませんでした: ') + errMsg(err, '原因不明'))
    })
  }

  function setShowHidden(on) {
    state.showHidden = !!on
    state.selectedKey = null
    state.confirmDeleteKey = null
    cancelRename()
    render()
  }

  // ---- delete a chat visual's file (asked inside the panel, never with a browser dialog) ----
  function askDelete(key) {
    var it = itemByKey(key)
    if (!M.canDeleteFile(it)) return toast(it && it.kind === 'claude' ? CLAUDE_STAYS : 'このファイルはもうありません')
    cancelRename()
    state.confirmDeleteKey = key
    render()
  }

  function cancelDelete() {
    if (!state.confirmDeleteKey) return
    var key = state.confirmDeleteKey
    state.confirmDeleteKey = null
    render()
    focusRow(key)
  }

  function confirmDelete(key) {
    if (!hasPlugin()) return
    state.confirmDeleteKey = null
    render()
    api.plugin.request('artifacts.deleteFile', { key: key }).then(function (r) {
      if (!r || !r.ok) return toast((r && r.reason) || 'ファイルを消せませんでした')
      if (state.data && Array.isArray(r.hidden)) state.data.hidden = r.hidden
      if (state.selectedKey === key) state.selectedKey = null
      render()
      toast(r.recycled ? 'ファイルをごみ箱へ移しました（ごみ箱から戻せます）' : 'ファイルを削除しました')
      load()
    }).catch(function (err) { toast('ファイルを消せませんでした: ' + errMsg(err, '原因不明')) })
  }

  // ---- rename ----
  function startRename(key) {
    var it = itemByKey(key)
    if (!it) return
    closeMenu(false)
    state.confirmDeleteKey = null
    state.renamingKey = key
    state.renameMode = 'title'
    state.renameDraft = it.title || ''
    state.renameFresh = true
    render()
  }

  /** The same inline field, for the address the row opens; empty goes back to the found one. */
  function startEditUrl(key) {
    var it = itemByKey(key)
    if (!it) return
    closeMenu(false)
    state.confirmDeleteKey = null
    state.renamingKey = key
    state.renameMode = 'url'
    state.renameDraft = it.openUrl || ''
    state.renameFresh = true
    render()
  }

  function commitUrl(key, refocus) {
    var v = M.openUrlValue(state.renameDraft)
    if (!v.ok) {
      toast('http:// か https:// で始まる URL を入れてください（空にすると元に戻ります）')
      return false
    }
    state.renamingKey = null
    state.renameDraft = ''
    var it = itemByKey(key)
    if (!it || !hasPlugin()) { render(); return true }
    if (v.url === (it.openUrl || '') || (v.url && v.url === it.url && !it.openUrl)) {
      render()
      if (refocus) focusRow(key)
      return true
    }
    if (!v.url || v.url === it.url) delete it.openUrl
    else it.openUrl = v.url
    render()
    if (refocus) focusRow(key)
    api.plugin.request('artifacts.setOpenUrl', { key: key, url: v.url }).then(function () {
      toast(v.url ? '開く先を変えました' : '開く先を元に戻しました')
      load()
    }).catch(function (err) {
      toast('開く先を変えられませんでした: ' + errMsg(err, '原因不明'))
      load()
    })
    return true
  }

  function cancelRename(refocus) {
    if (!state.renamingKey) return
    var key = state.renamingKey
    state.renamingKey = null
    state.renameDraft = ''
    render()
    if (refocus) focusRow(key)
  }

  /** Saves the typed title; empty goes back to the original. Shown at once, then confirmed by the worker. */
  function commitRename(refocus) {
    var key = state.renamingKey
    if (!key) return
    if (state.renameMode === 'url') return commitUrl(key, refocus)
    var value = M.renameValue(state.renameDraft)
    state.renamingKey = null
    state.renameDraft = ''
    var it = itemByKey(key)
    if (!it || !hasPlugin()) return render()
    var original = it.originalTitle || it.title
    var current = it.title
    if (value === current || (!value && !it.originalTitle)) {
      render()
      if (refocus) focusRow(key)
      return
    }
    if (!value || value === original) {
      it.title = original
      delete it.originalTitle
    } else {
      it.originalTitle = original
      it.title = value
    }
    render()
    if (refocus) focusRow(key)
    api.plugin.request('artifacts.rename', { key: key, title: value }).then(function () {
      if (!value) toast('元の名前に戻しました')
      load()
    }).catch(function (err) {
      toast('名前を変えられませんでした: ' + errMsg(err, '原因不明'))
      load()
    })
  }

  function setRenameDraft(v) {
    state.renameDraft = v
    state.renameFresh = false
  }

  function focusRow(key) {
    var rows = document.querySelectorAll('.av-list-row[data-key]')
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute('data-key') === key) { rows[i].focus({ preventScroll: true }); return }
    }
  }

  // An outside click saves the rename (as in Explorer); Esc cancels it.
  document.addEventListener('pointerdown', function (e) {
    if (!state.renamingKey) return
    var t = e.target
    if (t && t.closest && t.closest('.av-list-edit')) return
    commitRename(false)
  }, true)

  // ---- overflow menu ----
  var menuEl = null
  var menuAnchor = null
  var menuKey = null

  function closeMenu(restoreFocus) {
    if (!menuEl) return
    menuEl.remove()
    menuEl = null
    var a = menuAnchor
    menuAnchor = null
    menuKey = null
    document.querySelectorAll('.is-menu').forEach(function (n) { n.classList.remove('is-menu') })
    if (a) {
      a.removeAttribute('aria-expanded')
      if (restoreFocus && a.isConnected) a.focus()
    }
  }

  /** claude.ai/artifact/9c41e7a2…f03d */
  function menuUrl(url) {
    var u = String(url || '').replace(/^https?:\/\//, '')
    return u.length > 34 ? u.slice(0, 26) + '\u2026' + u.slice(-4) : u
  }

  function canExternal(it) {
    return !!(it && canOpenExternal && (it.openUrl || (it.kind === 'claude' && M.isClaudeArtifactUrl(it.url))))
  }

  /** Row/card keyboard shortcuts shared by the views (plain Enter is handled by each view). */
  function rowKeydown(e, key, anchor) {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault()
      openMenu(key, anchor)
      return true
    }
    if (e.key === 'Enter' && e.altKey && !e.shiftKey) {
      e.preventDefault()
      open(key, 'tab')
      return true
    }
    if (e.key === 'Enter' && e.shiftKey) {
      var it = itemByKey(key)
      if (canExternal(it)) {
        e.preventDefault()
        openExternal(key)
        return true
      }
      return false
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'c' || e.key === 'C')) {
      var sel = window.getSelection && window.getSelection()
      if (sel && String(sel).length) return false
      e.preventDefault()
      copy(key)
      return true
    }
    if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      pin(key, !(state.data && state.data.pins.indexOf(key) >= 0))
      return true
    }
    if (e.key === 'F2' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault()
      startRename(key)
      return true
    }
    if (e.key === 'Delete' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      e.preventDefault()
      hide(key, !isHidden(key))
      return true
    }
    return false
  }

  function openMenu(key, anchor) {
    var it = itemByKey(key)
    if (!it) return
    closeMenu(false)
    menuKey = key
    menuAnchor = anchor
    var pinned = state.data.pins.indexOf(key) >= 0
    var m = el('div', 'av-menu')
    m.setAttribute('role', 'menu')
    var head = it.openUrl ? menuUrl(it.openUrl) : it.kind === 'claude' ? menuUrl(it.url) : M.fileName(it.filePath)
    var mh = el('div', 'av-menu-head', head)
    mh.title = it.kind === 'claude' ? it.url : (it.filePath || '')
    m.appendChild(mh)
    var defs = [
      { icon: 'browser', label: '開く', kbd: '\u21b5', run: function () { open(key) } }
    ]
    if (canExternal(it)) defs.push({ icon: 'external', label: 'いつものブラウザで開く', kbd: 'Shift \u21b5', run: function () { openExternal(key) } })
    defs.push({ icon: 'copy', label: it.kind === 'claude' ? 'リンクをコピー' : 'ファイルの場所をコピー', kbd: 'Ctrl C', run: function () { copy(key) } })
    defs.push('sep')
    defs.push({ icon: 'pin', label: pinned ? 'ピン留めを外す' : '上にピン留め', kbd: 'P', run: function () { pin(key, !pinned) } })
    defs.push({ icon: 'pencil', label: '名前を変える', kbd: 'F2', run: function () { startRename(key) } })
    defs.push({ icon: 'browser', label: it.openUrl ? '開く先を変える（いま変更中）' : '開く先を変える…', run: function () { startEditUrl(key) } })
    defs.push('sep')
    var hiddenNow = isHidden(key)
    defs.push(hiddenNow
      ? { icon: 'undo', label: '一覧に戻す', kbd: 'Del', run: function () { hide(key, false) } }
      : { icon: 'eyeoff', label: '一覧から消す', kbd: 'Del', run: function () { hide(key, true) } })
    if (M.canDeleteFile(it)) defs.push({ icon: 'trash', label: 'ファイルも削除…', danger: true, run: function () { askDelete(key) } })
    if (it.kind === 'claude') defs.push({ note: CLAUDE_STAYS })
    defs.forEach(function (d) {
      if (d.note) {
        m.appendChild(el('div', 'av-menu-note', d.note))
        return
      }
      if (d === 'sep') {
        var sp = el('div', 'av-menu-sep')
        sp.setAttribute('role', 'separator')
        m.appendChild(sp)
        return
      }
      var b = el('button', 'av-menu-item' + (d.danger ? ' is-danger' : ''))
      b.type = 'button'
      b.setAttribute('role', 'menuitem')
      b.appendChild(AV.icon(d.icon))
      b.appendChild(el('span', null, d.label))
      if (d.kbd) {
        var k = el('kbd', null, d.kbd)
        k.setAttribute('aria-hidden', 'true')
        b.appendChild(k)
      }
      b.addEventListener('click', function () {
        closeMenu(false)
        d.run()
      })
      m.appendChild(b)
    })
    document.body.appendChild(m)
    menuEl = m
    anchor.setAttribute('aria-expanded', 'true')
    var host = anchor.closest('[data-key]')
    if (host) host.classList.add('is-menu')
    // position below the anchor, right-aligned, clamped to the viewport
    var r = anchor.getBoundingClientRect()
    var w = m.offsetWidth
    var h = m.offsetHeight
    var left = Math.max(6, Math.min(window.innerWidth - w - 6, r.right - w))
    var top = r.bottom + 4
    if (top + h > window.innerHeight - 6) top = Math.max(6, r.top - h - 4)
    m.style.left = left + 'px'
    m.style.top = top + 'px'
    m.querySelector('.av-menu-item').focus()
    m.addEventListener('keydown', function (e) {
      // the shortcut shown next to Pin also works while the menu is open
      if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        closeMenu(true)
        pin(key, !pinned)
      }
    })
  }

  document.addEventListener('pointerdown', function (e) {
    if (menuEl && !menuEl.contains(e.target) && !(menuAnchor && menuAnchor.contains(e.target))) closeMenu(false)
  }, true)
  document.addEventListener('keydown', function (e) {
    if (!menuEl) return
    var items = Array.prototype.slice.call(menuEl.querySelectorAll('.av-menu-item'))
    var i = items.indexOf(document.activeElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      closeMenu(true)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(i + 1) % items.length].focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(i - 1 + items.length) % items.length].focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      items[0].focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      items[items.length - 1].focus()
    } else if (e.key === 'Tab') {
      closeMenu(false)
    }
  }, true)
  $('av-scroll').addEventListener('scroll', function () { closeMenu(false) })
  window.addEventListener('resize', function () { closeMenu(false) })

  var actions = {
    open: open,
    openExternal: openExternal,
    copy: copy,
    pin: pin,
    select: select,
    menu: openMenu,
    keydown: rowKeydown,
    wantThumb: wantThumb,
    hide: hide,
    startRename: startRename,
    commitRename: commitRename,
    cancelRename: cancelRename,
    setRenameDraft: setRenameDraft,
    askDelete: askDelete,
    confirmDelete: confirmDelete,
    cancelDelete: cancelDelete
  }

  // ---- controls ----
  function seg(container, opts, current, onPick, iconOnly) {
    container.textContent = ''
    opts.forEach(function (o) {
      var b = el('button')
      b.type = 'button'
      b.setAttribute('role', 'radio')
      b.setAttribute('aria-checked', o.id === current ? 'true' : 'false')
      b.title = o.title || o.label
      if (iconOnly) {
        b.setAttribute('aria-label', o.label)
        b.appendChild(AV.icon(o.id))
      } else {
        b.appendChild(el('span', null, o.label))
        if (o.count != null) b.appendChild(el('span', 'av-n', String(o.count)))
      }
      b.addEventListener('click', function () { if (o.id !== current) onPick(o.id) })
      container.appendChild(b)
    })
  }

  function counts() {
    var c = { all: 0, claude: 0, visual: 0 }
    var data = state.data
    if (!data) return c
    var rows = M.mergeSameTitle(M.filterItems(data.items, { q: state.q, pinsOnly: state.pinsOnly, kind: 'all', source: state.source, hidden: data.hidden, showHidden: state.showHidden }, data.pins))
    rows.forEach(function (it) {
      c.all++
      c[it.kind]++
    })
    return c
  }

  function chip(label, on, count, dotClass, onClick, icon) {
    var b = el('button', 'av-chip' + (on ? ' on' : ''))
    b.type = 'button'
    b.setAttribute('aria-pressed', on ? 'true' : 'false')
    if (dotClass) {
      var d = el('span', 'av-dot ' + dotClass)
      b.appendChild(d)
    }
    if (icon) b.appendChild(AV.icon(icon, 'sm'))
    if (label) b.appendChild(el('span', null, label))
    if (count != null) b.appendChild(el('span', 'av-n', String(count)))
    b.addEventListener('click', onClick)
    return b
  }

  function renderHeader() {
    var views = availableViews()
    if (views.indexOf(state.view) < 0) state.view = views[0] || 'list'
    var vs = $('av-views')
    vs.hidden = views.length < 2
    seg(vs, views.map(function (id) { return { id: id, label: VIEW_LABELS[id] } }), state.view, function (id) {
      state.view = id
      persist()
      render()
    }, true)

    var rb = $('av-refresh')
    rb.classList.toggle('av-refreshing', state.refreshing || !!(state.data && state.data.indexing))
    rb.disabled = state.refreshing

    var ctx = $('av-ctx')
    ctx.textContent = ''
    var c = state.data && state.data.context
    if (state.scope === 'all') {
      ctx.appendChild(el('span', null, 'この PC の Claude の会話すべて（新しい順）'))
    } else if (c && (c.repoName || c.worktreeName)) {
      ctx.appendChild(AV.icon('branch', 'sm'))
      var s = el('span')
      if (c.repoName) s.appendChild(document.createTextNode(c.repoName + (c.worktreeName ? ' / ' : '')))
      if (c.worktreeName) s.appendChild(el('b', null, c.worktreeName))
      ctx.appendChild(s)
    }

    seg($('av-scope'), [
      { id: 'all', label: 'すべて', count: state.scopeCounts.all, title: 'この PC のすべての会話から' },
      { id: 'repo', label: 'リポジトリ', count: state.scopeCounts.repo, title: '選んでいるリポジトリの会話だけ' },
      { id: 'worktree', label: '作業場所', count: state.scopeCounts.worktree, title: '選んでいるワークツリーの会話だけ' }
    ], state.scope, setScope)
    renderSourceSelect()

    var cnt = counts()
    var k = $('av-kinds')
    k.textContent = ''
    var setKind = function (v) { return function () { state.kind = v; persist(); render() } }
    k.appendChild(chip('ぜんぶ', state.kind === 'all', state.data ? cnt.all : null, null, setKind('all')))
    k.appendChild(chip('アーティファクト', state.kind === 'claude', state.data ? cnt.claude : null, 'av-kind-claude', setKind('claude')))
    k.appendChild(chip('チャットの図', state.kind === 'visual', state.data ? cnt.visual : null, 'av-kind-visual', setKind('visual')))
    var pc = chip('', state.pinsOnly, null, null, function () { state.pinsOnly = !state.pinsOnly; render() }, 'pin')
    pc.classList.add('av-chip-icon')
    pc.title = state.pinsOnly ? 'ピン留めだけ表示中' : 'ピン留めだけ表示'
    pc.setAttribute('aria-label', 'ピン留めだけ')
    k.appendChild(pc)
    var nHidden = state.data ? (state.data.hidden || []).filter(function (key) { return !!itemByKey(key) }).length : 0
    if (nHidden > 0 || state.showHidden) {
      var hc = chip('消したもの', state.showHidden, nHidden, null, function () { setShowHidden(!state.showHidden) }, 'eyeoff')
      hc.title = state.showHidden ? '一覧に戻る' : '一覧から消したものを表示（戻せます）'
      k.appendChild(hc)
    }

    var gb = $('av-groupby')
    gb.hidden = state.view !== 'list'
    if (!gb.hidden) {
      var cur = state.groupBy === 'session' ? 'チャット' : '日付'
      var nxt = state.groupBy === 'session' ? '日付' : 'チャット'
      gb.textContent = ''
      gb.appendChild(el('span', null, 'まとめ方'))
      gb.appendChild(el('b', null, cur))
      gb.appendChild(AV.icon('chevron', 'sm'))
      gb.title = cur + 'ごとにまとめています。押すと' + nxt + 'ごとにします'
      gb.setAttribute('aria-label', cur + 'ごとにまとめています。押すと' + nxt + 'ごと')
    }
    $('av-q-clear').hidden = !state.q
    $('av-q-kbd').hidden = !!state.q
  }

  var lastFootShown = null
  function renderFooter(shownCount) {
    lastFootShown = shownCount
    var f = $('av-foot')
    var d = state.data
    if (!d || !d.context || (d.scope !== 'all' && !d.context.worktreePath)) { f.hidden = true; return }
    f.hidden = false
    var st = M.syncStatus({ indexing: d.indexing || state.refreshing, lastIndexedAt: d.lastIndexedAt, error: state.requestError, now: Date.now() })
    f.classList.toggle('is-busy', st.tone === 'busy')
    f.classList.toggle('is-err', st.tone === 'err')
    var sync = $('av-foot-sync')
    sync.textContent = st.text
    sync.title = d.lastIndexedAt ? '最後に読み込んだ時刻 ' + M.fullTime(d.lastIndexedAt) : ''
    var total = M.mergeSameTitle(M.filterItems(d.items, { hidden: d.hidden, showHidden: state.showHidden }, d.pins)).length
    $('av-foot-n').textContent = shownCount != null && shownCount !== total ? total + '件中 ' + shownCount + '件' : total + '件'
  }

  // ---- main render ----
  /** btns: [{ label, run, primary?, icon? }]. */
  function empty(iconName, title, text, btns) {
    var d = el('div', 'av-empty')
    var ring = el('div', 'av-empty-ring')
    ring.appendChild(AV.icon(iconName, 'lg'))
    d.appendChild(ring)
    d.appendChild(el('h3', null, title))
    d.appendChild(el('p', null, text))
    btns = btns || []
    if (btns.length) {
      var acts = el('div', 'av-empty-acts')
      btns.forEach(function (btn) {
        var b = el('button', 'av-btn' + (btn.primary ? ' av-btn-pri' : ''))
        b.type = 'button'
        if (btn.icon) b.appendChild(AV.icon(btn.icon, 'sm'))
        b.appendChild(document.createTextNode(btn.label))
        b.addEventListener('click', btn.run)
        acts.appendChild(b)
      })
      d.appendChild(acts)
    }
    return d
  }

  function skeleton() {
    var wrap = el('div', 'av-skel-wrap')
    wrap.setAttribute('aria-busy', 'true')
    wrap.setAttribute('aria-label', '読み込み中')
    var rows = [null, 180, 130, 210, null, 150, 190, 120]
    rows.forEach(function (w) {
      var r = el('div', 'av-skel' + (w == null ? ' av-skel-head' : ''))
      if (w == null) {
        r.appendChild(el('i'))
        wrap.appendChild(r)
        return
      }
      r.appendChild(el('i', 'av-sk-kind'))
      var bar = el('i', 'av-sk-text')
      bar.style.maxWidth = w + 'px'
      r.appendChild(bar)
      r.appendChild(el('i', 'av-sk-time'))
      wrap.appendChild(r)
    })
    return wrap
  }

  function setScope(id) {
    if (state.scope === id) return
    state.scope = id
    state.selectedKey = null
    persist()
    state.loading = !state.data
    load()
    renderHeader()
  }

  var refreshBtn = { label: '読み込み直す', icon: 'refresh', run: function () { refresh() } }

  /** The Bot / project filter. An unknown saved choice is kept (its items may still be loading). */
  function renderSourceSelect() {
    var sel = $('av-source')
    var list = (state.data && state.data.sources) || []
    sel.textContent = ''
    var all = el('option', null, 'ぜんぶ')
    all.value = ''
    sel.appendChild(all)
    var groups = { bot: null, project: null }
    var known = false
    list.forEach(function (s) {
      var kind = s.kind === 'bot' ? 'bot' : 'project'
      if (!groups[kind]) {
        groups[kind] = el('optgroup')
        groups[kind].label = kind === 'bot' ? 'Bot' : 'プロジェクト・フォルダ'
        sel.appendChild(groups[kind])
      }
      var o = el('option', null, s.name + '（' + s.count + '）')
      o.value = s.name
      groups[kind].appendChild(o)
      if (s.name === state.source) known = true
    })
    if (state.source && !known) {
      var keep = el('option', null, state.source + '（0）')
      keep.value = state.source
      sel.appendChild(keep)
    }
    sel.value = state.source
  }

  function clearFilters() {
    state.q = ''
    state.kind = 'all'
    state.source = ''
    state.pinsOnly = false
    $('av-q').value = ''
    persist()
    render()
  }

  function render() {
    var t0 = now()
    try {
      doRender()
      noteWork('render ' + state.view, now() - t0)
    } catch (e) {
      var msg = (e && e.message) || String(e)
      var banner = $('av-banner')
      banner.textContent = ''
      banner.hidden = false
      banner.appendChild(AV.icon('alert', 'sm'))
      banner.appendChild(el('span', null, 'パネルを描けませんでした: ' + msg))
      var r = $('av-root')
      r.textContent = ''
      r.appendChild(empty('alert', 'パネルを描けませんでした', msg))
    }
  }

  function doRender() {
    closeMenu(false)
    renderHeader()
    var data = state.data
    var banner = $('av-banner')
    var message = state.requestError || (data && data.error && data.context && (data.scope === 'all' || data.context.worktreePath) ? data.error : '')
    banner.textContent = ''
    banner.hidden = !message
    if (message) {
      banner.appendChild(AV.icon('alert', 'sm'))
      banner.appendChild(el('span', null, message))
    }

    var scroll = $('av-scroll')
    var top = scroll.scrollTop
    var focusedKey = null
    var focusedCls = null
    var ae = document.activeElement
    if (ae && ae !== document.body && $('av-root').contains(ae)) {
      var host = ae.closest('[data-key]')
      if (host) {
        focusedKey = host.getAttribute('data-key')
        // The same key can appear on several elements (e.g. a pinned pill and its row): remember which.
        focusedCls = host.classList[0] || null
      }
    }
    var root = $('av-root')
    root.textContent = ''

    var ps = M.panelState({ data: data, requestError: state.requestError, loading: state.loading, query: state.q, kind: state.kind, source: state.source, pinsOnly: state.pinsOnly, showHidden: state.showHidden })
    renderFooter(null)
    if (ps.state === 'skeleton') { root.appendChild(skeleton()); return }
    if (ps.state === 'error') {
      if (!state.requestError) root.appendChild(empty('alert', '出せるものがありません', ps.message, [refreshBtn]))
      return
    }
    if (ps.state === 'no-workspace') {
      root.appendChild(empty('branch', 'ワークスペースが選ばれていません', ps.message,
        [{ label: 'すべてを見る', primary: true, run: function () { setScope('all') } }]))
      return
    }
    if (ps.state === 'empty-index') {
      var ctx = data.context || {}
      if (state.scope === 'all') {
        root.appendChild(empty('sparkles', 'まだ何もありません',
          'Claude が公開した claude.ai のアーティファクトと、Orca のチャットに出した図が、ここに新しい順に並びます。',
          [refreshBtn]))
      } else {
        root.appendChild(empty('sparkles', (state.scope === 'worktree' ? ctx.worktreeName : ctx.repoName) + ' で作られたものはまだありません',
          '「すべて」にすると、Bot のチャットも含めてこの PC 全体から出します。',
          [{ label: 'すべてを見る', primary: true, run: function () { setScope('all') } }, refreshBtn]))
      }
      return
    }
    if (ps.state === 'no-hidden') {
      root.appendChild(empty('eyeoff', '一覧から消したものはありません', '行の「一覧から消す」で消したものが、ここに出ます。ここから「戻す」で一覧に戻せます。',
        [{ label: '一覧に戻る', primary: true, run: function () { setShowHidden(false) } }]))
      renderFooter(0)
      return
    }
    if (ps.state === 'all-hidden') {
      root.appendChild(empty('eyeoff', 'ぜんぶ一覧から消してあります', '「消したもの」から戻せます。',
        [{ label: '消したものを表示', primary: true, run: function () { setShowHidden(true) } }]))
      renderFooter(0)
      return
    }
    if (ps.state === 'no-results') {
      root.appendChild(empty('search', '当てはまるものがありません', '検索や絞り込みに合うものがありません。', [{ label: '絞り込みを外す', primary: true, run: clearFilters }]))
      renderFooter(0)
      return
    }
    // same displayed title -> one row (the newest); the others are reachable from its detail
    var items = M.mergeSameTitle(M.filterItems(data.items, { q: state.q, kind: state.kind, source: state.source, pinsOnly: state.pinsOnly, hidden: data.hidden, showHidden: state.showHidden }, data.pins))
    rowByKey = new Map()
    items.forEach(function (r) { rowByKey.set(r.key, r) })
    renderFooter(items.length)
    if (state.showHidden) {
      var note = el('div', 'av-hidden-note')
      note.appendChild(AV.icon('eyeoff', 'sm'))
      note.appendChild(el('span', null, '一覧から消したもの。「戻す」で一覧に戻ります。ファイルと claude.ai 上の本体はそのままです。'))
      var back = el('button', 'av-btn', '一覧に戻る')
      back.type = 'button'
      back.addEventListener('click', function () { setShowHidden(false) })
      note.appendChild(back)
      root.appendChild(note)
    }
    var view = AV.views[state.view]
    var vm = {
      items: items,
      sessions: data.sessions || {},
      pins: new Set(data.pins || []),
      pinOrder: (data.pins || []).slice(),
      context: data.context,
      scope: state.scope,
      now: Date.now(),
      selectedKey: state.selectedKey,
      opening: state.opening,
      query: state.q,
      kind: state.kind,
      groupBy: state.groupBy,
      canOpenExternal: canOpenExternal,
      thumbUrl: thumbUrl,
      thumbReason: thumbReason,
      showHidden: state.showHidden,
      renamingKey: state.renamingKey,
      renameMode: state.renameMode,
      renameDraft: state.renameDraft,
      confirmDeleteKey: state.confirmDeleteKey
    }
    try {
      view.render(root, vm, actions)
    } catch (e) {
      root.textContent = ''
      root.appendChild(empty('alert', '表示に失敗しました', String((e && e.message) || e)))
    }
    scroll.scrollTop = top
    var editInput = state.renamingKey && root.querySelector('.av-rename')
    if (editInput) {
      editInput.focus({ preventScroll: false })
      if (state.renameFresh) editInput.select()
      else editInput.setSelectionRange(editInput.value.length, editInput.value.length)
      return
    }
    var confirmBtn = state.confirmDeleteKey && root.querySelector('.av-confirm .av-confirm-no')
    if (confirmBtn) {
      confirmBtn.focus({ preventScroll: false })
      return
    }
    if (focusedKey) {
      var cand = root.querySelectorAll('[data-key]')
      var firstMatch = null
      var target = null
      for (var i = 0; i < cand.length; i++) {
        var c = cand[i]
        if (c.getAttribute('data-key') !== focusedKey) continue
        if (!(c.tabIndex >= 0 || /^(BUTTON|A)$/.test(c.tagName))) continue
        if (!firstMatch) firstMatch = c
        if (focusedCls && c.classList.contains(focusedCls)) { target = c; break }
      }
      target = target || firstMatch
      if (target) target.focus({ preventScroll: true })
    }
  }

  // ---- wiring ----
  $('av-refresh').appendChild(AV.icon('refresh'))
  $('av-search-icon').appendChild(AV.icon('search'))
  $('av-q-clear').appendChild(AV.icon('x', 'sm'))
  $('av-refresh').addEventListener('click', refresh)
  $('av-source').addEventListener('change', function (e) {
    state.source = e.target.value
    state.selectedKey = null
    persist()
    render()
  })
  $('av-groupby').addEventListener('click', function () {
    state.groupBy = state.groupBy === 'session' ? 'date' : 'session'
    persist()
    render()
  })
  var qTimer
  $('av-q').addEventListener('input', function (e) {
    state.q = e.target.value
    clearTimeout(qTimer)
    qTimer = setTimeout(render, 60)
  })
  $('av-q').addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.q) {
      e.preventDefault()
      e.target.value = ''
      state.q = ''
      render()
    }
  })
  $('av-q-clear').addEventListener('click', function () {
    $('av-q').value = ''
    state.q = ''
    render()
    $('av-q').focus()
  })
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && document.activeElement !== $('av-q')) {
      e.preventDefault()
      $('av-q').focus()
    }
  })

  if (api && api.plugin && typeof api.plugin.on === 'function') api.plugin.on('artifacts.changed', scheduleLoad)
  else setInterval(function () { if (!document.hidden) load() }, 30000)
  setInterval(function () { if (state.data && !menuEl && !state.renamingKey && !state.confirmDeleteKey) render() }, 60000)

  // Starting the orca command takes a second or two: have the worker start it when the pointer comes
  // to the panel (or the panel is shown), so it is waiting by the time an item is clicked.
  var warmedAt = 0
  function warm() {
    if (document.hidden || Date.now() - warmedAt < 20000 || !api || !api.plugin) return
    warmedAt = Date.now()
    api.plugin.request('artifacts.warm', {}).catch(function () {})
  }
  document.documentElement.addEventListener('pointerenter', warm)
  document.addEventListener('focusin', warm)
  document.addEventListener('visibilitychange', warm)

  render()
  load()
  warm()
})()
