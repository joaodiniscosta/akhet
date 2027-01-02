/** The figures around the headline, and the key to the drawing under them. */
export default function Figures({ items, second = false }) {
  return (
    <div className="figures">
      <dl>
        {items.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            {/* a new key when the dash becomes a figure, so it fades in */}
            <dd key={value === '–'}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="key">
        <span>
          <i className="swatch" />
          Could leave
        </span>
        {second && (
          <span>
            <i className="swatch is-second" />
            Second way out
          </span>
        )}
        <span>
          <i className="swatch is-held" />
          Can’t leave
        </span>
      </p>
    </div>
  );
}
