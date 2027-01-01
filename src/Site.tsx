import { useEffect, useRef, useState } from 'react'
import App from './App'

export default function Site() {
  if (window.location.pathname === '/play' || window.location.pathname === '/play/') return <App />
  return <Landing />
}

function Landing() {
  const screen = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const transcript = useRef<HTMLTrackElement>(null)
  const [chapter, setChapter] = useState('Choose colors and name your pod')
  const [message, setMessage] = useState('')

  useEffect(() => {
    const track = transcript.current?.track
    if (!track) return
    track.mode = 'hidden'
    const updateChapter = () => {
      const cue = track.activeCues?.[0]
      setChapter(cue && 'text' in cue && typeof cue.text === 'string' ? cue.text : '')
    }
    track.addEventListener('cuechange', updateChapter)
    return () => track.removeEventListener('cuechange', updateChapter)
  }, [])

  async function showFullscreen() {
    setMessage('')
    try {
      if (screen.current?.requestFullscreen) {
        await screen.current.requestFullscreen()
      } else if (video.current && 'webkitEnterFullscreen' in video.current && typeof video.current.webkitEnterFullscreen === 'function') {
        video.current.webkitEnterFullscreen()
      } else {
        setMessage('Full-screen playback is not supported by this browser. Use the video controls to watch.')
      }
    } catch {
      setMessage('Could not open full screen. Use the video controls to watch.')
    }
  }

  async function exitFullscreen() {
    try {
      await document.exitFullscreen()
    } catch {
      setMessage('Could not exit full screen. Use your browser’s full-screen controls.')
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
          <p>See how to set up your pod and keep the game moving.</p>
        </div>
        <div className="demo-phone">
          <div ref={screen} className="demo-phone-screen">
            <div className="demo-phone-island">
              <span className="demo-phone-camera" aria-hidden="true" />
              <span className="demo-island-copy">{chapter}</span>
            </div>
            <video
              ref={video}
              className="demo-video"
              aria-label="Sleeve Up walkthrough"
              autoPlay
              muted
              loop
              playsInline
              controls
              preload="metadata"
              onError={() => setMessage('The walkthrough could not be loaded. Please try again later.')}
            >
              <source src="/demo/sleeve-up-walkthrough.mp4" type="video/mp4" />
              <track ref={transcript} kind="metadata" src="/demo/sleeve-up-walkthrough.vtt" onError={() => setMessage('The walkthrough explanations could not be loaded.')} />
              <track kind="captions" src="/demo/sleeve-up-walkthrough.vtt" srcLang="en" label="English" />
              Your browser cannot play this video.
            </video>
            <button className="demo-exit-fullscreen" type="button" onClick={exitFullscreen}>Exit full screen</button>
            {message && <p className="demo-unavailable" role="status">{message}</p>}
          </div>
        </div>
        <button className="demo-fullscreen" type="button" onClick={showFullscreen}>
          Watch full screen <span aria-hidden="true">↗</span>
        </button>
      </section>
      <footer className="landing-footer">
        <span>SLEEVE UP ✦</span>
        <span>Built for the games worth talking about.</span>
      </footer>
    </main>
  )
}
