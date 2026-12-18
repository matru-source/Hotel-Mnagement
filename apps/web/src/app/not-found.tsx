'use client';

import React, { useState } from 'react';
import Link from 'next/link';

const BELL_QUIPS = [
  'Ding! Concierge says: "Suite 404 is currently occupied by a runaway croissant."',
  'Ding! Head Chef says: "We checked the oven twice—this page is not on tonight’s tasting menu."',
  'Ding! Bellhop Cat meows politely and points toward the Lobby.',
  'Ding! Room Supervisor reports: "Bed is made, towels folded, URL still missing."',
];

export default function NotFoundPage() {
  const [bellRinging, setBellRinging] = useState(false);
  const [quipIndex, setQuipIndex] = useState<number | null>(null);

  function ringDeskBell() {
    setBellRinging(false);
    requestAnimationFrame(() => setBellRinging(true));
    setQuipIndex((prev) => (prev === null ? 0 : (prev + 1) % BELL_QUIPS.length));
  }

  return (
    <div className="nf-root">
      <header className="nf-header">
        <div className="nf-brand">Grand Horizon &amp; Kitchen</div>
        <div className="nf-pill">Error 404 &bull; Off the Menu</div>
      </header>

      <main className="nf-main">
        <div className="scene-box" onClick={ringDeskBell} title="Click to ring the concierge bell!">
          <svg
            id="hotel404Scene"
            viewBox="0 0 960 500"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="Animated hotel chef, bellhop cat, luggage, and 404 pastry under a silver cloche"
          >
            {/* Floor Line */}
            <line x1="80" y1="455" x2="880" y2="455" stroke="#24312c" strokeWidth="2" strokeOpacity="0.2" />

            {/* Left: Brass 404 Keys */}
            <g className="keys-404">
              <circle cx="205" cy="274" r="14" stroke="#c8a258" strokeWidth="3" fill="#faf8f4" />
              <line x1="205" y1="288" x2="205" y2="335" stroke="#c8a258" strokeWidth="3" strokeLinecap="round" />
              <line x1="205" y1="322" x2="217" y2="322" stroke="#c8a258" strokeWidth="3" strokeLinecap="round" />
              <line x1="205" y1="332" x2="214" y2="332" stroke="#c8a258" strokeWidth="3" strokeLinecap="round" />
              <rect x="176" y="340" width="58" height="24" rx="12" fill="#24312c" />
              <text x="205" y="356" textAnchor="middle" fill="#c8a258" fontSize="11" fontWeight="bold" fontFamily="monospace">
                404
              </text>
            </g>

            {/* Left: Luggage Stack */}
            <g className="luggage-stack">
              <rect x="235" y="385" width="120" height="70" rx="10" fill="#354740" stroke="#24312c" strokeWidth="2.5" />
              <line x1="265" y1="385" x2="265" y2="455" stroke="#c8a258" strokeWidth="4" />
              <line x1="325" y1="385" x2="325" y2="455" stroke="#c8a258" strokeWidth="4" />
              <rect x="255" y="342" width="82" height="43" rx="8" fill="#c8a258" stroke="#24312c" strokeWidth="2.5" />
              <path d="M 284 342 V 330 H 308 V 342" stroke="#24312c" strokeWidth="3" fill="none" />
            </g>

            {/* Left: Spaghetti Bowl */}
            <g className="spaghetti-swirl">
              <path d="M 240 422 Q 265 398 290 422" stroke="#c8a258" strokeWidth="3.5" fill="none" />
              <path d="M 246 420 Q 265 406 284 420" stroke="#24312c" strokeWidth="2" fill="none" />
              <path d="M 232 422 H 298 C 296 446 282 454 265 454 C 248 454 234 446 232 422 Z" fill="#faf8f4" stroke="#24312c" strokeWidth="2.5" />
            </g>

            {/* Center: Chef */}
            <g className="chef-upper">
              {/* Chef Body */}
              <path d="M 340 455 L 352 315 C 354 295 416 295 418 315 L 430 455 Z" fill="#ffffff" stroke="#24312c" strokeWidth="2.5" />
              <circle cx="378" cy="340" r="3" fill="#24312c" />
              <circle cx="378" cy="365" r="3" fill="#24312c" />
              <circle cx="395" cy="340" r="3" fill="#24312c" />
              <circle cx="395" cy="365" r="3" fill="#24312c" />
              {/* Chef Scarf */}
              <path d="M 366 302 L 385 322 L 404 302" stroke="#c8a258" strokeWidth="4" strokeLinecap="round" fill="none" />
              {/* Chef Head */}
              <circle cx="385" cy="264" r="34" fill="#faf8f4" stroke="#24312c" strokeWidth="2.5" />
              {/* Mustache & Surprised Face */}
              <circle cx="374" cy="256" r="3" fill="#24312c" />
              <circle cx="397" cy="256" r="3" fill="#24312c" />
              <path d="M 365 270 Q 375 264 385 270 Q 395 264 405 270" stroke="#24312c" strokeWidth="2.5" fill="none" strokeLinecap="round" />
              <ellipse cx="385" cy="281" rx="5" ry="6" fill="#24312c" />
              {/* Chef Toque Hat */}
              <g className="chef-hat">
                <rect x="358" y="210" width="54" height="24" rx="4" fill="#ffffff" stroke="#24312c" strokeWidth="2.5" />
                <path d="M 356 210 C 340 190 352 158 375 164 C 380 144 412 144 416 164 C 438 158 446 192 426 210 Z" fill="#ffffff" stroke="#24312c" strokeWidth="2.5" />
              </g>
            </g>

            {/* Center: Serving Table & Platter */}
            <rect x="410" y="340" width="140" height="12" rx="6" fill="#24312c" />
            <line x1="480" y1="352" x2="480" y2="455" stroke="#24312c" strokeWidth="4" />
            <line x1="445" y1="455" x2="515" y2="455" stroke="#24312c" strokeWidth="4" strokeLinecap="round" />

            {/* Steam & Sparkles */}
            <g className="steam-burst">
              <path d="M 455 260 Q 445 240 458 225" stroke="#c8a258" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <path d="M 480 250 Q 490 225 478 208" stroke="#c8a258" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <path d="M 505 260 Q 515 240 502 225" stroke="#c8a258" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <circle cx="440" cy="242" r="3" fill="#c8a258" />
              <circle cx="520" cy="242" r="3" fill="#c8a258" />
            </g>

            {/* Golden 404 Pastry */}
            <g className="pastry-404">
              <rect x="432" y="282" width="96" height="54" rx="14" fill="#c8a258" stroke="#24312c" strokeWidth="2.5" />
              <text
                x="480"
                y="319"
                textAnchor="middle"
                fill="#24312c"
                fontSize="32"
                fontWeight="bold"
                fontFamily="Georgia, serif"
              >
                404
              </text>
            </g>

            {/* Silver Cloche & Bellhop Arm */}
            <g className="cloche-lift-arm">
              <path d="M 420 340 C 420 268 540 268 540 340 Z" fill="#e6e9e7" stroke="#24312c" strokeWidth="2.5" />
              <circle cx="480" cy="264" r="9" fill="#c8a258" stroke="#24312c" strokeWidth="2.5" />
              <path d="M 488 260 L 575 210" stroke="#24312c" strokeWidth="6" strokeLinecap="round" />
            </g>

            {/* Right: Teacup & Macarons */}
            <g className="teacup-group">
              <path d="M 700 245 H 750 C 748 272 736 280 725 280 C 714 280 702 272 700 245 Z" fill="#ffffff" stroke="#24312c" strokeWidth="2.5" />
              <path d="M 750 252 C 762 252 762 268 748 268" stroke="#24312c" strokeWidth="2.5" fill="none" />
              <line x1="692" y1="282" x2="758" y2="282" stroke="#24312c" strokeWidth="2.5" strokeLinecap="round" />
            </g>
            <g className="macaron-top">
              <rect x="716" y="182" width="38" height="16" rx="8" fill="#c8a258" stroke="#24312c" strokeWidth="2" />
              <line x1="718" y1="190" x2="752" y2="190" stroke="#faf8f4" strokeWidth="3" />
            </g>
            <g className="macaron-bot">
              <rect x="726" y="302" width="36" height="15" rx="7.5" fill="#354740" stroke="#24312c" strokeWidth="2" />
              <line x1="728" y1="309.5" x2="760" y2="309.5" stroke="#c8a258" strokeWidth="2.5" />
            </g>

            {/* Right: Champagne Bucket */}
            <g className="champagne-bottle">
              <rect x="692" y="330" width="20" height="46" rx="4" fill="#24312c" />
              <rect x="697" y="310" width="10" height="22" rx="2" fill="#c8a258" />
            </g>
            <path d="M 678 368 H 726 L 718 418 H 686 Z" fill="#e6e9e7" stroke="#24312c" strokeWidth="2.5" />

            {/* Right: Bellhop Cat */}
            <g className="cat-tail">
              <path d="M 730 410 Q 705 385 718 362" stroke="#24312c" strokeWidth="5" strokeLinecap="round" fill="none" />
            </g>
            <ellipse cx="775" cy="415" rx="28" ry="38" fill="#24312c" />
            <g className="cat-head">
              <circle cx="775" cy="355" r="24" fill="#faf8f4" stroke="#24312c" strokeWidth="2.5" />
              <polygon points="755,340 760,318 772,334" fill="#faf8f4" stroke="#24312c" strokeWidth="2.5" />
              <polygon points="795,340 790,318 778,334" fill="#faf8f4" stroke="#24312c" strokeWidth="2.5" />
              {/* Pillbox Bellhop Hat */}
              <rect x="763" y="316" width="24" height="14" rx="3" fill="#24312c" stroke="#c8a258" strokeWidth="2" />
              <circle cx="766" cy="354" r="2.5" fill="#24312c" />
              <circle cx="784" cy="354" r="2.5" fill="#24312c" />
              <polygon points="775,360 772,364 778,364" fill="#c8a258" />
            </g>

            {/* Interactive Concierge Desk Bell */}
            <g className={`desk-bell ${bellRinging ? 'ringing' : ''}`}>
              <ellipse cx="645" cy="452" rx="32" ry="6" fill="#24312c" />
              <path d="M 618 448 C 618 424 672 424 672 448 Z" fill="#c8a258" stroke="#24312c" strokeWidth="2.5" />
              <line x1="645" y1="422" x2="645" y2="414" stroke="#24312c" strokeWidth="3" strokeLinecap="round" />
              <circle cx="645" cy="412" r="4" fill="#24312c" />
            </g>
          </svg>
        </div>

        <div className="nf-eyebrow">Room &amp; Table Not Found</div>
        <h1 className="nf-h1">
          Looks like this dish—and this page—vanished from the menu.
        </h1>
        <p className="subcopy">
          Our head chef baked a fresh 404 by mistake, and the concierge misplaced the room key.
          Let us escort you back to the lobby or our dining room.
        </p>

        <div className="interactive-hint">
          {quipIndex !== null
            ? BELL_QUIPS[quipIndex]
            : 'Tip: Click the illustration or concierge bell to summon staff.'}
        </div>

        <div className="actions">
          <Link href="/" className="btn-primary">
            Return to Lobby
          </Link>
          <Link href="/#meals" className="btn-secondary">
            View Dining Menu
          </Link>
          <Link href="/rooms" className="btn-secondary">
            Book a Stay
          </Link>
        </div>
      </main>

      <footer className="nf-footer">
        <span>Suite 404 &mdash; Unlisted Floor</span>
        <span>24/7 Front Desk &amp; Table Reservations</span>
      </footer>

      <style jsx>{`
        .nf-root {
          --bg: #faf8f4;
          --forest: #24312c;
          --forest-light: #354740;
          --gold: #c8a258;
          --muted: #616d68;
          background-color: var(--bg);
          color: var(--forest);
          font-family: 'Georgia', 'Times New Roman', serif;
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          overflow-x: hidden;
        }

        .nf-header {
          padding: 20px 44px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 1px solid rgba(36, 49, 44, 0.12);
        }

        .nf-brand {
          font-size: 0.95rem;
          letter-spacing: 0.22em;
          text-transform: uppercase;
          font-weight: bold;
        }

        .nf-pill {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.72rem;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          padding: 6px 14px;
          border: 1px solid var(--forest);
          border-radius: 999px;
        }

        .nf-main {
          max-width: 1040px;
          width: 100%;
          margin: 0 auto;
          padding: 16px 20px 42px;
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
        }

        .scene-box {
          width: 100%;
          max-width: 900px;
          margin-bottom: 6px;
          cursor: pointer;
        }

        svg#hotel404Scene {
          width: 100%;
          height: auto;
          display: block;
          overflow: visible;
        }

        .cloche-lift-arm {
          transform-origin: 575px 210px;
          animation: openCloche 5s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
        }

        .pastry-404 {
          transform-origin: 480px 305px;
          animation: popup404 5s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
        }

        .steam-burst {
          transform-origin: 480px 285px;
          animation: steamBurst 5s ease-in-out infinite;
        }

        .chef-upper {
          transform-origin: 385px 310px;
          animation: chefStartle 5s ease-in-out infinite;
        }

        .chef-hat {
          transform-origin: 410px 145px;
          animation: hatPop 5s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
        }

        .luggage-stack {
          transform-origin: 295px 405px;
          animation: luggageWobble 5s ease-in-out infinite;
        }

        .keys-404 {
          transform-origin: 205px 274px;
          animation: keysJingle 5s ease-in-out infinite;
        }

        .spaghetti-swirl {
          transform-origin: 265px 425px;
          animation: pastaPop 5s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
        }

        .teacup-group {
          transform-origin: 725px 250px;
          animation: teacupBob 5s ease-in-out infinite;
        }

        .macaron-top {
          transform-origin: 735px 190px;
          animation: macaronBounce1 5s ease-in-out infinite;
        }

        .macaron-bot {
          transform-origin: 745px 310px;
          animation: macaronBounce2 5s ease-in-out infinite;
        }

        .champagne-bottle {
          transform-origin: 702px 370px;
          animation: bottleClink 5s ease-in-out infinite;
        }

        .cat-tail {
          transform-origin: 728px 395px;
          animation: catTailWag 2.5s ease-in-out infinite;
        }

        .cat-head {
          transform-origin: 775px 352px;
          animation: catHeadTilt 5s ease-in-out infinite;
        }

        .desk-bell {
          cursor: pointer;
        }

        .desk-bell.ringing {
          transform-origin: 645px 445px;
          animation: bellRing 0.45s ease;
        }

        @keyframes openCloche {
          0%, 10% { transform: rotate(42deg) translate(-75px, 95px); }
          22%, 76% { transform: rotate(0deg) translate(0px, 0px); }
          88%, 100% { transform: rotate(42deg) translate(-75px, 95px); }
        }

        @keyframes popup404 {
          0%, 14% { opacity: 0; transform: translateY(45px) scale(0.35); }
          26% { opacity: 1; transform: translateY(-10px) scale(1.06); }
          32%, 72% { opacity: 1; transform: translateY(0px) scale(1); }
          52% { opacity: 1; transform: translateY(-6px) scale(1.02); }
          84%, 100% { opacity: 0; transform: translateY(40px) scale(0.4); }
        }

        @keyframes steamBurst {
          0%, 16% { opacity: 0; transform: translateY(15px) scale(0.8); }
          28%, 70% { opacity: 0.9; transform: translateY(-6px) scale(1); }
          85%, 100% { opacity: 0; transform: translateY(-18px) scale(1.05); }
        }

        @keyframes chefStartle {
          0%, 14% { transform: rotate(3deg) translateX(6px); }
          24%, 74% { transform: rotate(-2deg) translateX(-4px); }
          88%, 100% { transform: rotate(3deg) translateX(6px); }
        }

        @keyframes hatPop {
          0%, 15% { transform: translateY(0px) rotate(0deg); }
          23% { transform: translateY(-14px) rotate(-5deg); }
          30%, 74% { transform: translateY(-2px) rotate(-1deg); }
          88%, 100% { transform: translateY(0px) rotate(0deg); }
        }

        @keyframes luggageWobble {
          0%, 18%, 36%, 100% { transform: rotate(0deg); }
          23% { transform: rotate(-1.2deg); }
          29% { transform: rotate(1deg); }
        }

        @keyframes keysJingle {
          0%, 16% { transform: rotate(0deg); }
          22% { transform: rotate(14deg); }
          28% { transform: rotate(-11deg); }
          34% { transform: rotate(7deg); }
          42%, 100% { transform: rotate(0deg); }
        }

        @keyframes pastaPop {
          0%, 15% { transform: translateY(0px) rotate(0deg); }
          25% { transform: translateY(-12px) rotate(-8deg); }
          34%, 72% { transform: translateY(-4px) rotate(-3deg); }
          86%, 100% { transform: translateY(0px) rotate(0deg); }
        }

        @keyframes teacupBob {
          0%, 15% { transform: translateY(14px) rotate(0deg); }
          26%, 72% { transform: translateY(-8px) rotate(-7deg); }
          50% { transform: translateY(-14px) rotate(-10deg); }
          86%, 100% { transform: translateY(14px) rotate(0deg); }
        }

        @keyframes macaronBounce1 {
          0%, 16% { transform: translateY(18px) rotate(0deg); }
          28%, 72% { transform: translateY(-10px) rotate(15deg); }
          86%, 100% { transform: translateY(18px) rotate(0deg); }
        }

        @keyframes macaronBounce2 {
          0%, 18% { transform: translateY(14px) rotate(0deg); }
          30%, 72% { transform: translateY(-8px) rotate(-14deg); }
          86%, 100% { transform: translateY(14px) rotate(0deg); }
        }

        @keyframes bottleClink {
          0%, 18%, 38%, 100% { transform: rotate(0deg); }
          24% { transform: rotate(6deg); }
          30% { transform: rotate(-4deg); }
        }

        @keyframes catTailWag {
          0%, 100% { transform: rotate(-5deg); }
          50% { transform: rotate(8deg); }
        }

        @keyframes catHeadTilt {
          0%, 18% { transform: rotate(0deg); }
          26%, 72% { transform: rotate(-9deg); }
          85%, 100% { transform: rotate(0deg); }
        }

        @keyframes bellRing {
          0%, 100% { transform: rotate(0deg); }
          25% { transform: rotate(-14deg); }
          50% { transform: rotate(12deg); }
          75% { transform: rotate(-7deg); }
        }

        .nf-eyebrow {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.76rem;
          letter-spacing: 0.22em;
          text-transform: uppercase;
          color: var(--gold);
          font-weight: 700;
          margin-bottom: 8px;
        }

        .nf-h1 {
          font-size: clamp(1.8rem, 3.6vw, 2.65rem);
          font-weight: normal;
          line-height: 1.18;
          margin-bottom: 12px;
        }

        .subcopy {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 1rem;
          line-height: 1.6;
          color: var(--muted);
          max-width: 560px;
          margin-bottom: 14px;
        }

        .interactive-hint {
          min-height: 22px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.85rem;
          color: var(--forest);
          font-style: italic;
          margin-bottom: 20px;
        }

        .actions {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 14px;
        }

        :global(.btn-primary),
        :global(.btn-secondary) {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.82rem;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          text-decoration: none;
          padding: 14px 26px;
          border-radius: 6px;
          font-weight: 600;
          transition: all 0.2s ease;
        }

        :global(.btn-primary) {
          background: var(--forest);
          color: #ffffff;
          border: 1px solid var(--forest);
        }

        :global(.btn-primary:hover) {
          background: var(--forest-light);
          transform: translateY(-2px);
        }

        :global(.btn-secondary) {
          background: transparent;
          color: var(--forest);
          border: 1px solid var(--forest);
        }

        :global(.btn-secondary:hover) {
          background: rgba(36, 49, 44, 0.06);
          transform: translateY(-2px);
        }

        .nf-footer {
          padding: 18px 44px;
          border-top: 1px solid rgba(36, 49, 44, 0.12);
          display: flex;
          justify-content: space-between;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.8rem;
          color: var(--muted);
        }

        @media (max-width: 640px) {
          .nf-header,
          .nf-footer {
            padding: 16px 20px;
            flex-direction: column;
            gap: 10px;
            text-align: center;
          }
          :global(.btn-primary),
          :global(.btn-secondary) {
            width: 100%;
          }
        }
      `}</style>
    </div>
  );
}
