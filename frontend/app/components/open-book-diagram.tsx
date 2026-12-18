export default function OpenBookDiagram() {
  return (
    <svg id="diagram" className="art" viewBox="0 0 510 200" role="img" aria-label="Two paths with two edges each: A to B to D, and A to C to D." xmlns="http://www.w3.org/2000/svg">
    <defs><marker id="arrow" markerWidth="11" markerHeight="11" refX="10" refY="5.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0 0 L11 5.5 L0 11Z" fill="#291911"/></marker></defs>
    <g stroke="currentColor" strokeWidth="2.6" fill="none" markerEnd="url(#arrow)"><path d="M88 90L212 38"/><path d="M270 38L419 90"/><path d="M88 110L212 162"/><path d="M270 162L419 110"/></g>
    <g fill="#fffaf1" stroke="currentColor" strokeWidth="2.6"><circle cx="57" cy="100" r="31"/><circle cx="241" cy="31" r="29"/><circle cx="241" cy="169" r="29"/><circle cx="450" cy="100" r="31"/></g>
    <g fill="currentColor" textAnchor="middle" fontFamily="Georgia,serif" fontStyle="italic" fontSize="29"><text x="57" y="110">A</text><text x="241" y="41">B</text><text x="241" y="179">C</text><text x="450" y="110">D</text></g>
   </svg>
  );
}
