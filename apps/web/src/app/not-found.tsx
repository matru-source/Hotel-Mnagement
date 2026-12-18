'use client';

import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <div className="not-found-root">
      <header className="nf-header">
        <div className="nf-brand">Grand Horizon &amp; Kitchen</div>
        <div className="nf-badge">Error 404 &bull; Off the Menu</div>
      </header>

      <main className="nf-main">
        <div className="nf-illustration-wrap">
          <img
            src="/404-hotel.jpg"
            alt="Chef and bellhop uncovering a 404 pastry under a silver cloche"
          />
        </div>

        <div className="nf-eyebrow">Room &amp; Table Not Found</div>
        <h1 className="nf-h1">
          Looks like this dish—and this page—vanished from the menu.
        </h1>
        <p className="nf-p">
          Our head chef baked a fresh 404 by mistake, and the concierge misplaced the room key.
          Let us escort you back to the lobby or our dining room.
        </p>

        <div className="nf-actions">
          <Link href="/" className="nf-btn-primary">
            Return to Lobby
          </Link>
          <Link href="/#meals" className="nf-btn-secondary">
            View Dining Menu
          </Link>
          <Link href="/rooms" className="nf-btn-secondary">
            Book a Stay
          </Link>
        </div>
      </main>

      <footer className="nf-footer">
        <span>Suite 404 &mdash; Unlisted Floor</span>
        <span>24/7 Front Desk &amp; Table Reservations</span>
      </footer>

      <style jsx>{`
        .not-found-root {
          --bg-canvas: #faf8f4;
          --primary: #24312c;
          --primary-hover: #34463f;
          --gold: #c8a258;
          --muted: #5f6b66;
          --border: rgba(36, 49, 44, 0.14);
          background-color: var(--bg-canvas);
          color: var(--primary);
          font-family: 'Georgia', 'Times New Roman', serif;
          min-height: 100vh;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }

        .nf-header {
          padding: 22px 48px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 1px solid var(--border);
        }

        .nf-brand {
          font-size: 1rem;
          letter-spacing: 0.22em;
          text-transform: uppercase;
          font-weight: bold;
        }

        .nf-badge {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.75rem;
          letter-spacing: 0.12em;
          text-transform: uppercase;
          padding: 6px 14px;
          border: 1px solid var(--primary);
          border-radius: 999px;
          color: var(--primary);
        }

        .nf-main {
          max-width: 820px;
          width: 100%;
          margin: 0 auto;
          padding: 28px 24px 44px;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
        }

        .nf-illustration-wrap {
          width: 100%;
          max-width: 520px;
          margin-bottom: 12px;
          position: relative;
        }

        .nf-illustration-wrap img {
          width: 100%;
          height: auto;
          display: block;
          mix-blend-mode: multiply;
          animation: gentleFloat 5s ease-in-out infinite;
        }

        .nf-eyebrow {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.78rem;
          letter-spacing: 0.22em;
          text-transform: uppercase;
          color: var(--gold);
          font-weight: 700;
          margin-bottom: 10px;
        }

        .nf-h1 {
          font-size: clamp(1.85rem, 3.8vw, 2.75rem);
          font-weight: normal;
          line-height: 1.18;
          margin-bottom: 14px;
        }

        .nf-p {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 1.02rem;
          line-height: 1.65;
          color: var(--muted);
          max-width: 540px;
          margin-bottom: 28px;
        }

        .nf-actions {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 14px;
        }

        :global(.nf-btn-primary),
        :global(.nf-btn-secondary) {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.82rem;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          text-decoration: none;
          padding: 15px 28px;
          border-radius: 6px;
          font-weight: 600;
          transition: all 0.2s ease;
        }

        :global(.nf-btn-primary) {
          background-color: var(--primary);
          color: #ffffff;
          border: 1px solid var(--primary);
        }

        :global(.nf-btn-primary:hover) {
          background-color: var(--primary-hover);
          transform: translateY(-2px);
          box-shadow: 0 8px 20px rgba(36, 49, 44, 0.18);
        }

        :global(.nf-btn-secondary) {
          background-color: transparent;
          color: var(--primary);
          border: 1px solid var(--primary);
        }

        :global(.nf-btn-secondary:hover) {
          background-color: rgba(36, 49, 44, 0.06);
          transform: translateY(-2px);
        }

        .nf-footer {
          padding: 18px 48px;
          border-top: 1px solid var(--border);
          display: flex;
          justify-content: space-between;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          font-size: 0.8rem;
          color: var(--muted);
        }

        @keyframes gentleFloat {
          0%,
          100% {
            transform: translateY(0px);
          }
          50% {
            transform: translateY(-5px);
          }
        }

        @media (max-width: 640px) {
          .nf-header,
          .nf-footer {
            padding: 16px 20px;
            flex-direction: column;
            gap: 10px;
            text-align: center;
          }
          :global(.nf-btn-primary),
          :global(.nf-btn-secondary) {
            width: 100%;
          }
        }
      `}</style>
    </div>
  );
}
