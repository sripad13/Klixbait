import { memo } from "react";
// A made-up face picked from the random session id. It says nothing about the real visitor.
const TINTS = ["#ffe3d3", "#dff3e4", "#fff0c2", "#e2e6ff", "#ffdfe8", "#d8f1f5", "#efe2ff"];
const INK = "#191b2e";
const HAIR = [
  <path key="0" d="M9 19C8 9 15 6 21 7c7 0 11 5 10 12-3-1-5-3-6-6-3 3-9 5-16 6Z" fill={INK} />,
  <path key="1" d="M8 31C6 15 10 6 20 6s14 9 12 25h-4c1-6 1-11-1-15-5 1-10 0-13-3-2 5-3 10-2 18Z" fill={INK} />,
  <g key="2" fill={INK}><circle cx="13" cy="12" r="5" /><circle cx="20" cy="9" r="5.5" /><circle cx="27" cy="12" r="5" /><circle cx="10" cy="18" r="3" /><circle cx="30" cy="18" r="3" /></g>,
  <g key="3" fill={INK}><circle cx="20" cy="6" r="4" /><path d="M10 19c-1-8 4-11 10-11s11 3 10 11c-4-5-16-5-20 0Z" /></g>,
  <path key="4" d="M9 17c0-7 5-10 11-10s11 3 11 10l4 1c0 2-26 2-26-1Z" fill="#4b4ded" />,
  <path key="5" d="M10 18c0-8 5-11 11-10 6 0 9 4 9 10l-3-4-3 2-4-3-4 3-3-2Z" fill="#8a4b2c" />,
];
const EXTRA = [
  null, null,
  <g key="g" fill="none" stroke={INK} strokeWidth="1.3"><circle cx="16.3" cy="20.5" r="3" /><circle cx="23.7" cy="20.5" r="3" /><path d="M19.3 20.5h1.4" /></g>,
  <path key="b" d="M13 24c1 7 13 7 14 0-3 2-11 2-14 0Z" fill={INK} />,
];
function hash(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return (h ^ (h >>> 13)) >>> 0; }
export const Avatar = memo(function Avatar({ id }: { id: string }) {
  const h = hash(id); const extra = (h >>> 11) % EXTRA.length;
  return <svg className="face" viewBox="0 0 40 40" aria-hidden="true">
    <rect width="40" height="40" fill={TINTS[h % TINTS.length]} />
    <path d="M7 41c0-8 6-10 13-10s13 2 13 10Z" fill={INK} />
    <path d="M17 26h6v6c0 2-6 2-6 0Z" fill="#fff" />
    <ellipse cx="20" cy="20" rx="8.5" ry="9.5" fill="#fff" stroke={INK} strokeWidth="1.3" />
    {HAIR[(h >>> 5) % HAIR.length]}
    <circle cx="16.6" cy="20.5" r="1.1" fill={INK} /><circle cx="23.4" cy="20.5" r="1.1" fill={INK} />
    {extra !== 3 && <path d="M17 25c1.5 1.6 4.5 1.6 6 0" fill="none" stroke={INK} strokeWidth="1.3" strokeLinecap="round" />}
    {EXTRA[extra]}
  </svg>;
});
