const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
const retry = document.querySelector('button')
const surface = 240, bottom = 1210, hookSpeed = 440
const points = { normal: 10, golden: 50 }
const shark = { depth: [440, 1080], speed: [140, 210], pause: [.4, 2] }
const lanes = [
  ['small', 410, 105, 244, 95, 13, 78],
  ['orange', 570, -135, 246, 107, 14, 81],
  ['pink', 730, 150, 328, 124, 10, 86],
  ['golden', 890, -180, 306, 110, 14, 107],
  ['shark', 0, 0, 332, 136, 14, 110],
  ['tuna', 1160, 125, 354, 118, 10, 84]
]
const images = {}, sounds = {}
const names = ['background', 'player', 'player-surprised', 'hook', 'splash', 'shark-attack', 'coral']
for (const [kind] of lanes) {
  const prefix = kind === 'shark' ? kind : 'fish-' + kind
  names.push(prefix + '-body', prefix + '-tail')
}
for (const name of names) {
  images[name] = new Image()
  images[name].src = 'assets/images/' + name + '.webp'
}
for (const name of ['catch', 'score', 'golden', 'splash', 'shark', 'game-over']) {
  sounds[name] = new Audio('assets/sounds/' + name + '.wav')
}
let soundEnabled = false
let audio, pointer, fish, caught, score, depth, time, attack, splash, awards, pulse

function play(name) {
  if (!soundEnabled) return
  const sound = sounds[name]
  sound.currentTime = 0
  sound.play().catch(() => {})
}

let reel, nextTick = 0

function stopReel() {
  if (reel) reel.disconnect()
  reel = null
  nextTick = 0
}

function tickReel(descending) {
  if (document.hidden || audio?.state !== 'running') return
  const now = audio.currentTime
  if (now < nextTick) return
  try {
    const tone = audio.createOscillator()
    reel = audio.createGain()
    tone.type = descending ? 'sine' : 'triangle'
    tone.frequency.value = descending ? 1250 : caught ? 480 : 780
    reel.gain.value = descending ? .025 : caught ? .12 : .075
    reel.gain.exponentialRampToValueAtTime(.001, now + .035)
    tone.connect(reel).connect(audio.destination)
    tone.start()
    tone.stop(now + .035)
    nextTick = now + (descending ? .09 : .065)
  } catch {
    stopReel()
  }
}

function randomBetween([min, max]) {
  return min + Math.random() * (max - min)
}

function scheduleShark(f, delay) {
  f.lane = randomBetween(shark.depth)
  f.speed = randomBetween(shark.speed) * (Math.random() < .5 ? -1 : 1)
  f.position = f.speed > 0 ? -160 : 880
  f.start = time + delay
}

function reset() {
  stopReel()
  pointer = caught = attack = null
  score = time = pulse = 0
  depth = surface
  splash = -1
  awards = []
  retry.hidden = true
  fish = lanes.map(([kind, lane, speed, x, y, tx, ty], i) => ({
    kind, lane, speed, x, y, tx, ty, position: [110, 660, -90, 880, 0, 30][i],
    prefix: kind === 'shark' ? kind : 'fish-' + kind
  }))
  scheduleShark(fish.find(f => f.kind === 'shark'), 0)
}
retry.onclick = reset
reset()

function resize() {
  const scale = canvas.clientWidth * devicePixelRatio / 720
  canvas.width = Math.round(720 * scale)
  canvas.height = Math.round(1280 * scale)
  ctx.scale(canvas.width / 720, canvas.height / 1280)
}
window.addEventListener('resize', resize)
resize()

canvas.parentElement.oncontextmenu = event => event.preventDefault()
canvas.onpointerdown = event => {
  if (attack || pointer !== null) return
  soundEnabled = true
  if (!audio && window.AudioContext) {
    try {
      audio = new AudioContext()
      for (const sound of Object.values(sounds)) audio.createMediaElementSource(sound).connect(audio.destination)
    } catch {
      audio = null
    }
  }
  audio?.resume().catch(() => {})
  pointer = event.pointerId
  canvas.setPointerCapture(pointer)
}
function release(event) {
  if (event.pointerId === pointer) pointer = null
}
canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = release
canvas.onpointermove = event => {
  const rect = canvas.getBoundingClientRect()
  if (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom) release(event)
}
window.onblur = document.onvisibilitychange = () => {
  pointer = null
  stopReel()
}

