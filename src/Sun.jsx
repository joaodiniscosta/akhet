/** The sun on the horizon, as in the mark. It says that something is on its way. index.html has the same drawing for the first moment. */
export default function Sun() {
  return (
    <svg className="sun" viewBox="-60 -40 120 80" width="120" height="80" aria-hidden="true">
      <svg x="-60" y="-40" width="120" height="40" viewBox="-60 -40 120 40">
        <circle r="20" />
      </svg>
      <path d="M-19 1a19 19 0 0 0 38 0" />
    </svg>
  );
}
