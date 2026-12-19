/** Layered 2.5D stadium: sky, light towers with beams, crowd tiers, LED rim, stage floor. Pure SVG/CSS. */
export function Backdrop({ hot }: { hot: boolean }) {
  return (
    <div className={`backdrop ${hot ? 'hot' : ''}`} aria-hidden="true">
      <div className="layer sky" />
      <div className="layer beams">
        <i style={{ left: '8%' }} /><i style={{ left: '30%' }} /><i style={{ left: '70%' }} /><i style={{ left: '92%' }} />
      </div>
      <div className="layer towers">
        {[8, 30, 70, 92].map((x) => (
          <span key={x} style={{ left: `${x}%` }}><b /><b /><b /><b /></span>
        ))}
      </div>
      <div className="layer crowd far" />
      <div className="layer crowd near" />
      <div className="layer rim" />
      <div className="layer pitch" />
      <div className="layer vignette" />
    </div>
  );
}