function update(dt) {
  time += dt
  pulse = Math.max(0, pulse - dt)
  awards = awards.filter(a => time - a.start < .55)
  if (attack) {
    attack.elapsed += dt
    if (attack.elapsed >= .7 && !attack.bit) {
      attack.bit = true
      splash = time
      play('splash')
    }
    if (attack.elapsed >= 1.5 && retry.hidden) {
      retry.hidden = false
      play('game-over')
    }
    return
  }
  const previousDepth = depth
  depth = Math.max(surface, Math.min(bottom, depth + (pointer === null ? -1 : 1) * hookSpeed * dt))
  for (const f of fish) {
    if (f === caught || time < f.start) continue
    f.position += f.speed * dt
    if (f.kind === 'shark' && (f.position < -160 || f.position > 880)) {
      scheduleShark(f, randomBetween(shark.pause))
      continue
    }
    if (f.position < -160) f.position = 880
    if (f.position > 880) f.position = -160
    f.height = f.lane + 16 * Math.sin(time * 2 + f.lane)
    if (Math.abs(f.position - 465) > 68 || Math.abs(f.height - depth) > 48) continue
    if (f.kind === 'shark') {
      attack = { elapsed: 0, bit: false }
      stopReel()
      pointer = null
      play('shark')
      return
    }
    if (!caught) {
      caught = f
      play('catch')
    }
  }
  if (caught && depth === surface) {
    const golden = caught.kind === 'golden'
    const value = golden ? points.golden : points.normal
    score += value
    awards.push({ value, start: time })
    pulse = .35
    splash = time
    play('splash')
    play(golden ? 'golden' : 'score')
    caught.position = caught.speed > 0 ? -160 : 880
    caught = null
  }
  if (depth === previousDepth || depth === surface || depth === bottom) stopReel()
  else tickReel(depth > previousDepth)
}

function drawFish(f) {
  ctx.save()
  ctx.translate(f === caught ? 465 : f.position, f === caught ? depth : f.height)
  const scale = f.kind === 'shark' ? .57 : .42
  ctx.scale(f.speed > 0 ? -scale : scale, scale)
  if (f.kind === 'golden') {
    ctx.shadowColor = '#ffef46'
    ctx.shadowBlur = 24 + 10 * Math.sin(time * 6)
  }
  ctx.translate(-f.x / 2, -f.y)
  ctx.save()
  ctx.translate(f.x, f.y)
  ctx.rotate(.22 * Math.sin(time * 8 + f.lane))
  ctx.drawImage(images[f.prefix + '-tail'], -f.tx, -f.ty)
  ctx.restore()
  ctx.drawImage(images[f.prefix + '-body'], 0, 0)
  ctx.restore()
}

function label(text, x, y, size) {
  ctx.font = 'bold ' + size + 'px sans-serif'
  ctx.textAlign = 'center'
  ctx.lineWidth = 8
  ctx.strokeStyle = '#103653'
  ctx.strokeText(text, x, y)
  ctx.fillStyle = 'white'
  ctx.fillText(text, x, y)
}

function draw() {
  ctx.drawImage(images.background, 0, 0)
  ctx.drawImage(images.coral, 0, 1095, 285, 185)
  for (let i = 0; i < 12; i++) {
    ctx.beginPath()
    ctx.arc(30 + i * 59, 1250 - (time * 65 + i * 173) % 970, 4 + i % 5, 0, Math.PI * 2)
    ctx.strokeStyle = '#ffffff88'
    ctx.lineWidth = 2
    ctx.stroke()
  }
  for (const f of fish) {
    if (f.kind !== 'shark' || (!attack && time >= f.start)) drawFish(f)
  }
  const angle = .045 * Math.sin(time * 2)
  if (!attack || !attack.bit) {
    ctx.save()
    ctx.translate(330, surface)
    ctx.rotate(angle)
    ctx.scale(.68, .68)
    ctx.drawImage(images[attack ? 'player-surprised' : 'player'], -166, -290)
    ctx.restore()
  }
  if (!attack) {
    ctx.beginPath()
    ctx.moveTo(330 + .68 * (199 * Math.cos(angle) + 208 * Math.sin(angle)),
      surface + .68 * (199 * Math.sin(angle) - 208 * Math.cos(angle)))
    ctx.lineTo(465, depth - 34)
    ctx.strokeStyle = '#193a56'
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.drawImage(images.hook, 439, depth - 44, 40, 71)
  } else {
    const progress = Math.min(1, attack.elapsed / .7)
    const y = depth + (160 - depth) * progress + 110 * Math.max(0, attack.elapsed - .7)
    ctx.drawImage(images['shark-attack'], 330 - 230, y - 210, 460, 420)
  }
  const age = time - splash
  if (age < .6) {
    ctx.globalAlpha = 1 - age / .6
    const width = 240 + age * 500
    ctx.drawImage(images.splash, (attack ? 330 : 465) - width / 2, surface - width * .5, width, width * .64)
    ctx.globalAlpha = 1
  }
  label(score, 105, 95, 56 + 40 * pulse)
  for (const award of awards) {
    const t = (time - award.start) / .55
    label('+' + award.value, 465 - 360 * t, 240 - 145 * t - 90 * Math.sin(t * Math.PI), 54 - 24 * t)
  }
  if (!retry.hidden) {
    ctx.fillStyle = '#01274499'
    ctx.fillRect(0, 0, 720, 1280)
    label('ゲームオーバー', 360, 500, 64)
    label(score + ' てん', 360, 610, 58)
  }
}

let previous
function frame(now) {
  update(previous === undefined ? 0 : Math.min(.05, (now - previous) / 1000))
  previous = now
  draw()
  requestAnimationFrame(frame)
}
Promise.all(Object.values(images).map(image => image.decode())).then(() => requestAnimationFrame(frame))
