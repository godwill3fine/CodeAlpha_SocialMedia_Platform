export function Loader({ label = 'Loading', inline = false }: { label?: string; inline?: boolean }) {
  return (
    <div className={inline ? 'loader loader--inline' : 'loader'} role="status">
      <span className="loader__dot" aria-hidden="true" />
      <span className="loader__dot" aria-hidden="true" />
      <span className="loader__dot" aria-hidden="true" />
      <span className="visually-hidden">{label}</span>
    </div>
  );
}
