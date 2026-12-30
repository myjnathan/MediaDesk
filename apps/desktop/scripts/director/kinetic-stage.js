/** Offline camera and articulated models for the remote robotics sequence. */
const { sin, cos, PI } = Math
const tau = PI * 2
const ease = u => u * u * (3 - 2 * u)
const clamp = u => Math.max(0, Math.min(u, 1))

/**
 * @param u Normalized time, including any phase offset.
 * @returns Local joint angles in radians, independent of the camera.
 */
export function pose(u) {
  const t = u * tau
  const shoulder = .06 + .24 * cos(t + .35)
  const reach = -1.44 + .34 * sin(t + .25)
  return { shoulder, elbow: reach - shoulder, wrist: -2.95 + .25 * cos(t * 2) - reach,
    swivel: .21 * sin(t * 1.3), jaw: .14 + .18 * (1 + cos(t * 2.3)) }
}

/**
 * @param film Fixed scene selection, camera controls and title strings.
 * @returns An asynchronous frame sampler that encodes the finished canvas.
 */
export async function createFilm({ shots, hybrid }) {
  const T = await import('three')
  const { RoundedBoxGeometry } = await import('/rounded.js')
  const W = 576, H = 1024
  function canvas(w, h) {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c.getContext('2d')
  }
  const out = canvas(W, H)
  const gl = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  gl.setSize(W, H)
  const camera = new T.PerspectiveCamera(48, W / H, .1, 70)
  const accent = hybrid ? '#88baff' : '#59f8e0'
  const amber = hybrid ? '#ff9477' : '#ffb357'
  const vec = (...v) => new T.Vector3(...v)
  const flat = color => new T.MeshBasicMaterial({ color })
  const paint = (color, specular, shininess = 42) => new T.MeshPhongMaterial({ color, specular, shininess })
  const ceramic = paint(0xd4e6ee, 0x718390)
  const metal = paint(0x27384b, 0xadc9ff, 19)
  const rubber = paint(0x0a1521, 0x253949, 32)
  const steel = paint(0x6f8ca2, 0xd7faff, 58)
  const copper = paint(0xdc5722, 0xffbd5b)
  const cyan = flat(accent), gold = flat(amber), white = flat(0xeaffff)
  const blue = flat(hybrid ? 0x3d6bea : 0x198492)
  const texture = ctx => {
    const map = new T.CanvasTexture(ctx.canvas)
    map.colorSpace = T.SRGBColorSpace
    return map
  }
  const halo = canvas(128, 128)
  const gradient = halo.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [r, alpha] of [[0, 1], [.09, .6], [.25, .21], [.6, .055], [1, 0]])
    gradient.addColorStop(r, 'rgba(255,255,255,' + alpha + ')')
  halo.fillStyle = gradient
  halo.fillRect(0, 0, 128, 128)
  const glowMap = texture(halo)
  function add(parent, obj, x = 0, y = 0, z = 0) {
    parent.add(obj)
    obj.position.set(x, y, z)
    return obj
  }
  const group = (p, ...xyz) => add(p, new T.Group(), ...xyz)
  const mesh = (p, geo, mat, ...xyz) => add(p, new T.Mesh(geo, mat), ...xyz)
  function box(p, m, w, h, d, x, y, z, r = 0) {
    const geo = r ? new RoundedBoxGeometry(w,h,d,2,r) : new T.BoxGeometry(w,h,d)
    return mesh(p, geo, m, x,y,z)
  }
  const drum = (p, m, r, h, x,y,z, top = r) =>
    mesh(p, new T.CylinderGeometry(top,r,h,48), m, x,y,z)
  const ball = (p, m, r, ...xyz) => mesh(p, new T.SphereGeometry(r,24,16), m, ...xyz)
  function rim(p, m, r, d, x,y,z, length = tau) {
    const ring = mesh(p, new T.TorusGeometry(r,d,8,96,length), m, x,y,z)
    ring.rotation.x = -PI / 2
    return ring
  }
  function glow(p, m, size, ...xyz) {
    const light = new T.SpriteMaterial({ map: glowMap, color: m.color, blending: T.AdditiveBlending,
      transparent: true, depthWrite: false })
    const spot = add(p, new T.Sprite(light), ...xyz)
    spot.scale.set(size, size, 1)
    return spot
  }
  function curve(p, m, points, radius) {
    const path = new T.CatmullRomCurve3(points.map(a => vec(...a)))
    mesh(p, new T.TubeGeometry(path,48,radius,8,false), m)
    return path
  }
  function joint(p, size) {
    const casing = group(p)
    casing.scale.setScalar(size)
    casing.rotation.x = PI / 2
    drum(casing, rubber, .36,.7)
    for (const sign of [-1,1]) {
      const cap = group(casing)
      if (sign < 0) cap.rotation.x = PI
      drum(cap, steel,.351,.08,0,.3,0)
      drum(cap, ceramic,.345,.079,0,.37,0,.312)
      drum(cap, metal,.255,.025,0,.414,0)
      rim(cap, cyan,.202,.012,0,.43,0)
      drum(cap, rubber,.163,.035,0,.43,0,.14)
      drum(cap, steel,.068,.024,0,.452,0)
      for (let j = 0; j < 6; j++)
        drum(cap, rubber,.017,.012,.284*cos(j*PI/3),.41,.284*sin(j*PI/3))
    }
  }
  function link(p, length, width) {
    box(p,metal,width*.86,length,.37,0,length/2,0,.1)
    box(p,ceramic,width,length-.38,.5,0,length/2,0,.135)
    box(p,rubber,width*.44,length-.67,.025,0,length/2,.25,.012)
    box(p,cyan,.022,length-.86,.016,-.03,length/2,.269)
    for (let k = 0; k < 3; k++)
      box(p,steel,.05,.024,.018,.036,length/2-.14+.066*k,.27)
    for (const side of [-1,1]) {
      const dx = side*(width/2+.048)
      drum(p,steel,.042,length-.25,dx,length/2,0)
      drum(p,metal,.075,length*.38,dx,length*.39,0)
      drum(p,copper,.077,.065,dx,length*.58,0)
    }
    curve(p,rubber,[[0,.1,-.19],[.27,.38,-.33],[.28,length-.36,-.32],[0,length-.06,-.18]],.046)
  }
  function robot(parent, x, y, scale, mirrored = false, tracker) {
    const base = group(parent,x,y,0)
    const shadow = new T.MeshBasicMaterial({map:glowMap,color:0x010915,transparent:true,opacity:.97,depthWrite:false})
    mesh(base,new T.PlaneGeometry(2.6,2.6),shadow,0,.002,0).rotation.x=-PI/2
    base.scale.set(scale,scale,scale)
    if (mirrored) base.rotation.y = PI
    drum(base,rubber,.66,.18,0,.09,0)
    drum(base,steel,.61,.16,0,.22,0,.49)
    drum(base,cyan,.49,.035,0,.31,0)
    drum(base,ceramic,.49,.48,0,.56,0,.36)
    drum(base,metal,.365,.15,0,.855,0)
    const tower = group(base,0,1.045,0)
    const shoulder = group(tower)
    joint(shoulder,1.09)
    link(shoulder,1.83,.59)
    const elbow = group(shoulder,0,1.83,0)
    joint(elbow,.95)
    link(elbow,1.72,.48)
    const wrist = group(elbow,0,1.72,0)
    joint(wrist,.75)
    drum(wrist,ceramic,.24,.47,0,.39,0,.19)
    drum(wrist,metal,.208,.23,0,.695,0,.146)
    drum(wrist,gold,.176,.052,0,.765,0)
    drum(wrist,steel,.064,.687,0,1.126,0)
    drum(wrist,rubber,.097,.14,0,1.44,0,.07)
    const fingers = [-1,1].map(side => {
      const f = group(wrist,side*.034,1.485,0)
      box(f,steel,.055,.28,.075,0,.14,0,.019)
      box(f,ceramic,.04,.117,.063,-side*.026,.311,0,.015).rotation.z = side*.48
      return f
    })
    glow(wrist,gold,.6,0,1.72,0)
    return u => {
      const a = pose(u)
      tower.rotation.y = a.swivel
      shoulder.rotation.z = a.shoulder
      elbow.rotation.z = a.elbow
      wrist.rotation.z = a.wrist
      fingers[0].rotation.z = a.jaw
      fingers[1].rotation.z = -a.jaw
      if (tracker) wrist.localToWorld(tracker.set(0,1.78,0))
    }
  }
  function dial(scene, y, r) {
    const platform = group(scene,0,y,0)
    drum(platform,rubber,r,.24,0,-.16,0)
    drum(platform,metal,.98*r,.08,0,-.04,0)
    rim(platform,cyan,.992*r,.014,0,-.09,0)
    rim(platform,blue,.76*r,.009,0,.005,0)
    const spin = group(platform)
    for (let i = 0; i < 60; i++) {
      const a = i * tau / 60
      const m = i % 5 ? steel : white
      box(spin,m,.019,.012,i % 5 ? .056 : .14,.9*r*sin(a),.006,.9*r*cos(a)).rotation.y = a
    }
    for (let j = 0; j < 4; j++) {
      const arm = group(spin)
      arm.rotation.y = j * PI / 2
      rim(arm,j % 2 ? cyan : gold,.82*r,.019,0,.011,0,1.08)
      glow(arm,j % 2 ? cyan : gold,.82,.82*r,.018,0)
    }
    return u => { spin.rotation.y = tau*u }
  }

  const display = canvas(432,768)
  const panelMap = texture(display)
  const panel = new T.MeshBasicMaterial({ map: panelMap })
  const image = new Image()
  async function monitor(u, src) {
    const c = display
    if (src) {
      image.src = 'data:image/jpeg;base64,' + src
      await image.decode()
      c.drawImage(image,0,0)
    } else {
      c.fillStyle = '#051d2c'
      c.fillRect(0,0,432,768)
      c.fillStyle = '#1d4b60'
      for (let i=0;i<768;i+=36) {
        c.fillRect(i,0,1,768)
        c.fillRect(0,i,432,1)
      }
      c.lineWidth = 4
      for (let s = 0; s < 4; s++) {
        c.strokeStyle = s % 2 ? amber : accent
        c.beginPath()
        c.arc(216,316,105+12*s,tau*u+1.57*s,tau*u+1.57*s+1.44)
        c.stroke()
      }
      c.strokeStyle = accent
      c.beginPath()
      for (let x=0;x<436;x++) c.lineTo(x,595 + 48*sin(x*.04 - tau*u*4)*cos(x*.02))
      c.stroke()
      c.fillStyle = accent
      c.font = 'bold 26px monospace'
      c.fillText('XY   /   CONTROL',35,75)
      c.fillText('SIGNAL   +   INPUT',35,719)
      for (let j=0;j<5;j++) {
        c.beginPath()
        c.arc(216 + 88*cos(tau*u*2-j*.08),316+71*sin(tau*u*4-j*.16),15-j*3,0,tau)
        c.fill()
      }
    }
    panelMap.needsUpdate = true
  }
  function consoleModel(scene) {
    const deck = group(scene,0,-1.17,.29)
    box(deck,rubber,3.7,.4,1.66,0,-.1,0,.19)
    box(deck,ceramic,3.64,.27,1.6,0,.024,0,.115)
    box(deck,cyan,2.63,.024,.023,0,-.178,.826)
    drum(deck,metal,.38,1.46,0,-.89,0)
    drum(deck,ceramic,.44,1.24,0,-.84,0,.36)
    const screen = group(scene,0,.49,-.56)
    box(screen,steel,2.07,3.5,.21,0,0,-.12,.104)
    box(screen,rubber,2.02,3.45,.16,0,0,-.038,.079)
    mesh(screen,new T.PlaneGeometry(1.8,3.2),panel,0,0,.046)
    const handles = []
    for (const side of [-1,1]) {
      const x = 1.17*side
      const pad = group(deck,x,.2,.14)
      drum(pad,rubber,.44,.12)
      rim(pad,cyan,.388,.022,0,.065,0)
      const stick = group(pad,0,.084,0)
      ball(stick,metal,.25)
      drum(stick,steel,.085,.73,0,.47,0)
      drum(stick,metal,.15,.48,0,.73,0,.176)
      drum(stick,gold,.161,.046,0,.565,0)
      ball(stick,ceramic,.186,0,.963,0)
      box(stick,copper,.1,.24,.12,0,.906,.162,.048)
      handles.push(stick)
      for (let k=0;k<7;k++)
        box(screen,k % 2 ? cyan : steel,.045,.082,.055,side*.974,1.04-k*.12,.036)
    }
    const dialMotion = dial(scene,-2.6,2.1)
    return async (u, src) => {
      await monitor(u,src)
      dialMotion(u*.46)
      for (const [n,s] of handles.entries()) {
        s.rotation.z = .39*sin(2*tau*u+n*PI)
        s.rotation.x = .31*cos(3*tau*u+n)
      }
      screen.rotation.y = -.12*sin(u*tau)
    }
  }

  function pathLight(scene, points, m, speed, phase) {
    const path = curve(scene,m,points,.013)
    const tail = []
    for (let n = 0; n < 14; n++) tail.push(ball(scene,n<3 ? white : m,.063*(1-n/15)))
    glow(tail[0],m,1.17)
    return u => {
      tail.forEach((p,i) => {
        const t = (speed*u + phase - .005*i + 10) % 1
        p.position.copy(path.getPointAt(t))
      })
    }
  }

  function hospital(scene, x, y, z, size) {
    const hub = group(scene,x,y,z)
    hub.scale.setScalar(size)
    drum(hub,rubber,.757,.18)
    rim(hub,cyan,.732,.016,0,.09,0)
    box(hub,ceramic,.68,1.23,.67,0,.718,0,.046)
    box(hub,metal,.706,.77,.706,0,.531,0,.03)
    for (let k=0;k<5;k++) box(hub,cyan,.714,.042,.714,0,.241+.14*k,0,.016)
    for (let i=0;i<4;i++) {
      const mark = group(hub,0,1.105,0)
      mark.rotation.y = i * PI / 2
      box(mark,copper,.292,.096,.025,0,0,.34)
      box(mark,copper,.096,.292,.031,0,0,.34)
    }
    drum(hub,metal,.304,.078,0,1.37,0)
    ball(hub,gold,.084,0,1.46,0)
    glow(hub,gold,.87,0,1.47,0)
    return [x,y+size*1.46,z]
  }
  function city(scene, network, seed) {
    let state = (seed + 153) >>> 0
    const random = () => ((state = (Math.imul(state,1664525)+1013904223) >>> 0)/4294967296)
    const nodes = network
      ? [[0,-.52,0,1],[-1.49,-1.36,.86,.58],[1.37,-1.47,1.03,.66],[-1.47,.14,-1.16,.55],[1.41,.23,-1.29,.58]]
      : [[-1.51,-1.46,.35,.84],[1.5,-1.21,-.44,.92]]
    const pins = nodes.map(a => hospital(scene,...a))
    const traffic = []
    for (let i=1;i<pins.length;i++) {
      const a = pins[0], b = pins[i]
      const mid = [(a[0]+b[0])/2, network ? 1.66 : 1.42,(a[2]+b[2])/2]
      traffic.push(pathLight(scene,[a,mid,b],cyan,2,i*.31))
      traffic.push(pathLight(scene,[b,[mid[0],mid[1]-.45,mid[2]+.24],a],gold,2.6,i*.08))
    }
    const ground = -2.2
    for (const [x,y,z,size] of nodes) {
      drum(scene,metal,size*.71,y-ground,x,(ground+y)/2,z)
      for (let j = 0; j < 16; j++) {
        const a = j*tau/16
        const h = y-ground-.04
        box(scene,blue,.021,h,.021,x+.71*size*sin(a),ground+h/2,z+.71*size*cos(a))
      }
      for (let i=0;i<3;i++) rim(scene,blue,size*(.84+.14*i),.008,x,y-.021,z)
    }
    for (let i=0;i<112;i++) {
      const x = (random()-.5)*10, z = random()*6-4.48
      if (nodes.some(([a,,b])=>Math.hypot(x-a,z-b)<.93)) continue
      const h = .2+random()**2*(z< -2 ? 2.65 : .97)
      const w = .14+random()*.33
      box(scene,metal,w,h,w,x,ground+h/2,z)
      for (let k=0;k<4;k++) box(scene,random()>(hybrid ? .71 : .92) ? gold : blue,w+.009,.023,w+.009,x,ground+h*(.55+k*.11),z)
    }
    const grid = new T.GridHelper(18,45,0x528eb1,0x286482)
    add(scene,grid,0,ground,0)
    const scan = rim(scene,cyan,1,.016,0,ground+.07,0)
    if (network) {
      for (let j=1; j<=4; j++) {
        const a=pins[j], b=pins[j%4+1]
        const center=[(a[0]+b[0])*.68,.63,(a[2]+b[2])*.68]
        traffic.push(pathLight(scene,[a,center,b],blue,1.48,.25*j))
      }
    }
    return u => {
      traffic.forEach(fn => fn(u))
      scan.scale.setScalar(.14+4.2*((u*3)%1))
    }
  }
  function actuators(scene, finale) {
    const animate = []
    if (finale) {
      animate.push(robot(scene,-1.59,-1.17,.67))
      const follower = robot(scene,1.59,-1.17,.67,true)
      animate.push(u => follower(u+.22))
      animate.push(dial(scene,-1.19,2.44))
      const core = group(scene,0,.19,.89)
      for (let i=0; i<3; i++) {
        const orbit = group(core)
        orbit.rotation.z = i*PI/3
        rim(orbit,i===1 ? gold : cyan,.57,.013)
        ball(orbit,white,.044,.57,0,0)
        glow(orbit,cyan,.37,.57,0,0)
      }
      glow(core,cyan,1.38)
      ball(core,white,.091)
      animate.push(u => { core.rotation.set(1.27*u,tau*u,3*u) })
    } else {
      animate.push(robot(scene,-.99,-1.73,1))
      animate.push(dial(scene,-1.76,2.12))
      rim(scene,blue,2.35,.012,0,0,-1.87,5.27).rotation.x=0
    }
    return u => animate.forEach(fn => fn(u))
  }
  function feedback(scene) {
    const tip = vec()
    const update = robot(scene,-1.31,-1.37,1.02,false,tip)
    const radar = group(scene,0,-1.37,0)
    const motion = dial(radar,0,2.37)
    const target = group(radar,0,.04,0)
    for (let i=0;i<4;i++) rim(target,i%2 ? blue : cyan,.16+.087*i,.012,0,i*.02,0)
    const ray = drum(target,new T.MeshBasicMaterial({ color: accent, transparent:true,opacity:.18,depthWrite:false }),
      .19,.78,0,.4,0,.07)
    glow(target,cyan,1.1)
    const sweep = group(radar)
    for (let k = 0; k < 54; k++) {
      const angle = k*tau/54
      const h = .31+.23*sin(4*angle)
      box(sweep,k%9 ? blue : gold,.031,h,.031,2.28*sin(angle),h/2,2.28*cos(angle))
    }
    const trace = Array.from({ length: 22 }, (_,i) =>
      ball(radar,i < 4 ? cyan : blue,.032-i*.0011,0,.025,0))
    const echoes = [0,1,2].map(() => rim(radar,gold,.3,.017))
    return u => {
      trace.forEach((dot,i) => {
        update(u - i*.005)
        dot.position.set(tip.x,.025,tip.z)
      })
      update(u)
      motion(-u)
      sweep.rotation.y=tau*u
      target.position.set(tip.x - radar.position.x,.06,tip.z)
      const height = Math.max(.1,tip.y-radar.position.y-.07)
      ray.scale.y = height/.78
      ray.position.y = height/2
      echoes.forEach((e,i) => {
        const t = (u*2 + i/3)%1
        e.position.set(target.position.x,.12+t*height,target.position.z)
        e.scale.setScalar((1-t)*1.64+.28)
      })
    }
  }
  const backdrop = canvas(W,H)
  const bg = backdrop.createRadialGradient(327,465,0,294,469,551)
  bg.addColorStop(0, hybrid ? '#224884' : '#15586b')
  bg.addColorStop(.55, hybrid ? '#0d2046' : '#0a293c')
  bg.addColorStop(1, '#050c1b')
  backdrop.fillStyle = bg
  backdrop.fillRect(0,0,W,H)
  const shade = out.createLinearGradient(0,0,0,H)
  for (const [k,a] of [[0,.98],[.138,.92],[.209,.67],[.3,0],[.64,0],[.8,.85],[1,1]])
    shade.addColorStop(k,'rgba(4,12,26,'+a+')')
  const labels = ['ACTUATION','CONTROL','TRANSMISSION','FEEDBACK','TEAMWORK','CONNECTION']
  const subtitles = hybrid ? [
    '从机械臂的动作，回看屏幕那一端。',
    '手柄在动，屏幕回传器械的画面。',
    '蓝线送出指令，橙线带回画面。',
    '看到器械的位置，才能调整下一步。',
    '每个亮点背后，都有一支团队。',
    '跨越距离之后，协作才刚开始。'
  ] : [
    '多个关节联动，改变器械的位置。',
    '手柄的位移，变成一组动作指令。',
    '指令发往另一座城市，画面沿途返回。',
    '看清动作的结果，再发出下一条指令。',
    '远端操控，现场配合。',
    '相隔两地，共同完成一个动作。'
  ]

  function text(value, size, x, y, color, weight = 500, tracking = 0) {
    out.fillStyle = color
    out.font = weight+' '+size+'px "PingFang SC", system-ui, sans-serif'
    out.letterSpacing = tracking+'px'
    out.fillText(value,x,y,W-2*44)
  }
  function line(x,y,w,h,color) {
    out.fillStyle=color
    out.fillRect(x,y,w,h)
  }
  function captions(index,u) {
    out.fillStyle=shade
    out.fillRect(0,0,W,H)
    for (let k=0;k<5;k++) {
      const h=8+13*(.5+.5*Math.sin(u*14-k*1.15))
      line(44+k*6,76-h/2,3,h,k===2 ? amber : accent)
    }
    text('远程手术机器人',19,86,83,'#e7f2fc',600,2)
    text('0'+(index+1),20,454,83,accent,700,1)
    text('/  0'+shots.length,16,490,82,'#97b4ca',500,1)
    line(44,105,488,1,'#c2e8ff40')
    const enter=ease(clamp(u*7))
    out.save()
    out.translate(0,15*(1-enter))
    out.globalAlpha=.8+.2*enter
    const title = shots[index].prompt.trim()
    const size = Math.min(56,Math.floor(489/Array.from(title).length)-1)
    text(title,size,42,184,'#f5faff',750,1)
    text(labels[index],14,46,219,accent,650,3)
    out.restore()
    if (hybrid && index===Math.min(1,shots.length-1) && u*shots[index].seconds < 4) {
      line(42,745,185,38,'#05162ae0')
      line(42,745,3,38,accent)
      text('原片节选   04 – 08 s',16,55,770,'#e3f0ff',600,1)
    }
    line(44,807,29,3,amber)
    text(subtitles[index],25,44,860,'#f1f8ff',600)
    text(hybrid ? '概念演示   /   原片与三维动画' : '概念演示   /   三维动画',16,44,912,'#aec8db',500,1)
    const stride=494/shots.length
    for (let i=0;i<shots.length;i++) {
      const x=44+i*stride
      line(x,945,stride-6,3,'#c2e8ff37')
      line(x,945,(stride-6)*(i<index ? 1 : 0),3,accent)
      if (i===index) line(x,945,(stride-6)*u,3,amber)
    }
  }

  function stage(index) {
    const scene = new T.Scene()
    scene.fog = new T.FogExp2(hybrid ? 0x122346 : 0x0b2f41,.034)
    scene.add(new T.HemisphereLight(0xe9ffff,0x476483,1.2))
    add(scene,new T.DirectionalLight(0xfff1dc,2.14),-5,7,4)
    add(scene,new T.DirectionalLight(accent,3.1),3,2,-4)
    const bounce = add(scene,new T.PointLight(amber,7,6),1,-.65,1.42)
    const objects = [() => actuators(scene,false), () => consoleModel(scene),
      () => city(scene,false,shots[index].seed), () => feedback(scene),
      () => city(scene,true,shots[index].seed), () => actuators(scene,true)]
    let build = objects[index]
    if (shots.length===1 && hybrid) build=objects[1]
    const animate=build()
    const shot=shots[index]
    const move={ orbit:1, flyby:1.24, chase:-.79, portal:.51 }[shot.camera]
    const phase=((Math.imul(shot.seed,2654435761) >>> 0) / 4294967296)
    return { scene, async draw(u,src) {
      const slope=(ease(u)+u)/2
      const direction=hybrid ? -1 : 1
      const sweep=[.98,.77,1.12,1.44,1.74,.96][index]
      const angle=(index===3 ? .14 : 0)+direction*move*sweep*(slope-.5)+.07*sin(phase*tau)
      let distance=[9.73,10.12,10.03,7.58,11.72,9.83][index]
      if (hybrid && index===Math.min(1,shots.length-1)) distance=9.19+1.72*slope
      else distance += (slope-.5)*(shot.camera==='portal' ? -2.1 : 1.29)
      const pitch=hybrid ? [.14,.13,.31,.51,.96,.18] : [.19,.19,.43,.56,.78,.24]
      const elevation=pitch[index]+.126*sin(4.35*u+phase)
      const focus=[.13,.24,0,.09,-.22,.02][index]
      const offset=index===3 ? .25 : 0
      camera.position.set(offset+distance*sin(angle)*cos(elevation),focus+distance*sin(elevation),
        distance*cos(angle)*cos(elevation))
      camera.lookAt(offset,focus,0)
      bounce.position.x = 2.35*cos(u*tau+phase)
      await animate(u,src)
      gl.render(scene,camera)
    } }
  }
  let current, last
  return async (index,u,src) => {
    if (last!==index) {
      current?.scene.traverse(obj => {
        if (obj.isMesh || obj.isLine) obj.geometry.dispose()
        if (obj.material?.transparent && obj.material !== panel) obj.material.dispose()
      })
      current=stage(index)
      last=index
    }
    await current.draw(u,src)
    if (gl.getContext().isContextLost()) throw Error('lost WebGL context')
    out.drawImage(backdrop.canvas,0,0)
    for (let i=0;i<149;i++) {
      const x = (i*257.71+u*(9+i%23))%W
      const y = (i*i*11.3+u*(i%37))%H
      const size=.7+i%4*.29
      line(x,y,size,size,'#c9efff5a')
    }
    out.drawImage(gl.domElement,0,0)
    captions(index,u)
    return out.canvas.toDataURL('image/jpeg',.966).split(',')[1]
  }
}
