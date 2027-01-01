/*
 * The OwnAI Studio mark: a speech bubble that is also an owl, with a play arrow as its beak.
 * public/icon.svg and the favicon show the same drawing on a tile.
 */
export default function Logo({ className }) {
  return (
    <svg
      viewBox="8 6 48 56"
      className={className}
      aria-hidden="true"
    >
      <path
        fill="var(--app-accent)"
        d="M11 8C17 8 22 12 26 14H38C42 12 47 8 53 8c1.6 0 2.1 1.5 1.7 3C54 14 54 17 54 21V38A15 15 0 0 1 39 53H25l-9.5 6.5A1.8 1.8 0 0 1 12.7 58V47A15 15 0 0 1 10 38V21c0-4 0-7-.7-10C8.9 9.5 9.4 8 11 8Z"
      />

      <g fill="#fff1d0">
        <circle cx="22.3" cy="27.5" r="9.7" />
        <circle cx="41.7" cy="27.5" r="9.7" />
      </g>

      <g fill="#1a1d3a">
        <circle cx="23.3" cy="27.5" r="4.8" />
        <circle cx="40.7" cy="27.5" r="4.8" />
        <path
          d="M29 37.3v8.8l7.3-4.4Z"
          stroke="#1a1d3a"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}
