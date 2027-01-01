import { useEffect, useRef, useState } from 'react'
import App, { DemoApp } from './App'
import { demos, demoVariants, getDemo, withDemoCommanders, type Demo } from './demos'
import { searchCommanders } from './scryfall'

function preloadImages(urls: string[]): Promise<void> {
  return Promise.all([...new Set(urls)].map((url) => new Promise<void>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('A commander image could not be loaded.'))
    image.src = url
  }))).then(() => undefined)
}

export default function Site() {
  if (window.location.pathname === '/play' || window.location.pathname === '/play/') return <App />
  if (window.location.pathname === '/demo-preview') return <DemoPreview />
  return <Landing />
}

function DemoPreview() {
  const query = new URLSearchParams(window.location.search)
  const demo = getDemo(query.get('scenario') ?? '', Number(query.get('pair') ?? 0))
  const [step, setStep] = useState(0)
  const [prepared, setPrepared] = useState<Demo | null>(null)
  const [failed, setFailed] = useState(false)
  const drawn = useRef(new Set<string>())
  const statusSent = useRef(false)

  useEffect(() => {
    if (!demo) return
    const update = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return
      const data: unknown = event.data
      if (!data || typeof data !== 'object' || !('type' in data) || !('scenario' in data) || !('step' in data)) return
      if (data.type !== 'sleeve-up-demo-step' || data.scenario !== demo.id || typeof data.step !== 'number' || !Number.isInteger(data.step) || data.step < 0 || data.step >= demo.frames.length) return
      setStep(data.step)
    }
    window.addEventListener('message', update)
    return () => window.removeEventListener('message', update)
  }, [demo])

  useEffect(() => {
    if (!demo) return
    const controller = new AbortController()
    let active = true
    const fail = () => {
      if (!active || statusSent.current) return
      statusSent.current = true
      controller.abort()
      setFailed(true)
      window.parent.postMessage({ type: 'sleeve-up-demo-status', scenario: demo.id, status: 'error' }, window.location.origin)
    }
    const timeout = window.setTimeout(fail, 20000)
    searchCommanders('', controller.signal)
      .then((ranked) => withDemoCommanders(demo, ranked))
      .then(async (next) => {
        await preloadImages(next.frames.flatMap((frame) => frame.game.players.flatMap((player) => player.commanders.map((card) => card.imageUrl))))
        if (active && !statusSent.current) setPrepared(next)
      })
      .catch(() => { if (!controller.signal.aborted) fail() })
    return () => {
      active = false
      controller.abort()
      window.clearTimeout(timeout)
    }
  }, [demo])

  const onCardReady = (id: string) => {
    if (!prepared || statusSent.current) return
    drawn.current.add(id)
    const expected = new Set(prepared.frames[0].game.players.flatMap((player) => player.commanders.map((card) => card.id)))
    if (drawn.current.size === expected.size) {
      statusSent.current = true
      window.parent.postMessage({ type: 'sleeve-up-demo-status', scenario: prepared.id, status: 'ready' }, window.location.origin)
    }
  }

  return demo ? (prepared && !failed ? <DemoApp frame={prepared.frames[step]} onCardReady={onCardReady} /> : null) : <p role="alert">This walkthrough is unavailable.</p>
}

