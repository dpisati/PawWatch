import React from 'react'
import { AudioLines, Video, History } from 'lucide-react'
import Login from './Login'

export default function Welcome() {
  return <main className="welcome">
    <div className="entry">
      <section className="kennel">
        <div className="wordmark"><img className="paw-symbol" src="/about/terrier-mark.svg" width="36" height="36" alt=""/> PawWatch</div>
        <h1>A little closer<br/>to <em>home.</em></h1>
        <p>Turn a spare phone into a pet camera and see what your dogs get up to while you’re out.</p>
        <img src="/scotties.webp" width="1080" height="720" alt="Two Scottish Terriers in blue and red collars sharing a dog bed"/>
        <div className="features">
          <span><Video/> Live video</span><span><AudioLines/> Sound</span><span><History/> Activity history</span>
        </div>
      </section>
      <Login/>
    </div>
  </main>
}
