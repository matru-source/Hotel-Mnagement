'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';

const TOTAL_FRAMES = 40;
const FPS = 22;
const FRAME_DURATION = 1000 / FPS;

function frameSrc(index: number) {
  return `/404-frames/ezgif-frame-${String(index + 1).padStart(3, '0')}.jpg`;
}

const BELL_QUIPS = [
  'Ding! Concierge says: "Suite 404 is currently occupied by a runaway croissant."',
  'Ding! Head Chef says: "We checked the oven twice—this page is not on tonight’s tasting menu."',
  'Ding! Bellhop Cat meows politely and points toward the Lobby.',
  'Ding! Room Supervisor reports: "Bed is made, towels folded, URL still missing."',
];

export default function NotFoundPage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [quipIndex, setQuipIndex] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    const loadedImages: HTMLImageElement[] = new Array(TOTAL_FRAMES);
    let readyCount = 0;

    const drawFrame = (img: HTMLImageElement) => {
      const canvas = canvasRef.current;
      if (!canvas || !img.complete || img.naturalWidth === 0) return;
      if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;

      // Slight 2% edge crop to remove outer border artifacts
      const cropX = w * 0.02;
      const cropY = h * 0.02;
      const cropW = w * 0.96;
      const cropH = h * 0.96;

      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, w, h);

      // Tightly erase only the two bottom-right Gemini sparkle watermarks without touching the cat
      ctx.globalCompositeOperation = 'destination-out';
      const eraseStar = (cx: number, cy: number, r: number) => {
        const g = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r);
        g.addColorStop(0, 'rgba(0, 0, 0, 1)');
        g.addColorStop(0.65, 'rgba(0, 0, 0, 0.9)');
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      };
      eraseStar(w * 0.915, h * 0.84, w * 0.042);
      eraseStar(w * 0.96, h * 0.92, w * 0.055);
      ctx.globalCompositeOperation = 'source-over';
    };

    // Ping-pong sequence (0..39..1) for seamless continuous motion with zero jump
    const sequence: number[] = [];
    for (let i = 0; i < TOTAL_FRAMES; i++) sequence.push(i);
    for (let i = TOTAL_FRAMES - 2; i >= 1; i--) sequence.push(i);

    let seqPos = 0;
    let lastTime = 0;

    const animate = (now: number) => {
      if (cancelled) return;
      if (now - lastTime >= FRAME_DURATION) {
        lastTime = now;
        const idx = sequence[seqPos];
        const img = loadedImages[idx];
        if (img && img.complete && img.naturalWidth > 0) {
          drawFrame(img);
        }
        seqPos = (seqPos + 1) % sequence.length;
      }
      rafId = window.requestAnimationFrame(animate);
    };

    for (let i = 0; i < TOTAL_FRAMES; i++) {
      const img = new window.Image();
      img.decoding = 'async';
      img.onload = () => {
        readyCount += 1;
        if (i === 0 && !cancelled) {
          drawFrame(img);
        }
        if (readyCount === TOTAL_FRAMES && !cancelled) {
          lastTime = performance.now();
          rafId = window.requestAnimationFrame(animate);
        }
      };
      img.src = frameSrc(i);
      loadedImages[i] = img;
    }

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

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
        <div className="stage-wrapper" onClick={ringBell} title="Click to ring the concierge bell!">
          <canvas
            ref={canvasRef}
            className="base-artwork"
            style={{
              mixBlendMode: 'multiply',
              filter: 'brightness(1.18) contrast(1.06)',
              WebkitMaskImage:
                'linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%), linear-gradient(to bottom, transparent 0%, black 12%, black 85%, transparent 100%)',
              WebkitMaskComposite: 'source-in',
              maskImage:
                'linear-gradient(to right, transparent 0%, black 14%, black 86%, transparent 100%), linear-gradient(to bottom, transparent 0%, black 12%, black 85%, transparent 100%)',
              maskComposite: 'intersect',
            }}
            aria-label="Animated hotel chef and bellhop uncovering a 404 pastry"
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
            : 'Tip: Click the scene to ring the concierge bell.'}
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
          max-width: 780px;
          aspect-ratio: 16 / 9;
          margin-bottom: 12px;
          user-select: none;
          cursor: pointer;
        }

        .base-artwork {
          width: 100%;
          height: 100%;
          display: block;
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
