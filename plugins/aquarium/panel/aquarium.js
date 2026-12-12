// 水族館: a pixel-art aquarium drawn on a small canvas and scaled up with crisp pixels.
// Everything is drawn here in code; no images, no network, no host calls.
// Small creatures are hand-typed pixel maps. Big ones (orca, turtle, chest) are drawn with
// shapes at art-pixel size and then snapped to a few colours, so they scale with the panel.
;(function () {
  'use strict'

  var FPS = 18
  var FRAME_MS = 1000 / FPS

  var canvas = document.getElementById('tank')
  var wrap = document.getElementById('wrap')
  var ctx = canvas.getContext('2d')

  // ---------- palette ----------
  var WATER = ['#0d2a3f', '#0c2639', '#0b2234', '#0a1e2f', '#091a2a', '#081725', '#071420', '#06111b']
  var SAND = ['#5c5243', '#4f4639', '#433b30', '#373127']
  var ROCK = ['#2c3a46', '#25313c', '#1e2832']

  // ---------- hand-typed sprites (facing right) ----------
  var SPR = {
    stripe: ['....ooo...', 't..ooowoo.', 'ttoooowoko', 't..ooowoo.', '....ooo...'],
    stripe2: ['....ooo...', '...ooowoo.', 'ttoooowoko', '...ooowoo.', '....ooo...'],
    neon: ['.bbbbb.', 'tccccck', '.bbbbb.'],
    neon2: ['tbbbbb.', '.ccccck', 'tbbbbb.'],
    disc: ['...pp...', '..pppp..', 't.pplppp', 'ttpplpkp', 't.pplppp', '..pppp..', '...pp...'],
    disc2: ['...pp...', '..pppp..', '..pplppp', 'ttpplpkp', '..pplppp', '..pppp..', '...pp...'],
    angel: [
      '.....s....', '....ss....', '...sbs....', '..ssbsss..', 't.ssbssss.', 'ttssbsssks',
      't.ssbssss.', '..ssbsss..', '...sbs....', '....ss....', '.....s....'
    ],
    angel2: [
      '.....s....', '....ss....', '...sbs....', '..ssbsss..', '..ssbssss.', 'ttssbsssks',
      '..ssbssss.', '..ssbsss..', '...sbs....', '....ss....', '.....s....'
    ],
    puffer: ['...pppp..', '..pdpppp.', 't.pppdpkp', 'ttppppppm', 't.cccccc.', '..cccccc.', '...ccc...'],
    puffer2: ['...pppp..', '..pdpppp.', '..pppdpkp', 'ttppppppm', '..cccccc.', '..cccccc.', '...ccc...'],
    puffed: [
      '......x......', '..x.ppppp.x..', '...ppdpppdp..', '.xpppppppppx.', '..pdppppdpkp.', 'xppppppppppmx',
      '..ccccccccc..', '.xcccccccccx.', '...ccccccc...', '..x..ccc..x..', '......x......'
    ],
    needle: ['t.....nn........', 'tnnnnnnnnnnnnnkb', 't.llllllllll....'],
    needle2: ['......nn........', 'tnnnnnnnnnnnnnkb', '..llllllllll....'],
    wrasse: ['t.......gg..', 'tggggggggppk', 't.ddddddddd.'],
    wrasse2: ['........gg..', 'tggggggggppk', '..ddddddddd.'],
    goby: ['..hh..', 'thshhk', '.ssss.'],
    goby2: ['..hh..', '.hshhk', 'tssss.'],
    jelly: ['..ppp..', '.pphpp.', 'ppphppp', 'ppppppp', 'p.p.p.p'],
    seahorse: [
      '..aa...', '.aaaaaa', '.aka...', '..aa...', '..aaa..', '.aaaaf.',
      '.aaaa..', '..aaa..', '...aa..', '..a.a..', '..aa...'
    ],
    crab: ['r.k...k.r', 'rr.....rr', '.rrrrrrr.', 'rrrrrrrrr', '.r.r.r.r.'],
    crab2: ['r.k...k.r', 'rr.....rr', '.rrrrrrr.', 'rrrrrrrrr', 'r.r.r.r.r'],
    octoHead: ['..ooooo..', '.ooooooo.', 'ooOoooooo', 'ooooooooo', 'oekoooeko', '.ooooooo.', '..ooooo..'],
    star: ['..s..', 'sssss', '.sss.', '.s.s.', 's...s'],
    shell: ['.ww.', 'wvwv', 'wwww']
  }

  var spriteCache = {}
  function sprite(name, colors, flip) {
    var key = name + '|' + JSON.stringify(colors) + '|' + (flip ? 1 : 0)
    if (spriteCache[key]) return spriteCache[key]
    var rows = SPR[name]
    var h = rows.length
    var w = rows[0].length
    var c = document.createElement('canvas')
    c.width = w
    c.height = h
    var g = c.getContext('2d')
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var ch = rows[y][x]
        if (ch === '.' || !colors[ch]) continue
        g.fillStyle = colors[ch]
        g.fillRect(flip ? w - 1 - x : x, y, 1, 1)
      }
    }
    spriteCache[key] = c
    return c
  }
  function spriteSize(name) { return { w: SPR[name][0].length, h: SPR[name].length } }

  // ---------- shape-drawn sprites, snapped to a palette ----------
  function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)] }

  // Snap every pixel to the nearest palette colour and make alpha all-or-nothing.
  // rim: { from: index, color: hex } paints top-edge pixels of colour `from` with a lighter rim.
  function pixelize(c, palette, rim) {
    var g = c.getContext('2d')
    var img = g.getImageData(0, 0, c.width, c.height)
    var d = img.data
    var pal = palette.map(hexRgb)
    var idx = new Int8Array(c.width * c.height).fill(-1)
    for (var p = 0, i = 0; i < d.length; i += 4, p++) {
      if (d[i + 3] < 120) { d[i + 3] = 0; continue }
      var best = 0
      var bd = 1e9
      for (var k = 0; k < pal.length; k++) {
        var dr = d[i] - pal[k][0], dg = d[i + 1] - pal[k][1], db = d[i + 2] - pal[k][2]
        var dist = dr * dr + dg * dg + db * db
        if (dist < bd) { bd = dist; best = k }
      }
      idx[p] = best
      d[i] = pal[best][0]; d[i + 1] = pal[best][1]; d[i + 2] = pal[best][2]; d[i + 3] = 255
    }
    if (rim) {
      var rc = hexRgb(rim.color)
      for (var y = 0; y < c.height; y++) {
        for (var x = 0; x < c.width; x++) {
          var q = y * c.width + x
          if (idx[q] === rim.from && (y === 0 || idx[q - c.width] === -1)) {
            d[q * 4] = rc[0]; d[q * 4 + 1] = rc[1]; d[q * 4 + 2] = rc[2]
          }
        }
      }
    }
    g.putImageData(img, 0, 0)
    return c
  }

  function flipped(c) {
    var f = document.createElement('canvas')
    f.width = c.width
    f.height = c.height
    var g = f.getContext('2d')
    g.translate(c.width, 0)
    g.scale(-1, 1)
    g.drawImage(c, 0, 0)
    return f
  }

  function newCanvas(w, h) {
    var c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }

  function ellipse(g, x, y, rx, ry, rot) {
    g.beginPath()
    g.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), rot || 0, 0, Math.PI * 2)
    g.fill()
  }

  // Orca (killer whale), side view facing right. L = body length in art pixels.
  // frame 0..5 bends the tail stock and flukes up and down.
  var ORCA_PAL = ['#141b24', '#e6edf1', '#7a8794']
  function buildOrca(L, frame) {
    var mid = Math.round(L * 0.31)
    var c = newCanvas(L, Math.round(L * 0.53))
    var g = c.getContext('2d')
    var black = ORCA_PAL[0], white = ORCA_PAL[1], grey = ORCA_PAL[2]
    function body() {
      g.beginPath()
      g.moveTo(0.2 * L, mid - 0.05 * L)
      g.bezierCurveTo(0.35 * L, mid - 0.13 * L, 0.68 * L, mid - 0.145 * L, 0.9 * L, mid - 0.075 * L)
      g.quadraticCurveTo(1.0 * L, mid - 0.035 * L, 0.995 * L, mid + 0.01 * L)
      g.quadraticCurveTo(0.985 * L, mid + 0.07 * L, 0.86 * L, mid + 0.1 * L)
      g.bezierCurveTo(0.62 * L, mid + 0.15 * L, 0.35 * L, mid + 0.12 * L, 0.2 * L, mid + 0.05 * L)
      g.closePath()
    }
    // tail stock + flukes, rotated about the rear of the body
    var ang = Math.sin((frame / 6) * Math.PI * 2) * 0.26
    g.save()
    g.translate(0.23 * L, mid)
    g.rotate(ang)
    g.translate(-0.23 * L, -mid)
    g.fillStyle = black
    g.beginPath()
    g.moveTo(0.24 * L, mid - 0.055 * L)
    g.lineTo(0.09 * L, mid - 0.016 * L)
    g.quadraticCurveTo(0.03 * L, mid - 0.06 * L, 0, mid - 0.045 * L)
    g.lineTo(0.045 * L, mid)
    g.lineTo(0, mid + 0.045 * L)
    g.quadraticCurveTo(0.03 * L, mid + 0.06 * L, 0.09 * L, mid + 0.016 * L)
    g.lineTo(0.24 * L, mid + 0.055 * L)
    g.closePath()
    g.fill()
    g.restore()
    // dorsal fin
    g.fillStyle = black
    g.beginPath()
    g.moveTo(0.43 * L, mid - 0.1 * L)
    g.quadraticCurveTo(0.49 * L, mid - 0.16 * L, 0.465 * L, mid - 0.29 * L)
    g.quadraticCurveTo(0.56 * L, mid - 0.17 * L, 0.63 * L, mid - 0.1 * L)
    g.closePath()
    g.fill()
    // body
    body()
    g.fill()
    // markings, kept inside the body outline
    g.save()
    body()
    g.clip()
    g.fillStyle = white
    ellipse(g, 0.66 * L, mid + 0.128 * L, 0.27 * L, 0.045 * L, -0.03)
    ellipse(g, 0.9 * L, mid + 0.07 * L, 0.095 * L, 0.032 * L, -0.25)
    ellipse(g, 0.37 * L, mid + 0.085 * L, 0.12 * L, 0.04 * L, -0.4)
    ellipse(g, 0.8 * L, mid - 0.045 * L, 0.06 * L, 0.022 * L, -0.08)
    g.fillStyle = grey
    ellipse(g, 0.52 * L, mid - 0.105 * L, 0.09 * L, 0.026 * L, 0.04)
    g.restore()
    // flipper on the near side
    g.fillStyle = black
    ellipse(g, 0.72 * L, mid + 0.14 * L, 0.075 * L, 0.028 * L, 0.7)
    return pixelize(c, ORCA_PAL, { from: 0, color: '#3d4f62' })
  }

  // Sea turtle, side view facing right. frame 0..3 swings the front flipper.
  var TURTLE_PAL = ['#4b6633', '#6f8c42', '#26351a', '#a3b47c', '#6d7d4e', '#cdb97c', '#121212']
  function buildTurtle(tw, frame) {
    var th = Math.round(tw * 0.62)
    var c = newCanvas(tw, th)
    var g = c.getContext('2d')
    var skin = TURTLE_PAL[3], skinD = TURTLE_PAL[4]
    var swing = [-0.15, 0.35, 0.85, 0.35][frame]
    // far-side flippers (darker)
    g.fillStyle = skinD
    ellipse(g, 0.64 * tw, 0.62 * th, 0.2 * tw, 0.05 * tw, swing + 0.25)
    ellipse(g, 0.2 * tw, 0.62 * th, 0.09 * tw, 0.035 * tw, 0.45)
    // head and neck
    g.fillStyle = skin
    ellipse(g, 0.86 * tw, 0.5 * th, 0.12 * tw, 0.08 * tw, -0.1)
    // plastron
    g.fillStyle = TURTLE_PAL[5]
    ellipse(g, 0.47 * tw, 0.6 * th, 0.33 * tw, 0.07 * th, 0)
    // shell
    g.fillStyle = TURTLE_PAL[0]
    g.beginPath()
    g.moveTo(0.12 * tw, 0.6 * th)
    g.bezierCurveTo(0.16 * tw, 0.1 * th, 0.72 * tw, 0.04 * th, 0.8 * tw, 0.56 * th)
    g.closePath()
    g.fill()
    // lighter scutes
    g.fillStyle = TURTLE_PAL[1]
    ellipse(g, 0.34 * tw, 0.36 * th, 0.07 * tw, 0.09 * th, -0.3)
    ellipse(g, 0.5 * tw, 0.28 * th, 0.075 * tw, 0.09 * th, 0)
    ellipse(g, 0.65 * tw, 0.38 * th, 0.065 * tw, 0.09 * th, 0.3)
    ellipse(g, 0.48 * tw, 0.5 * th, 0.09 * tw, 0.05 * th, 0)
    // shell rim line
    g.strokeStyle = TURTLE_PAL[2]
    g.lineWidth = 1
    g.beginPath()
    g.moveTo(0.12 * tw, 0.6 * th)
    g.lineTo(0.8 * tw, 0.57 * th)
    g.stroke()
    // near-side front flipper
    g.fillStyle = skin
    g.save()
    g.translate(0.66 * tw, 0.6 * th)
    g.rotate(swing)
    ellipse(g, -0.13 * tw, 0.02 * tw, 0.17 * tw, 0.045 * tw, 0)
    g.restore()
    // eye
    g.fillStyle = TURTLE_PAL[6]
    g.fillRect(Math.round(0.9 * tw), Math.round(0.45 * th), 1, 1)
    return pixelize(c, TURTLE_PAL)
  }

  // Treasure chest pieces at width cw (art px). Pixel loops, so planks and bands stay crisp.
  var CH = { d: '#2f1c0f', b: '#7a4a26', p: '#653c1e', g: '#d1a547', G: '#f3d77c', k: '#140b05', i: '#1d120a' }
  function buildChest(cw) {
    var bh = Math.round(cw * 0.42)
    var lh = Math.round(cw * 0.3)
    var bandA = Math.max(2, Math.round(cw * 0.12))
    var bandB = cw - 1 - bandA
    var bw = Math.max(1, Math.round(cw / 18))
    function isBand(x) { return Math.abs(x - bandA) < bw || Math.abs(x - bandB) < bw }

    var body = newCanvas(cw, bh)
    var g = body.getContext('2d')
    for (var y = 0; y < bh; y++) {
      for (var x = 0; x < cw; x++) {
        var col = CH.b
        if (x === 0 || x === cw - 1 || y === bh - 1 || y === 0) col = CH.d
        else if (isBand(x)) col = y === 1 ? CH.G : CH.g
        else if (y % 4 === 0) col = CH.p
        g.fillStyle = col
        g.fillRect(x, y, 1, 1)
      }
    }
    // latch with keyhole
    var lw = Math.max(3, Math.round(cw * 0.14))
    var lx = Math.round(cw / 2 - lw / 2)
    var lhh = Math.max(3, Math.round(bh * 0.45))
    g.fillStyle = CH.g
    g.fillRect(lx, 0, lw, lhh)
    g.fillStyle = CH.G
    g.fillRect(lx, 0, lw, 1)
    g.fillStyle = CH.k
    var kx = Math.round(cw / 2) - 1
    g.fillRect(kx, Math.round(lhh * 0.35), Math.max(1, Math.round(lw / 3)), Math.max(2, Math.round(lhh * 0.45)))

    // lid, closed: rounded top
    function lid(dark) {
      var c = newCanvas(cw, lh)
      var q = c.getContext('2d')
      var r = lh * 0.9
      for (var y = 0; y < lh; y++) {
        var dy = (lh - y) / r
        var inset = dy < 1 ? Math.round((1 - Math.sqrt(1 - dy * dy)) * cw * 0.12) : Math.round(cw * 0.12)
        for (var x = inset; x < cw - inset; x++) {
          var col = dark ? CH.p : CH.b
          if (x === inset || x === cw - inset - 1 || y === 0) col = CH.d
          else if (y === lh - 1) col = dark ? CH.d : CH.g
          else if (isBand(x)) col = dark ? CH.d : y === 1 ? CH.G : CH.g
          else if (!dark && (y + 2) % 4 === 0) col = CH.p
          q.fillStyle = col
          q.fillRect(x, y, 1, 1)
        }
      }
      return c
    }

    // open: dark inside, a heap of coins with a couple of gems
    var inside = newCanvas(cw, Math.round(lh * 0.8))
    var q = inside.getContext('2d')
    var ih = inside.height
    for (var x2 = 1; x2 < cw - 1; x2++) {
      var u = (x2 - cw / 2) / (cw / 2)
      var heap = Math.round((1 - u * u) * (ih - 1))
      for (var y2 = ih - heap; y2 < ih; y2++) {
        var sparkle = (x2 * 7 + y2 * 13) % 11 === 0
        q.fillStyle = sparkle ? CH.G : (x2 + y2) % 3 === 0 ? '#b88a32' : CH.g
        q.fillRect(x2, y2, 1, 1)
      }
    }
    q.fillStyle = '#d8434f'
    q.fillRect(Math.round(cw * 0.35), ih - 2, 1, 1)
    q.fillStyle = '#4fd2e0'
    q.fillRect(Math.round(cw * 0.62), ih - 3, 1, 1)

    return { w: cw, bh: bh, lh: lh, body: body, lid: lid(false), lidOpen: lid(true), inside: inside }
  }

  // Bubble sprites by radius
  var bubbleCache = {}
  function bubbleSprite(r) {
    if (bubbleCache[r]) return bubbleCache[r]
    var s = r * 2 + 1
    var c = newCanvas(s, s)
    var g = c.getContext('2d')
    if (r === 0) {
      g.fillStyle = 'rgba(200, 235, 255, 0.6)'
      g.fillRect(0, 0, 1, 1)
    } else {
      for (var y = 0; y < s; y++) {
        for (var x = 0; x < s; x++) {
          var d = Math.sqrt((x - r) * (x - r) + (y - r) * (y - r))
          if (Math.abs(d - r) < 0.55) {
            g.fillStyle = 'rgba(180, 225, 255, 0.55)'
            g.fillRect(x, y, 1, 1)
          }
        }
      }
      g.fillStyle = 'rgba(240, 252, 255, 0.85)'
      g.fillRect(Math.round(r * 0.55), Math.round(r * 0.55), 1, 1)
    }
    bubbleCache[r] = c
    return c
  }

  // ---------- species ----------
  var KINDS = {
    stripe: { a: 'stripe', b: 'stripe2', speed: 9, style: 'wander', colors: { o: '#e8894a', w: '#f3e6d0', k: '#1a1a22', t: '#c06a35' } },
    sunny: { a: 'stripe', b: 'stripe2', speed: 9, style: 'wander', colors: { o: '#d9b54a', w: '#2b3a4a', k: '#1a1a22', t: '#b08f35' } },
    neon: { a: 'neon', b: 'neon2', speed: 12, style: 'school', colors: { b: '#3f7fb8', c: '#6fe0e6', k: '#e8f4ff', t: '#2f5f8e' } },
    disc: { a: 'disc', b: 'disc2', speed: 6, style: 'wander', colors: { p: '#9a86d6', l: '#c9bdf0', k: '#1a1a22', t: '#7a68b4' } },
    angel: { a: 'angel', b: 'angel2', speed: 4, style: 'glide', colors: { s: '#c9d6e0', b: '#2a3342', k: '#10161c', t: '#9fb0be' } },
    puffer: { a: 'puffer', b: 'puffer2', speed: 4.5, style: 'puffer', colors: { p: '#b8a25a', d: '#6b5a2a', c: '#e8dfc0', k: '#121212', m: '#8a6a3a', t: '#9a8448', x: '#e8dfc0' } },
    needle: { a: 'needle', b: 'needle2', speed: 8, style: 'dart', colors: { n: '#a9c3cf', l: '#dfeaf0', k: '#0e1418', b: '#7f99a6', t: '#7f99a6' } },
    wrasse: { a: 'wrasse', b: 'wrasse2', speed: 10, style: 'wave', colors: { g: '#3fae94', d: '#2a7d72', p: '#e07aa0', k: '#10161c', t: '#e07aa0' } },
    goby: { a: 'goby', b: 'goby2', speed: 10, style: 'shy', colors: { h: '#cdb88c', s: '#8f7a55', k: '#111111', t: '#a8946c' } }
  }
  for (var kn in KINDS) {
    var sz = spriteSize(KINDS[kn].a)
    KINDS[kn].w = sz.w
    KINDS[kn].h = sz.h
  }

  var JELLY_COLORS = { p: '#d89ad8', h: '#f6d4f2' }
  var SEAHORSE_COLORS = { a: '#e0a24e', k: '#20140a', f: '#f2c98a' }
  var CRAB_COLORS = { r: '#c9543f', k: '#1b0f0c' }
  var STAR_COLORS = { s: '#d0745a' }
  var SHELL_COLORS = { w: '#e6d8c0', v: '#b9a68a' }
  var OCTO_PALETTES = [
    ['#b0503f', '#d98a6c'],
    ['#9c4a72', '#c97ca0'],
    ['#a8683a', '#d49a62']
  ]

  // ---------- world ----------
  var W = 0
  var H = 0
  var floorY = 0
  var bg = null
  var t = 0
  var fish = []
  var school = null
  var bubbles = []
  var pellets = []
  var weeds = []
  var jelly = null
  var seahorse = null
  var crab = null
  var octo = null
  var bubbleVents = []
  var orcaFrames = null
  var turtleFrames = null
  var chestArt = null
  // The chest starts open and the orca and turtle start mid-pass, so opening the panel greets you.
  var chest = { x: 0, open: 1, target: 1, timer: 4 }
  var orca = { active: true, x: null, y: 0, dir: 1, timer: 0, phase: 0, L: 0 }
  var turtle = { active: true, x: null, y: 0, dir: -1, timer: 0, phase: 0, w: 0 }

  function rand(a, b) { return a + Math.random() * (b - a) }
  function irand(a, b) { return Math.floor(rand(a, b + 1)) }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v }

  // Deterministic random for the scenery so a resize does not reshuffle it.
  function seeded(seed) {
    var s = seed >>> 0
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 4294967296
    }
  }

  function buildBackground() {
    bg = newCanvas(W, H)
    var g = bg.getContext('2d')
    var r = seeded(7)

    // water: banded gradient with checker dithering between bands
    var bandH = floorY / WATER.length
    for (var y = 0; y < floorY; y++) {
      var f = y / bandH
      var i = Math.min(WATER.length - 1, Math.floor(f))
      var frac = f - i
      for (var x = 0; x < W; x++) {
        var useNext = frac > 0.7 && i + 1 < WATER.length && (x + y) % 2 === 0
        g.fillStyle = WATER[useNext ? i + 1 : i]
        g.fillRect(x, y, 1, 1)
      }
    }

    // far rocks
    for (var k = 0; k < Math.max(2, Math.round(W / 40)); k++) {
      var cx = Math.floor(r() * W)
      var rw = 8 + Math.floor(r() * 14)
      var rh = 5 + Math.floor(r() * 8)
      for (var yy = 0; yy < rh; yy++) {
        var half = Math.round(rw * Math.sqrt(1 - Math.pow(yy / rh, 2)))
        g.fillStyle = ROCK[Math.min(2, Math.floor((rh - yy) / (rh / 3)))]
        g.fillRect(cx - half, floorY - yy, half * 2, 1)
      }
    }

    // sand
    for (var sy = floorY; sy < H; sy++) {
      var si = Math.min(SAND.length - 1, Math.floor((sy - floorY) / 3))
      for (var sx = 0; sx < W; sx++) {
        var c = SAND[si]
        var n = r()
        if (n < 0.08 && si > 0) c = SAND[si - 1]
        else if (n > 0.95 && si + 1 < SAND.length) c = SAND[si + 1]
        g.fillStyle = c
        g.fillRect(sx, sy, 1, 1)
      }
    }
    g.fillStyle = '#6b604e'
    for (var tx = 0; tx < W; tx++) {
      if (Math.sin(tx * 0.35) > 0.2) g.fillRect(tx, floorY, 1, 1)
    }

    var pebbleColors = ['#7a6e5a', '#3a3a3a', '#8a7f6a', '#5e6a72']
    for (var p = 0; p < W / 5; p++) {
      g.fillStyle = pebbleColors[Math.floor(r() * pebbleColors.length)]
      var px = Math.floor(r() * W)
      var py = floorY + 2 + Math.floor(r() * Math.max(1, H - floorY - 3))
      g.fillRect(px, py, r() < 0.3 ? 2 : 1, 1)
    }

    g.drawImage(sprite('star', STAR_COLORS, false), Math.floor(W * 0.08), floorY + 3)
    g.drawImage(sprite('shell', SHELL_COLORS, false), Math.floor(W * 0.22), floorY + 5)
    if (W > 90) g.drawImage(sprite('shell', SHELL_COLORS, true), Math.floor(W * 0.93), floorY + 6)
  }

  function makeFish(kindName) {
    var k = KINDS[kindName]
    var f = {
      kind: k,
      x: rand(5, Math.max(6, W - k.w - 5)),
      y: rand(6, Math.max(7, floorY - k.h - 6)),
      vx: 0,
      vy: 0,
      dir: Math.random() < 0.5 ? -1 : 1,
      tx: 0,
      ty: 0,
      phase: rand(0, 10),
      wait: 0,
      boost: 0,
      puff: 0,
      puffIn: rand(4, 12),
      ox: 0,
      oy: 0
    }
    pickTarget(f)
    if (k.style === 'shy') { f.x = f.tx; f.y = f.ty }
    return f
  }

  function nearestWeedX() {
    if (!weeds.length) return W / 2
    return weeds[irand(0, weeds.length - 1)].x
  }

  function pickTarget(f) {
    var s = f.kind.style
    var maxX = Math.max(5, W - f.kind.w - 2)
    var maxY = Math.max(6, floorY - f.kind.h - 2)
    if (s === 'shy') {
      f.tx = clamp(nearestWeedX() + rand(-4, 3), 1, maxX)
      f.ty = clamp(floorY - f.kind.h - rand(1, 7), 4, maxY)
      f.wait = rand(2, 6)
      return
    }
    f.tx = rand(3, maxX)
    if (s === 'glide') f.ty = rand(floorY * 0.2, floorY * 0.7)
    else f.ty = rand(5, maxY)
    f.ty = clamp(f.ty, 4, maxY)
    f.wait = s === 'dart' ? rand(1, 3) : rand(0, 1.5)
    if (s === 'dart') f.boost = 2.5
  }

  function rosterFor(area) {
    var list = ['stripe', 'disc', 'angel', 'puffer', 'needle', 'wrasse', 'goby']
    if (area > 9000) list.push('stripe', 'sunny')
    if (area > 15000) list.push('goby', 'disc', 'wrasse')
    return list
  }

  function makeSchool(n) {
    var leader = { x: rand(10, W - 20), y: rand(10, floorY * 0.6), vx: 0, vy: 0, dir: 1, tx: 0, ty: 0, wait: 0, kind: { w: 7, h: 3, style: 'wander', speed: 9 } }
    pickTarget(leader)
    var members = []
    for (var i = 0; i < n; i++) {
      var m = makeFish('neon')
      // loose staggered formation trailing the leader
      m.ox = -Math.floor(i / 2) * 9 - (i % 2) * 4 + rand(-1, 1)
      m.oy = (i % 2 ? 4 : -4) + rand(-1.5, 1.5)
      m.x = leader.x + m.ox
      m.y = leader.y + m.oy
      members.push(m)
    }
    return { leader: leader, members: members }
  }

  function layout() {
    var cw = wrap.clientWidth
    var ch = wrap.clientHeight
    if (cw < 4 || ch < 4) { W = 0; H = 0; return }
    var dpr = window.devicePixelRatio || 1
    var artPx = Math.max(3, Math.round(cw / 140)) // wider panel, slightly larger pixels
    var devPx = Math.max(2, Math.round(artPx * dpr))
    var cssPx = devPx / dpr
    var nw = Math.ceil(cw / cssPx)
    var nh = Math.ceil(ch / cssPx)
    if (nw === W && nh === H) return
    var oldW = W
    var oldH = H
    W = nw
    H = nh
    canvas.width = W
    canvas.height = H
    canvas.style.width = W * cssPx + 'px'
    canvas.style.height = H * cssPx + 'px'
    ctx.imageSmoothingEnabled = false
    floorY = H - Math.max(9, Math.min(18, Math.round(H * 0.14)))
    buildBackground()

    var r = seeded(11)
    weeds = []
    var count = Math.max(3, Math.round(W / 18))
    for (var i = 0; i < count; i++) {
      weeds.push({
        x: Math.floor((i + 0.3 + r() * 0.4) * (W / count)),
        h: Math.floor(Math.min(floorY * 0.55, 14 + r() * Math.min(60, floorY * 0.3))),
        phase: r() * 6,
        dark: r() < 0.5
      })
    }
    bubbleVents = [Math.floor(W * 0.3), Math.floor(W * 0.86)]

    // big creatures scale with the panel
    var L = Math.round(W * 0.6)
    if (orca.L !== L) {
      orca.L = L
      orcaFrames = []
      for (var f = 0; f < 6; f++) {
        var o = buildOrca(L, f)
        orcaFrames.push({ r: o, l: flipped(o) })
      }
    }
    var tw = clamp(Math.round(W * 0.2), 18, 36)
    if (turtle.w !== tw) {
      turtle.w = tw
      turtleFrames = []
      for (var tf = 0; tf < 4; tf++) {
        var tu = buildTurtle(tw, tf)
        turtleFrames.push({ r: tu, l: flipped(tu) })
      }
    }
    var cwid = clamp(Math.round(W * 0.27), 24, 48)
    if (!chestArt || chestArt.w !== cwid) chestArt = buildChest(cwid)
    chest.x = Math.floor(W * 0.5 - cwid / 2)

    // fish
    var area = W * floorY
    var roster = rosterFor(area)
    if (!oldW || !oldH) {
      fish = roster.map(makeFish)
      school = makeSchool(clamp(Math.round(W / 16), 4, 8))
    } else {
      while (fish.length < roster.length) fish.push(makeFish(roster[fish.length]))
      if (fish.length > roster.length) fish.length = roster.length
      fish.concat(school.members, [school.leader]).forEach(function (fi) {
        fi.x = clamp(fi.x * (W / oldW), 1, Math.max(2, W - fi.kind.w - 1))
        fi.y = clamp(fi.y * (H / oldH), 4, Math.max(5, floorY - fi.kind.h - 1))
        pickTarget(fi)
      })
    }

    if (!jelly) jelly = { x: W * 0.7, y: floorY * 0.25, phase: 0 }
    jelly.x = clamp(jelly.x, 4, W - 10)
    jelly.y = clamp(jelly.y, 4, floorY * 0.7)
    seahorse = { x: weeds.length > 1 ? weeds[1].x + 3 : W * 0.3, y: floorY - 24, phase: 0 }
    if (!crab) crab = { x: W * 0.15, dir: 1, wait: 0, step: 0 }
    crab.x = clamp(crab.x, 1, W - 10)
    if (!octo) octo = { x: W * 0.8, home: W * 0.8, lift: 0, liftV: 0, pal: 0, next: 1, blend: 0, colorIn: rand(6, 12), moveIn: rand(3, 8), vx: 0 }
    octo.home = Math.round(W * 0.8)
    octo.x = clamp(octo.x, 2, W - 12)

    if (orca.x === null) {
      orca.x = W * 0.12
      orca.y = Math.max(4, floorY * 0.12)
    }
    orca.y = clamp(orca.y, 2, Math.max(3, floorY - L * 0.53 - 20))
    if (turtle.x === null) {
      turtle.x = W * 0.55
      turtle.y = floorY * 0.55
    }
    turtle.y = clamp(turtle.y, 6, Math.max(7, floorY - turtle.w))
    pellets = pellets.filter(function (p) { return p.x < W })
  }

  // ---------- update ----------
  function nearestPellet(x, y) {
    var best = 1e9
    var target = null
    for (var j = 0; j < pellets.length; j++) {
      var p = pellets[j]
      var d = Math.abs(p.x - x) + Math.abs(p.y - y)
      if (d < best) { best = d; target = p }
    }
    return target
  }

  function steer(f, tx, ty, spd, dt) {
    var dx = tx - f.x
    var dy = ty - f.y
    var dist = Math.sqrt(dx * dx + dy * dy)
    if (dist > 0.01) {
      var ax = (dx / dist) * spd
      var ay = (dy / dist) * spd * 0.6
      var k = Math.min(1, dt * 2)
      f.vx += (ax - f.vx) * k
      f.vy += (ay - f.vy) * k
    }
    return dist
  }

  function moveFish(f, dt) {
    var k = f.kind
    var s = k.style
    var spd = k.speed
    var target = pellets.length && s !== 'school' ? nearestPellet(f.x, f.y) : null
    var tx, ty
    if (s === 'school') {
      var L = school.leader
      tx = L.x + f.ox * L.dir
      ty = L.y + f.oy
      spd *= 1.4
      target = pellets.length ? nearestPellet(f.x, f.y) : null
      if (target && Math.abs(target.x - f.x) + Math.abs(target.y - f.y) > 10) target = null
    } else if (target) {
      tx = target.x - (f.dir > 0 ? k.w - 1 : 0)
      ty = target.y - Math.floor(k.h / 2)
      spd *= 1.8
    } else {
      tx = f.tx
      ty = f.ty
    }
    if (s === 'dart') {
      spd *= 1 + f.boost
      f.boost = Math.max(0, f.boost - dt * 1.6)
    }
    if (s === 'puffer') {
      f.puffIn -= dt
      if (f.puff > 0) {
        f.puff -= dt
        spd *= 0.25
      } else if (f.puffIn <= 0 || (orca.active && Math.abs(orca.x + orca.L / 2 - f.x) < orca.L * 0.5 && Math.abs(orca.y + orca.L * 0.3 - f.y) < orca.L * 0.3 && Math.random() < dt * 0.5)) {
        f.puff = 2.5
        f.puffIn = rand(12, 25)
      }
    }
    var dist = steer(f, tx, ty, spd, dt)
    if (!target && s !== 'school' && dist < 2) {
      f.wait -= dt
      if (f.wait <= 0) pickTarget(f)
      f.vx *= 0.9
      f.vy *= 0.9
    }
    f.x += f.vx * dt
    var bob = s === 'wave' ? Math.sin(t * 2.5 + f.phase) * 0.25 : s === 'glide' ? Math.sin(t * 0.9 + f.phase) * 0.08 : Math.sin(t * 2 + f.phase) * 0.05
    f.y += f.vy * dt + bob
    f.x = clamp(f.x, 1, Math.max(2, W - k.w - 1))
    f.y = clamp(f.y, 3, Math.max(4, floorY - k.h - 1))
    if (Math.abs(f.vx) > 0.6) f.dir = f.vx > 0 ? 1 : -1

    if (target) {
      var mouthX = f.dir > 0 ? f.x + k.w : f.x
      if (Math.abs(target.x - mouthX) < 3 && Math.abs(target.y - (f.y + k.h / 2)) < 3) {
        pellets.splice(pellets.indexOf(target), 1)
        if (!pellets.length && s !== 'school') pickTarget(f)
      }
    }
    if (s !== 'school' && Math.random() < dt * 0.03) {
      bubbles.push({ x: f.dir > 0 ? f.x + k.w : f.x - 1, y: f.y, r: 0, phase: rand(0, 6) })
    }
  }

  function update(dt) {
    t += dt

    // school leader (invisible) steers the neons
    var L = school.leader
    var food = pellets.length ? nearestPellet(L.x, L.y) : null
    var ld = steer(L, food ? food.x : L.tx, food ? food.y - 1 : L.ty, food ? 14 : 9, dt)
    if (!food && ld < 3) pickTarget(L)
    L.x = clamp(L.x + L.vx * dt, 12, Math.max(13, W - 10))
    L.y = clamp(L.y + L.vy * dt, 8, Math.max(9, floorY - 12))
    if (Math.abs(L.vx) > 0.8) L.dir = L.vx > 0 ? 1 : -1

    for (var i = 0; i < fish.length; i++) moveFish(fish[i], dt)
    for (var m = 0; m < school.members.length; m++) moveFish(school.members[m], dt)

    // pellets sink, settle on the sand, then dissolve
    for (var k = pellets.length - 1; k >= 0; k--) {
      var pe = pellets[k]
      if (pe.y < floorY + 1) {
        pe.y += 5 * dt
        pe.x += Math.sin(t * 3 + pe.phase) * 0.08
      }
      pe.life -= dt
      if (pe.life <= 0) pellets.splice(k, 1)
    }

    // bubbles
    for (var v = 0; v < bubbleVents.length; v++) {
      if (Math.random() < dt * 1.2) {
        bubbles.push({ x: bubbleVents[v] + irand(-1, 1), y: floorY - 1, r: Math.random() < 0.3 ? 1 : 0, phase: rand(0, 6) })
      }
    }
    for (var b = bubbles.length - 1; b >= 0; b--) {
      var bu = bubbles[b]
      bu.y -= (8 + bu.r * 3) * dt
      bu.wx = Math.round(Math.sin(t * 3 + bu.phase) * 1.2)
      if (bu.y < 1) bubbles.splice(b, 1)
    }
    if (bubbles.length > 90) bubbles.splice(0, bubbles.length - 90)

    // jellyfish: pulse up, drift down
    jelly.phase += dt
    var pulse = Math.sin(jelly.phase * 1.6)
    jelly.y += (pulse > 0.6 ? -6 : 1.6) * dt
    jelly.x += Math.sin(jelly.phase * 0.3) * 0.6 * dt
    jelly.y = clamp(jelly.y, 4, floorY * 0.7)
    jelly.x = clamp(jelly.x, 3, W - 10)

    seahorse.phase += dt

    // crab walks a bit, stops, walks back
    if (crab.wait > 0) {
      crab.wait -= dt
    } else {
      crab.x += crab.dir * 4 * dt
      crab.step += dt
      if (crab.x < 1 || crab.x > W - 10 || Math.random() < dt * 0.15) {
        crab.dir *= -1
        crab.x = clamp(crab.x, 1, W - 10)
        crab.wait = rand(1, 4)
      }
    }

    // octopus: mostly sits, sometimes shuffles or hops, slowly shifts colour
    octo.colorIn -= dt
    if (octo.colorIn <= 0 && octo.blend === 0) {
      octo.next = (octo.pal + 1 + irand(0, OCTO_PALETTES.length - 2)) % OCTO_PALETTES.length
      octo.blend = 0.001
    }
    if (octo.blend > 0) {
      octo.blend += dt / 2.5
      if (octo.blend >= 1) { octo.pal = octo.next; octo.blend = 0; octo.colorIn = rand(8, 16) }
    }
    octo.moveIn -= dt
    if (octo.moveIn <= 0) {
      octo.moveIn = rand(5, 12)
      if (Math.random() < 0.4) octo.liftV = 9
      else octo.vx = (octo.home - octo.x > 0 ? 1 : -1) * rand(2, 4) * (Math.random() < 0.3 ? -1 : 1)
    }
    if (octo.vx) {
      octo.x += octo.vx * dt
      octo.vx *= Math.pow(0.4, dt)
      if (Math.abs(octo.vx) < 0.3) octo.vx = 0
      octo.x = clamp(octo.x, 2, W - 12)
    }
    if (octo.liftV || octo.lift > 0) {
      octo.lift += octo.liftV * dt
      octo.liftV -= 12 * dt
      if (octo.lift <= 0) { octo.lift = 0; octo.liftV = 0 }
    }

    // treasure chest: closed a while, lid lifts with bubbles and a glint, closes again
    chest.timer -= dt
    if (chest.timer <= 0) {
      if (chest.target === 0) {
        chest.target = 1
        chest.timer = rand(3.5, 5)
        var n = irand(4, 7)
        for (var cb = 0; cb < n; cb++) {
          bubbles.push({
            x: chest.x + irand(Math.round(chestArt.w * 0.2), Math.round(chestArt.w * 0.8)),
            y: floorY - chestArt.bh - cb * 4,
            r: irand(1, Math.max(1, Math.round(chestArt.w / 14))),
            phase: rand(0, 6)
          })
        }
      } else {
        chest.target = 0
        chest.timer = rand(10, 18)
      }
    }
    chest.open += clamp(chest.target - chest.open, -dt * 1.6, dt * 1.6)

    // orca and turtle: now and then glide slowly across
    passVisitor(orca, dt, (W + orca.L) / 30, orca.L, function () {
      return rand(2, Math.max(3, floorY - orca.L * 0.53 - 20))
    }, [20, 40])
    passVisitor(turtle, dt, (W + turtle.w) / 22, turtle.w, function () {
      return rand(floorY * 0.3, Math.max(floorY * 0.3 + 1, floorY - turtle.w - 4))
    }, [15, 30])
  }

  function passVisitor(v, dt, speed, len, pickY, gap) {
    if (v.active) {
      v.phase += dt
      v.x += v.dir * speed * dt
      if (v.x < -len - 4 || v.x > W + 4) {
        v.active = false
        v.timer = rand(gap[0], gap[1])
      }
    } else {
      v.timer -= dt
      if (v.timer <= 0) {
        v.active = true
        v.dir = Math.random() < 0.5 ? 1 : -1
        v.x = v.dir > 0 ? -len - 2 : W + 2
        v.y = pickY()
      }
    }
  }

  // ---------- draw ----------
  function drawRays() {
    for (var i = 0; i < 3; i++) {
      var base = (W * (0.15 + i * 0.32) + Math.sin(t * 0.15 + i) * 6) | 0
      var alpha = 0.035 + 0.025 * (0.5 + 0.5 * Math.sin(t * 0.5 + i * 2))
      ctx.fillStyle = 'rgba(170, 215, 255,' + alpha.toFixed(3) + ')'
      ctx.beginPath()
      ctx.moveTo(base, 0)
      ctx.lineTo(base + 8 + i * 2, 0)
      ctx.lineTo(base + 8 + i * 2 + floorY * 0.35, floorY)
      ctx.lineTo(base + floorY * 0.35 - 6, floorY)
      ctx.closePath()
      ctx.fill()
    }
  }

  function drawSurface() {
    for (var x = 0; x < W; x++) {
      var s = Math.sin(x * 0.4 + t * 1.5) + Math.sin(x * 0.13 - t * 0.7)
      if (s > 0.9) {
        ctx.fillStyle = 'rgba(190, 230, 255, 0.35)'
        ctx.fillRect(x, 0, 1, 1)
      } else if (s > 0.2) {
        ctx.fillStyle = 'rgba(150, 200, 240, 0.15)'
        ctx.fillRect(x, 1, 1, 1)
      }
    }
  }

  function drawWeed(w) {
    for (var i = 0; i < w.h; i++) {
      var off = Math.round(Math.sin(t * 0.9 + w.phase + i * 0.22) * (i / w.h) * 3.2)
      var x = w.x + off
      var y = floorY - i
      ctx.fillStyle = w.dark ? '#1f5a3c' : '#2f7046'
      ctx.fillRect(x, y, 2, 1)
      if (i % 4 === 2 && i < w.h - 2) {
        ctx.fillStyle = w.dark ? '#2c7350' : '#46905c'
        ctx.fillRect(i % 8 === 2 ? x - 2 : x + 2, y, 2, 1)
      }
    }
  }

  function drawJelly() {
    var x = Math.round(jelly.x)
    var y = Math.round(jelly.y)
    ctx.globalAlpha = 0.85
    ctx.drawImage(sprite('jelly', JELLY_COLORS, false), x, y)
    ctx.fillStyle = 'rgba(230, 170, 230, 0.55)'
    for (var j = 0; j < 4; j++) {
      var tx = x + 1 + j * 2 - (j > 1 ? 1 : 0)
      for (var i = 0; i < 6 + (j % 2) * 2; i++) {
        ctx.fillRect(tx + Math.round(Math.sin(t * 2.5 + j + i * 0.6) * 0.8), y + 5 + i, 1, 1)
      }
    }
    ctx.globalAlpha = 1
  }

  function mixHex(a, b, k) {
    var A = hexRgb(a), B = hexRgb(b)
    var r = function (i) { return Math.round(A[i] + (B[i] - A[i]) * k) }
    return 'rgb(' + r(0) + ',' + r(1) + ',' + r(2) + ')'
  }

  function drawOcto() {
    var k = Math.round(octo.blend * 6) / 6 // a few steps, so few cached sprites
    var p0 = OCTO_PALETTES[octo.pal], p1 = OCTO_PALETTES[octo.next]
    var body = k > 0 ? mixHex(p0[0], p1[0], k) : p0[0]
    var light = k > 0 ? mixHex(p0[1], p1[1], k) : p0[1]
    var x = Math.round(octo.x)
    var y = Math.round(floorY - 12 - octo.lift)
    var wig = octo.vx || octo.lift ? 2.2 : 0.8
    ctx.fillStyle = body
    var starts = [0, 2, 3, 5, 6, 8]
    for (var j = 0; j < starts.length; j++) {
      var side = starts[j] < 4 ? -1 : 1
      var len = 5 + (j % 2)
      for (var i = 0; i < len; i++) {
        var curl = side * Math.pow(i / len, 2) * 3
        var wave = Math.sin(t * 2 + j * 1.3 + i * 0.7) * (i / len) * wig
        var ty = Math.min(y + 7 + i, floorY + 1)
        ctx.fillRect(x + starts[j] + Math.round(curl + wave), ty, 1, 1)
      }
    }
    ctx.drawImage(sprite('octoHead', { o: body, O: light, e: '#f0e6d8', k: '#151010' }, false), x, y)
  }

  function drawChest() {
    var a = chestArt
    var x = chest.x
    var bodyY = floorY + 2 - a.bh // sits a little into the sand
    var lift = Math.round(chest.open * a.lh * 0.9)
    if (lift > 0) {
      // the lid swings back: its lower edge stays behind the coin heap
      var lidLift = Math.round(chest.open * a.inside.height * 0.75)
      ctx.drawImage(a.lidOpen, x, bodyY - a.lh + 1 - lidLift)
      ctx.drawImage(a.inside, x, bodyY - a.inside.height + 1)
      if (chest.open > 0.9 && Math.sin(t * 4) > 0.2) {
        var arm = Math.max(1, Math.round(a.w / 14))
        var gx = x + Math.round(a.w * (0.45 + Math.sin(t * 0.6) * 0.18))
        var gy = bodyY - Math.round(a.inside.height * 0.7)
        ctx.fillStyle = 'rgba(255, 244, 200, 0.55)'
        ctx.fillRect(gx - arm, gy, arm * 2 + 1, 1)
        ctx.fillRect(gx, gy - arm, 1, arm * 2 + 1)
        ctx.fillStyle = 'rgba(255, 252, 230, 0.95)'
        ctx.fillRect(gx, gy, 1, 1)
      }
    } else {
      ctx.drawImage(a.lid, x, bodyY - a.lh)
    }
    ctx.drawImage(a.body, x, bodyY)
  }

  function drawFish(f) {
    var k = f.kind
    var swim = Math.floor((t * (4 + Math.abs(f.vx) * 0.4) + f.phase) % 2)
    if (k.style === 'puffer' && f.puff > 0) {
      var big = spriteSize('puffed')
      ctx.drawImage(sprite('puffed', k.colors, f.dir < 0), Math.round(f.x - (big.w - k.w) / 2), Math.round(f.y - (big.h - k.h) / 2))
      return
    }
    ctx.drawImage(sprite(swim ? k.b : k.a, k.colors, f.dir < 0), Math.round(f.x), Math.round(f.y))
  }

  function draw() {
    ctx.drawImage(bg, 0, 0)
    drawRays()
    drawSurface()

    for (var i = 0; i < weeds.length; i += 2) drawWeed(weeds[i])

    // the orca passes behind everything that lives in the tank
    if (orca.active) {
      var of = orcaFrames[Math.floor(orca.phase * 2.2) % orcaFrames.length]
      ctx.drawImage(orca.dir > 0 ? of.r : of.l, Math.round(orca.x), Math.round(orca.y + Math.sin(orca.phase * 0.7) * 1.5))
    }
    if (turtle.active) {
      var tf = turtleFrames[Math.floor(turtle.phase * 2.4) % turtleFrames.length]
      ctx.drawImage(turtle.dir > 0 ? tf.r : tf.l, Math.round(turtle.x), Math.round(turtle.y + Math.sin(turtle.phase * 0.9) * 1.2))
    }

    var sy = Math.round(seahorse.y + Math.sin(seahorse.phase * 1.1) * 2)
    ctx.drawImage(sprite('seahorse', SEAHORSE_COLORS, false), Math.round(seahorse.x), sy)

    drawJelly()

    ctx.fillStyle = '#c99a5b'
    for (var p = 0; p < pellets.length; p++) {
      ctx.globalAlpha = Math.min(1, pellets[p].life / 2)
      ctx.fillRect(Math.round(pellets[p].x), Math.round(pellets[p].y), 1, 1)
    }
    ctx.globalAlpha = 1

    drawOcto()
    drawChest()

    for (var f = 0; f < fish.length; f++) drawFish(fish[f])
    for (var m = 0; m < school.members.length; m++) drawFish(school.members[m])

    var walking = crab.wait <= 0 && Math.floor(crab.step * 6) % 2 === 1
    ctx.drawImage(sprite(walking ? 'crab2' : 'crab', CRAB_COLORS, false), Math.round(crab.x), floorY - 3)

    // front weeds: the shy gobies hide behind these
    for (var j = 1; j < weeds.length; j += 2) drawWeed(weeds[j])

    for (var b = 0; b < bubbles.length; b++) {
      var bu = bubbles[b]
      ctx.drawImage(bubbleSprite(bu.r), Math.round(bu.x + (bu.wx || 0)) - bu.r, Math.round(bu.y) - bu.r)
    }
  }

  // ---------- loop: ~18 fps, stops when the panel or window is hidden ----------
  var timer = null
  var last = 0
  var onScreen = true

  function shouldRun() {
    return !document.hidden && onScreen && W > 0 && H > 0
  }

  function loop() {
    timer = null
    if (!shouldRun()) return
    var now = performance.now()
    var dt = Math.min(0.2, (now - last) / 1000)
    last = now
    update(dt)
    draw()
    timer = setTimeout(loop, FRAME_MS)
  }

  function start() {
    if (timer !== null || !shouldRun()) return
    last = performance.now()
    timer = setTimeout(loop, 0)
  }

  function stop() {
    if (timer !== null) { clearTimeout(timer); timer = null }
  }

  function refreshRunning() {
    if (shouldRun()) start()
    else stop()
  }

  document.addEventListener('visibilitychange', refreshRunning)
  window.addEventListener('pagehide', stop)
  window.addEventListener('pageshow', refreshRunning)

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      onScreen = entries[entries.length - 1].isIntersecting
      refreshRunning()
    }).observe(canvas)
  }

  function onResize() {
    layout()
    if (W > 0 && H > 0) draw()
    refreshRunning()
  }
  if ('ResizeObserver' in window) new ResizeObserver(onResize).observe(wrap)
  else window.addEventListener('resize', onResize)

  // ---------- feeding ----------
  canvas.addEventListener('pointerdown', function (e) {
    if (!W) return
    var rect = canvas.getBoundingClientRect()
    var x = ((e.clientX - rect.left) / rect.width) * W
    var y = ((e.clientY - rect.top) / rect.height) * H
    if (y >= floorY) y = 4
    var n = irand(3, 5)
    for (var i = 0; i < n && pellets.length < 24; i++) {
      pellets.push({ x: clamp(x + rand(-4, 4), 1, W - 2), y: Math.max(1, Math.min(y, floorY - 2) + rand(-2, 1)), phase: rand(0, 6), life: 14 })
    }
  })

  onResize()
})()
