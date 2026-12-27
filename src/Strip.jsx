/** The horizon again, over time: one column a day. Height is how large an exit worked on the worst measurement of that day. */
export default function Strip({ exit }) {
  const of = Math.max(1, exit.of ?? 4);
  const part = (n) => Math.min(1, n / of);
  return (
    <div
      className="strip"
      role="img"
      aria-label={
        exit.open === null
          ? 'Not measured yet'
          : `A $100,000 exit worked in ${Math.round(exit.open * 100)}% of the measurements over ${exit.measured} days`
      }
    >
      {exit.days.map((d, i) =>
        d ? (
          <span key={i} style={{ '--share': part(d.usual), '--second': part(d.either) - part(d.usual) }}>
            <i />
            <b />
          </span>
        ) : (
          <span key={i} className="gap" />
        ),
      )}
    </div>
  );
}
