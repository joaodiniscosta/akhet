/** The figures around the headline, and the key to the drawing under them. */
export default function Figures({ items }) {
  return (
    <div className="figures">
      <dl>{items.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <p className="key"><span><i className="swatch" />Could leave</span><span><i className="swatch is-held" />Can’t leave</span></p>
    </div>
  );
}
