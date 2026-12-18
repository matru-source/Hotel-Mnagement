'use client';

import React, { useState } from 'react';
import Link from 'next/link';

const BELL_QUIPS = [
  'Ding! Concierge says: "Suite 404 is currently occupied by a runaway croissant."',
  'Ding! Head Chef says: "We checked the oven twice—this page is not on tonight’s tasting menu."',
  'Ding! Bellhop Cat meows politely and points toward the Lobby.',
  'Ding! Room Supervisor reports: "Bed is made, towels folded, URL still missing."',
];

function SparkleSvg() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="w-full h-full">
      <path
        d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z"
        fill="#C8A258"
      />
    </svg>
  );
}

export default function NotFoundPage() {
  const [quipIndex, setQuipIndex] = useState<number | null>(null);

  function ringBell() {
    setQuipIndex((prev) => (prev === null ? 0 : (prev + 1) % BELL_QUIPS.length));
  }

  return (
    <div className="nf-root">
      <header className="nf-header">
        <div className="nf-brand">Grand Horizon &amp; Kitchen</div>
        <div className="nf-pill">Error 404 &bull; Off the Menu</div>
      </header>

      <main className="nf-main">
        <div className="stage-wrapper">
          {/* 1. Base Illustration blended seamlessly onto #FAF8F4 */}
          <img
            src="/404-hotel.jpg"
            alt="Chef and bellhop uncovering a 404 pastry surrounded by suitcases, keys, spaghetti, teacup, macarons, and bellhop cat"
            className="base-artwork"
          />

          {/* 2. Golden Shimmer behind the 404 Puff Pastry */}
          <div className="pastry-glow" />

          {/* 3. Animated Rising Steam Wisps */}
          <svg className="steam-layer" viewBox="0 0 100 120" fill="none">
            <path
              d="M35 105 C25 85, 45 65, 32 40"
              stroke="#C8A258"
              strokeWidth="2.2"
              strokeLinecap="round"
              opacity="0.65"
            />
            <path
              d="M52 110 C62 85, 42 60, 55 32"
              stroke="#C8A258"
              strokeWidth="2.2"
              strokeLinecap="round"
              opacity="0.75"
            />
            <path
              d="M68 102 C58 82, 74 62, 64 38"
              stroke="#C8A258"
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.55"
            />
          </svg>

          {/* 4. Animated Silver Cloche Dome that lifts off every 5 seconds */}
          <svg className="animated-cloche-overlay" viewBox="0 0 180 110" fill="none">
            <circle cx="90" cy="16" r="9" fill="#D8D8D8" stroke="#3A322C" strokeWidth="2.2" />
            <path
              d="M22 86 C22 42, 158 42, 158 86 Z"
              fill="#C7C9C8"
              stroke="#3A322C"
              strokeWidth="2.5"
            />
            <path
              d="M38 76 C45 50, 95 45, 118 52"
              stroke="#FFFFFF"
              strokeWidth="4"
              strokeLinecap="round"
              opacity="0.65"
            />
          </svg>

          {/* 5. Floating Sparkles Around Side Props */}
          <div className="prop-sparkle sp-keys">
            <SparkleSvg />
          </div>
          <div className="prop-sparkle sp-pasta">
            <SparkleSvg />
          </div>
          <div className="prop-sparkle sp-tea">
            <SparkleSvg />
          </div>
          <div className="prop-sparkle sp-cat">
            <SparkleSvg />
          </div>

          {/* 6. Clickable Desk Bell Hotspot */}
          <button
            type="button"
            onClick={ringBell}
            className="bell-hotspot"
            aria-label="Ring concierge desk bell"
          />
        </div>

        <div className="eyebrow">Room &amp; Table Not Found</div>
        <h1 className="nf-h1">
          Looks like this dish—and this page—vanished from the menu.
        </h1>
        <p className="subcopy">
          Our head chef baked a fresh 404 by mistake, and the concierge misplaced the room key.
          Let us escort you back to the lobby or our dining room.
        </p>

        <div className="bell-toast">
          {quipIndex !== null
            ? BELL_QUIPS[quipIndex]
            : 'Tip: Click the concierge bell on the floor to summon staff.'}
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
          --muted: #5f6b66;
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
          max-width: 1020px;
          width: 100%;
          margin: 0 auto;
          padding: 16px 20px 44px;
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
        }

        .stage-wrapper {
          position: relative;
          width: 100%;
          max-width: 820px;
          aspect-ratio: 16 / 9;
          margin-bottom: 8px;
          user-select: none;
        }

        .base-artwork {
          width: 100%;
          height: 100%;
          object-fit: contain;
          display: block;
          mix-blend-mode: multiply;
          animation: sceneBreath 5s ease-in-out infinite;
        }

        .animated-cloche-overlay {
          position: absolute;
          left: 39.5%;
          top: 47%;
          width: 21%;
          pointer-events: none;
          transform-origin: 95% 40%;
          animation: clocheRevealLoop 5s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
        }

        .pastry-glow {
          position: absolute;
          left: 41%;
          top: 37%;
          width: 18%;
          height: 22%;
          border-radius: 50%;
          background: radial-gradient(
            circle,
            rgba(232, 168, 56, 0.42) 0%,
            rgba(232, 168, 56, 0) 70%
          );
          pointer-events: none;
          animation: pastryPulse 5s ease-in-out infinite;
        }

        .steam-layer {
          position: absolute;
          left: 43%;
          top: 20%;
          width: 14%;
          height: 28%;
          pointer-events: none;
          animation: steamFloat 5s ease-in-out infinite;
        }

        .prop-sparkle {
          position: absolute;
          width: 14px;
          height: 14px;
          pointer-events: none;
          animation: sparklePop 5s ease-in-out infinite;
        }
        .sp-keys {
          left: 20%;
          top: 48%;
          animation-delay: 0.4s;
        }
        .sp-pasta {
          left: 22%;
          top: 72%;
          animation-delay: 0.7s;
        }
        .sp-tea {
          left: 75%;
          top: 40%;
          animation-delay: 0.5s;
        }
        .sp-cat {
          left: 77%;
          top: 62%;
          animation-delay: 0.9s;
        }

        .bell-hotspot {
          position: absolute;
          left: 61.5%;
          top: 86%;
          width: 6.5%;
          height: 10%;
          border-radius: 50%;
          cursor: pointer;
          background: transparent;
          border: none;
        }
        .bell-hotspot:hover::after {
          content: 'Ring Bell';
          position: absolute;
          bottom: 110%;
          left: 50%;
          transform: translateX(-50%);
          background: var(--forest);
          color: #fff;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.68rem;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          padding: 4px 8px;
          border-radius: 4px;
          white-space: nowrap;
        }

        @keyframes sceneBreath {
          0%,
          100% {
            transform: scale(1) translateY(0);
          }
          24% {
            transform: scale(1.012) translateY(-3px);
          }
          50% {
            transform: scale(1.005) translateY(-1px);
          }
        }

        @keyframes clocheRevealLoop {
          0%,
          8% {
            opacity: 1;
            transform: translate(0, 0) rotate(0deg) scale(1);
          }
          22% {
            opacity: 0;
            transform: translate(115%, -145%) rotate(28deg) scale(0.95);
          }
          84% {
            opacity: 0;
            transform: translate(115%, -145%) rotate(28deg) scale(0.95);
          }
          95%,
          100% {
            opacity: 1;
            transform: translate(0, 0) rotate(0deg) scale(1);
          }
        }

        @keyframes pastryPulse {
          0%,
          14% {
            opacity: 0;
            transform: scale(0.6);
          }
          26%,
          72% {
            opacity: 1;
            transform: scale(1.12);
          }
          88%,
          100% {
            opacity: 0;
            transform: scale(0.6);
          }
        }

        @keyframes steamFloat {
          0%,
          15% {
            opacity: 0;
            transform: translateY(12px);
          }
          30%,
          72% {
            opacity: 0.85;
            transform: translateY(-8px);
          }
          88%,
          100% {
            opacity: 0;
            transform: translateY(-20px);
          }
        }

        @keyframes sparklePop {
          0%,
          18% {
            opacity: 0;
            transform: scale(0.3) rotate(0deg);
          }
          30%,
          68% {
            opacity: 1;
            transform: scale(1) rotate(20deg);
          }
          85%,
          100% {
            opacity: 0;
            transform: scale(0.3) rotate(45deg);
          }
        }

        .eyebrow {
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
          margin-bottom: 12px;
        }

        .bell-toast {
          min-height: 22px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.86rem;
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
          font-size: 0.78rem;
          color: var(--muted);
        }

        @media (max-width: 680px) {
          .nf-header,
          .nf-footer {
            padding: 16px 20px;
            flex-direction: column;
            gap: 8px;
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