function Landing() {
  const iframe = useRef<HTMLIFrameElement>(null)
  const [scenario, setScenario] = useState<string | null>(null)
  const [variant, setVariant] = useState(0)
  const previousVariant = useRef<Record<string, number>>({})
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [loopStage, setLoopStage] = useState<'normal' | 'out' | 'in'>('normal')
  const [attempt, setAttempt] = useState(0)
  const demo = getDemo(scenario ?? '', variant)

  const sendStep = () => {
    if (demo) iframe.current?.contentWindow?.postMessage({ type: 'sleeve-up-demo-step', scenario: demo.id, step }, window.location.origin)
  }

  useEffect(() => {
    sendStep()
  })

  useEffect(() => {
    const update = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== iframe.current?.contentWindow) return
      const data: unknown = event.data
      if (!data || typeof data !== 'object' || !('type' in data) || !('scenario' in data) || !('status' in data)) return
      if (data.type !== 'sleeve-up-demo-status' || data.scenario !== demo?.id || (data.status !== 'ready' && data.status !== 'error')) return
      setStatus(data.status)
    }
    window.addEventListener('message', update)
    return () => window.removeEventListener('message', update)
  }, [demo])

  useEffect(() => {
    if (status !== 'loading') return
    const timeout = window.setTimeout(() => setStatus('error'), 25000)
    return () => window.clearTimeout(timeout)
  }, [status, scenario, variant, attempt])

  useEffect(() => {
    if (!playing || !demo || status !== 'ready') return
    if (loopStage === 'out') {
      const timer = window.setTimeout(() => { setStep(0); setLoopStage('in') }, 250)
      return () => window.clearTimeout(timer)
    }
    if (loopStage === 'in') {
      const timer = window.setTimeout(() => setLoopStage('normal'), 100)
      return () => window.clearTimeout(timer)
    }
    const timer = window.setTimeout(() => {
      if (step === demo.frames.length - 1) {
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setStep(0)
        else setLoopStage('out')
      } else setStep(step + 1)
    }, 5000)
    return () => window.clearTimeout(timer)
  }, [demo, playing, step, status, loopStage])

  const select = (id: string) => {
    if (scenario === id) {
      setScenario(null)
      setPlaying(false)
      setStatus('idle')
    } else {
      const count = demoVariants[id]?.length ?? 1
      const previous = previousVariant.current[id]
      let next = Math.floor(Math.random() * (count - (previous !== undefined && count > 1 ? 1 : 0)))
      if (previous !== undefined && count > 1 && next >= previous) next += 1
      previousVariant.current[id] = next
      setVariant(next)
      setScenario(id)
      setStep(0)
      setLoopStage('normal')
      setAttempt(0)
      setStatus('loading')
      setPlaying(!(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false))
    }
  }

  return (
    <main className="landing-page">
      <header className="landing-header">
        <a className="landing-wordmark" href="/" aria-label="Sleeve Up home">SLEEVE UP <span aria-hidden="true">✦</span></a>
        <span>MADE FOR COMMANDER</span>
      </header>
      <section className="landing-hero">
        <div className="landing-copy">
          <p className="landing-eyebrow">YOUR POD. YOUR GAME.</p>
          <h1>Good games start at the table.</h1>
          <p>Talk it through, shuffle up, and keep every life total in sight.</p>
          <a className="landing-play" href="/play">Open life counter <span aria-hidden="true">↗</span></a>
        </div>
        <div className="landing-illustration" aria-label="Space for a future illustration">
          <div className="illustration-card card-one" />
          <div className="illustration-card card-two" />
          <div className="illustration-card card-three"><span aria-hidden="true">✦</span></div>
          <span className="illustration-caption">ILLUSTRATION COMING SOON</span>
        </div>
      </section>
      <section className="landing-demo" aria-labelledby="demo-title">
        <div className="landing-demo-heading">
          <div>
            <p className="landing-eyebrow">A QUICK TOUR</p>
            <h2 id="demo-title">See Sleeve Up in action.</h2>
          </div>
          <p>Pick a walkthrough to explore the life counter. The preview is read-only.</p>
        </div>
        <div className="demo-options" aria-label="Choose a walkthrough">
          {demos.map((item) => (
            <button type="button" key={item.id} aria-pressed={scenario === item.id} onClick={() => select(item.id)}>{item.title}</button>
          ))}
        </div>
        <div className="demo-phone">
          <div className="demo-phone-screen">
            <div className="demo-phone-island">
              <span className="demo-phone-camera" aria-hidden="true" />
            </div>
            {demo && <iframe key={`${demo.id}-${variant}-${attempt}`} ref={iframe} className={`demo-preview${status !== 'ready' || loopStage !== 'normal' ? ' demo-preview-hidden' : ''}`} title={`${demo.title} walkthrough preview`} src={`/demo-preview?scenario=${demo.id}${demoVariants[demo.id] ? `&pair=${variant}` : ''}`} onLoad={sendStep} tabIndex={-1} aria-hidden="true" inert />}
            {status === 'loading' && <p className="demo-state" role="status">Loading commanders…</p>}
            {status === 'error' && <div className="demo-state" role="alert">Could not load the walkthrough’s commanders or images. <button type="button" onClick={() => { setStatus('loading'); setAttempt((value) => value + 1) }}>Retry</button></div>}
          </div>
        </div>
        {demo && (
          <div className="demo-controls">
            <button type="button" disabled={status !== 'ready'} onClick={() => {
              setLoopStage('normal')
              setPlaying(!playing)
            }}>{playing ? 'Pause' : 'Play'}</button>
            <button type="button" disabled={status !== 'ready'} onClick={() => {
              setStep((step + 1) % demo.frames.length)
              setPlaying(false)
              setLoopStage('normal')
            }}>Next step</button>
            <button type="button" disabled={status !== 'ready'} onClick={() => { setStep(0); setLoopStage('normal'); setPlaying(true) }}>Replay</button>
            <span>Step {step + 1} of {demo.frames.length}</span>
          </div>
        )}
      </section>
      <footer className="landing-footer">
        <span>SLEEVE UP ✦</span>
        <span>Built for the games worth talking about.</span>
      </footer>
    </main>
  )
}
