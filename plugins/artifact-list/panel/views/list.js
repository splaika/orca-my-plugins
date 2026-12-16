/* List view (mock 1): dense rows in collapsible date or session groups. All DOM via createElement/textContent. */
;(function () {
  var AV = (window.AV = window.AV || {})
  AV.views = AV.views || {}
  var M = AV.model
  // group id -> true when collapsed. Survives re-renders.
  var collapsed = new Map()

  function el(tag, cls, text) {
    var n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }

  function iconBtn(name, title, onClick) {
    var b = el('button', 'av-iconbtn')
    b.type = 'button'
    b.title = title
    b.setAttribute('aria-label', title)
    b.appendChild(AV.icon(name, 'sm'))
    b.addEventListener('click', function (e) {
      e.stopPropagation()
      onClick(b)
    })
    return b
  }

  function sessionTitle(vm, id) {
    var s = vm.sessions && vm.sessions[id]
    return (s && s.title) || (id ? 'チャット ' + id.slice(0, 8) : '不明なチャット')
  }

  /** Second line of every row: where it came from (Bot or project) · the chat's title. Wraps, never scrolls. */
  function buildSub(item, vm) {
    var sub = el('span', 'av-list-sub')
    var src = M.sourceName ? M.sourceName(item) : ''
    if (src) {
      var who = el('span', 'av-list-src' + (item.source && item.source.kind === 'bot' ? ' is-bot' : ''))
      who.appendChild(AV.icon(item.source && item.source.kind === 'bot' ? 'bot' : 'folder', 'sm'))
      who.appendChild(el('span', null, src))
      sub.appendChild(who)
    }
    var ids = item.sessionIds || []
    var lastId = ids[ids.length - 1]
    if (lastId) {
      var sess = el('span', 'av-list-sess')
      sess.appendChild(el('span', null, sessionTitle(vm, lastId)))
      sess.title = ids.map(function (id) { return sessionTitle(vm, id) }).join('\n')
      sub.appendChild(sess)
    }
    if (item.missing) sub.appendChild(el('span', 'av-list-gone', 'ファイルが消えています'))
    return sub
  }

  function buildDetail(item, vm, actions) {
    var d = el('div', 'av-list-detail')
    var tu = vm.thumbUrl && vm.thumbUrl(item.key)
    if (vm.thumbUrl && actions && actions.wantThumb) actions.wantThumb(item.key)
    if (tu) {
      var img = document.createElement('img')
      img.className = 'av-list-thumb'
      img.alt = ''
      img.decoding = 'async'
      img.addEventListener('error', function () { img.remove() })
      img.src = tu
      d.appendChild(img)
    }
    if (item.originalTitle) d.appendChild(el('div', 'av-list-orig', '元の名前: ' + item.originalTitle))
    if (item.openUrl) {
      var ou = el('div', 'av-list-openurl')
      ou.appendChild(el('span', 'av-list-openurl-k', '開く先'))
      ou.appendChild(el('code', null, item.openUrl))
      d.appendChild(ou)
      var orl = el('div', 'av-list-origurl')
      orl.appendChild(el('span', null, '元の URL: '))
      orl.appendChild(el('code', null, item.kind === 'claude' ? item.url : (item.filePath || item.url)))
      d.appendChild(orl)
    }
    if (item.description) d.appendChild(el('div', 'av-list-desc', item.description))
    var vers = (item.versions || []).slice(-4)
    if (vers.length > 1 || item.publishCount > 1) {
      var ul = el('ul', 'av-list-vers')
      ul.setAttribute('aria-label', '版の履歴')
      var total = Math.max(item.publishCount || 0, vers.length)
      for (var i = vers.length - 1; i >= 0; i--) {
        var v = vers[i]
        var li = el('li', i === vers.length - 1 ? 'is-cur' : null)
        li.appendChild(el('span', 'av-v', 'v' + (total - (vers.length - 1 - i))))
        var foreign = (item.sessionIds || []).length > 1 ? ' · ' + sessionTitle(vm, v.sessionId) : ''
        li.appendChild(el('span', 'av-l', (v.action === 'create' ? '作成' : '更新') + foreign))
        var t = el('span', 'av-t', M.relTime(v.at, vm.now))
        t.title = M.fullTime(v.at)
        li.appendChild(t)
        ul.appendChild(li)
      }
      d.appendChild(ul)
    }
    var older = item.older || []
    if (older.length) {
      var box = el('div', 'av-list-same')
      box.appendChild(el('div', 'av-list-same-h', '同じ題名の古いもの ' + older.length + '件（行を押すと一番新しいものが開きます）'))
      var ol = el('ul', 'av-list-same-l')
      older.forEach(function (o) {
        var li = el('li')
        var b = el('button', 'av-list-same-b')
        b.type = 'button'
        var where = o.kind === 'claude' ? String(o.url || '').replace(/^https?:\/\//, '') : M.fileName(o.filePath)
        b.title = (o.kind === 'claude' ? o.url : o.filePath || o.url) + '\n更新 ' + M.fullTime(o.updatedAt) + '\n押すとこの古いものを開きます'
        b.appendChild(el('span', 'av-l', where))
        b.appendChild(el('span', 'av-t', M.relTime(o.updatedAt, vm.now)))
        b.addEventListener('click', function (e) {
          e.stopPropagation()
          if (actions && actions.open) actions.open(o.key)
        })
        li.appendChild(b)
        ol.appendChild(li)
      })
      box.appendChild(ol)
      d.appendChild(box)
    }
    if (!d.firstChild) return null
    return d
  }

  /** The row while renaming: a text field. Enter saves, Esc cancels, empty goes back to the original. */
  function buildEdit(item, vm, actions) {
    var wrap = el('div', 'av-list-item av-list-edit is-sel')
    wrap.setAttribute('data-key', item.key)
    wrap.setAttribute('role', 'listitem')
    var kind = el('span', 'av-list-kind ' + (item.kind === 'visual' ? 'av-kind-visual' : 'av-kind-claude'))
    kind.appendChild(AV.icon(item.kind === 'visual' ? 'visual' : 'artifact'))
    var body = el('div', 'av-list-body')
    var urlMode = vm.renameMode === 'url'
    var inp = document.createElement('input')
    inp.type = urlMode ? 'url' : 'text'
    inp.className = 'av-rename' + (urlMode ? ' av-rename-url' : '')
    inp.value = vm.renameDraft
    inp.maxLength = urlMode ? 2000 : 200
    if (urlMode) inp.placeholder = 'https://...'
    inp.spellcheck = false
    inp.autocomplete = 'off'
    inp.setAttribute('aria-label', urlMode ? '開く先の URL（空にすると元の URL）' : '新しい名前（空にすると元の名前）')
    inp.addEventListener('input', function () { actions.setRenameDraft(inp.value) })
    inp.addEventListener('keydown', function (e) {
      e.stopPropagation()
      if (e.isComposing || e.keyCode === 229) return // IME の変換中の Enter は確定に使う
      if (e.key === 'Enter') {
        e.preventDefault()
        actions.commitRename(true)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        actions.cancelRename(true)
      }
    })
    body.appendChild(inp)
    if (urlMode) {
      body.appendChild(el('span', 'av-rename-hint', item.title + ' を開く先 · http:// か https:// · Enter で決定 · Esc でやめる · 空にすると元の URL'))
      body.appendChild(el('span', 'av-rename-hint av-rename-orig', '元の URL: ' + (item.kind === 'claude' ? item.url : (item.filePath || item.url))))
    } else {
      body.appendChild(el('span', 'av-rename-hint', 'Enter で決定 · Esc でやめる · 空にすると元の名前'))
      var orig = item.originalTitle || item.title
      body.appendChild(el('span', 'av-rename-hint av-rename-orig', '元の名前: ' + orig))
    }
    var row = el('div', 'av-list-row')
    row.appendChild(kind)
    row.appendChild(body)
    wrap.appendChild(row)
    return wrap
  }

  /** The in-panel "move the file to the Recycle Bin?" question under a chat visual's row. */
  function buildConfirm(item, actions) {
    var box = el('div', 'av-confirm')
    box.setAttribute('role', 'group')
    box.setAttribute('aria-label', 'ファイルの削除の確認')
    box.appendChild(el('div', 'av-confirm-q', 'このファイルをごみ箱へ移しますか？ 一覧からも消えます。'))
    box.appendChild(el('code', 'av-confirm-file', M.fileName(item.filePath)))
    var row = el('div', 'av-confirm-acts')
    var yes = el('button', 'av-btn av-btn-danger', 'ごみ箱へ移す')
    yes.type = 'button'
    yes.addEventListener('click', function (e) { e.stopPropagation(); actions.confirmDelete(item.key) })
    var no = el('button', 'av-btn av-confirm-no', 'やめる')
    no.type = 'button'
    no.addEventListener('click', function (e) { e.stopPropagation(); actions.cancelDelete() })
    row.appendChild(yes)
    row.appendChild(no)
    box.appendChild(row)
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); actions.cancelDelete() }
    })
    return box
  }

  function buildItem(item, vm, actions) {
    var key = item.key
    if (vm.renamingKey === key) return buildEdit(item, vm, actions)
    var selected = vm.selectedKey === key
    var wrap = el('div', 'av-list-item' + (selected ? ' is-sel' : '') + (item.missing ? ' is-missing' : '') + (vm.showHidden ? ' is-hiddenrow' : '') + (vm.opening && vm.opening.has(key) ? ' is-opening' : ''))
    wrap.setAttribute('data-key', key)
    wrap.setAttribute('role', 'listitem')
    if (vm.opening && vm.opening.has(key)) wrap.setAttribute('aria-busy', 'true')

    var row = el('button', 'av-list-row')
    row.type = 'button'
    row.setAttribute('data-key', key)
    row.setAttribute('aria-expanded', selected ? 'true' : 'false')
    row.title = (item.missing ? item.title + '（ファイルが消えています）' : item.title) +
      (item.originalTitle ? '\n元の名前: ' + item.originalTitle : '') +
      (item.openUrl ? '\n開く先: ' + item.openUrl : '') +
      '\n更新 ' + M.fullTime(item.updatedAt) +
      (item.older ? '\n同じ題名がほかに ' + item.older.length + '件（開くのは一番新しいもの）' : '')
    var kind = el('span', 'av-list-kind ' + (item.kind === 'visual' ? 'av-kind-visual' : 'av-kind-claude'))
    kind.appendChild(AV.icon(item.kind === 'visual' ? 'visual' : 'artifact'))
    var body = el('span', 'av-list-body')
    body.appendChild(el('span', 'av-list-title', item.title))
    body.appendChild(buildSub(item, vm))
    row.appendChild(kind)
    row.appendChild(body)
    // pinned items already sit in the Pinned group when grouping by date
    if (vm.pins && vm.pins.has(key) && vm.groupBy === 'session') {
      var pm = AV.icon('pin', 'sm', 'av-icon-filled av-list-pin')
      row.appendChild(pm)
    }
    var vb = M.versionBadge(item)
    if (vb) {
      var vbe = el('span', 'av-list-ver', vb)
      vbe.title = item.publishCount + '回 公開'
      row.appendChild(vbe)
    }
    if (item.older) {
      var dup = el('span', 'av-list-dup', '×' + (item.older.length + 1))
      dup.title = '同じ題名が ' + (item.older.length + 1) + '件。一番新しいものを開きます。古いものは行を開いた下にあります'
      row.appendChild(dup)
    }
    var t = el('span', 'av-list-time', M.relTime(item.updatedAt, vm.now))
    t.title = M.fullTime(item.updatedAt)
    row.appendChild(t)

    row.addEventListener('click', function () {
      // open first: selecting draws the whole list again, and the request should not wait for that
      actions.open(key)
      actions.select(key)
    })
    row.addEventListener('contextmenu', function (e) {
      e.preventDefault()
      actions.menu(key, row)
    })
    row.addEventListener('keydown', function (e) {
      if (actions.keydown && actions.keydown(e, key, row)) return
      if (e.key === 'Escape' && selected) {
        actions.select(null)
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        var rows = Array.prototype.slice.call(wrap.closest('.av-list-root').querySelectorAll('.av-list-row'))
        var next = rows[rows.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)]
        if (next) {
          e.preventDefault()
          next.focus()
        }
      }
    })
    wrap.appendChild(row)

    var acts = el('div', 'av-list-acts')
    if (vm.showHidden) {
      var back = el('button', 'av-btn av-list-restore')
      back.type = 'button'
      back.title = '一覧に戻す'
      back.appendChild(AV.icon('undo', 'sm'))
      back.appendChild(document.createTextNode('戻す'))
      back.addEventListener('click', function (e) { e.stopPropagation(); actions.hide(key, false) })
      acts.appendChild(back)
    } else {
      if (item.kind === 'claude' && vm.canOpenExternal) acts.appendChild(iconBtn('external', 'いつものブラウザで開く', function () { actions.openExternal(key) }))
      acts.appendChild(iconBtn('pencil', '名前を変える（F2）', function () { actions.startRename(key) }))
      acts.appendChild(iconBtn('eyeoff', item.kind === 'claude' ? '一覧から消す（claude.ai 上の本体は消えません）' : '一覧から消す（ファイルはそのまま）', function () { actions.hide(key, true) }))
    }
    var more = iconBtn('more', 'ほかの操作', function (b) { actions.menu(key, b) })
    more.setAttribute('aria-haspopup', 'menu')
    acts.appendChild(more)
    wrap.appendChild(acts)

    if (selected) {
      var det = buildDetail(item, vm, actions)
      if (det) wrap.appendChild(det)
    }
    if (vm.confirmDeleteKey === key) wrap.appendChild(buildConfirm(item, actions))
    return wrap
  }

  function buildGroups(vm) {
    if (vm.groupBy === 'session') {
      return M.groupBySession(vm.items, vm.sessions).map(function (g) {
        var s = g.session
        return {
          id: 's:' + g.sessionId,
          session: true,
          label: sessionTitle(vm, g.sessionId),
          sub: (s && s.gitBranch ? s.gitBranch + ' · ' : '') + M.relTime(g.lastAt, vm.now),
          items: g.items
        }
      })
    }
    return M.groupByDate(vm.items, vm.now, vm.pins)
  }

  function render(root, vm, actions) {
    var list = el('div', 'av-list-root')
    list.setAttribute('role', 'list')
    var rerender = function () {
      root.textContent = ''
      render(root, vm, actions)
    }
    buildGroups(vm).forEach(function (g) {
      var sec = el('section', 'av-list-group')
      var isCollapsed = collapsed.get(g.id) === true
      var head = el('button', 'av-list-ghead' + (g.session ? ' is-session' : ''))
      head.type = 'button'
      head.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true')
      head.setAttribute('data-gid', g.id)
      head.appendChild(AV.icon('chevron', 'sm', 'av-icon-chev'))
      if (g.id === 'pinned') head.appendChild(AV.icon('pin', 'sm', 'av-icon-filled av-list-pin'))
      head.appendChild(el('span', 'av-list-gtitle', g.label))
      head.appendChild(el('span', 'av-n', String(g.items.length)))
      if (g.sub) head.appendChild(el('span', 'av-gsub', g.sub))
      head.addEventListener('click', function () {
        collapsed.set(g.id, !isCollapsed)
        rerender()
        var heads = root.querySelectorAll('.av-list-ghead')
        for (var i = 0; i < heads.length; i++) if (heads[i].getAttribute('data-gid') === g.id) heads[i].focus()
      })
      sec.appendChild(head)
      if (!isCollapsed) {
        g.items.forEach(function (item) {
          sec.appendChild(buildItem(item, vm, actions))
        })
      }
      list.appendChild(sec)
    })
    root.appendChild(list)
  }

  AV.views.list = { id: 'list', label: 'リスト', render: render, _collapsed: collapsed }
})()
