import App from './App'

export default function Site() {
  if (window.location.pathname === '/play' || window.location.pathname === '/play/') return <App />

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
            <p className="landing-eyebrow">A LITTLE LOOK AHEAD</p>
            <h2 id="demo-title">See Sleeve Up in action.</h2>
          </div>
          <p>A quick tour of the life counter is on its way.</p>
        </div>
        <div className="demo-phone" aria-label="Orange phone with demo placeholder">
          <div className="demo-phone-screen">
            <div className="demo-phone-island" aria-hidden="true" />
            <div className="demo-placeholder">
              <span className="demo-play-symbol" aria-hidden="true">▶</span>
              <strong>Demo coming soon</strong>
              <span>A new video is being prepared.</span>
            </div>
          </div>
        </div>
        <button className="demo-fullscreen" type="button" disabled aria-describedby="demo-unavailable">
          Watch full screen <span aria-hidden="true">↗</span>
        </button>
        <p id="demo-unavailable" className="demo-unavailable">Available when the new demo is ready.</p>
      </section>
      <footer className="landing-footer">
        <span>SLEEVE UP ✦</span>
        <span>Built for the games worth talking about.</span>
      </footer>
    </main>
  )
}
