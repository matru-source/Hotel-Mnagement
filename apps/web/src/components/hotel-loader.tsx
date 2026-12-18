'use client';

import React from 'react';

export function HotelLoader({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center p-4 gap-2">
      <svg
        viewBox="0 0 360 240"
        width="240"
        height="160"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label={label}
      >
        <defs>
          <linearGradient id="tailFade" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#24312c" stopOpacity="0.12" />
            <stop offset="22%" stopColor="#24312c" stopOpacity="1" />
            <stop offset="100%" stopColor="#24312c" stopOpacity="1" />
          </linearGradient>
        </defs>

        <path
          className="hotel-silhouette-line"
          d="M 15 210 L 82 210 L 82 184 L 112 177 L 112 118 L 135 108 L 135 168 L 130 168 L 130 92 L 172 74 L 172 171 L 181 172 L 181 62 L 148 76 L 148 106 L 148 70 L 182 54 L 216 68 L 216 82 L 272 98 L 272 105 L 216 90 L 216 176 L 204 175 L 204 88 L 216 82 L 286 102 L 286 111 L 216 92 L 216 104 L 295 125 L 295 131 L 216 110 L 216 178 L 226 176 L 226 120 L 234 122 L 234 174 L 244 172 L 244 125 L 252 127 L 252 170 L 262 168 L 262 130 L 270 132 L 270 170 L 280 172 L 280 135 L 288 137 L 288 176 L 260 170 L 224 178 L 224 210 L 212 210 L 212 186 L 190 185 L 190 210 L 182 210 L 182 184 L 158 183 L 158 210 L 146 210 L 146 176 L 112 182 L 112 210 L 138 210 L 232 210 L 232 188 L 264 192 L 264 210 L 294 210 L 294 206 L 272 206 L 272 185 L 298 180 L 298 210 L 304 210 L 304 174 L 260 166 L 260 210 L 254 210 L 254 176 L 310 186 L 310 206 L 294 206 L 294 210 L 345 210"
        />
      </svg>
      {label && (
        <span className="font-mono text-xs text-light-on-surface-variant">{label}</span>
      )}
      <style jsx>{`
        .hotel-silhouette-line {
          stroke: url(#tailFade);
          stroke-width: 1.8;
          stroke-linecap: round;
          stroke-linejoin: round;
          stroke-dasharray: 2970;
          stroke-dashoffset: 2970;
          animation: drawHotelLoop 1.8s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite;
        }

        @keyframes drawHotelLoop {
          0% {
            stroke-dashoffset: 2970;
          }
          50% {
            stroke-dashoffset: 0;
          }
          100% {
            stroke-dashoffset: -2970;
          }
        }
      `}</style>
    </div>
  );
}
