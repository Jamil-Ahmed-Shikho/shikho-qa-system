// Call Library styles: brand tokens only (root layout), so dark mode follows.
export const LIBRARY_CSS = `
.lib { max-width: 920px; margin: 0 auto; }
.lib h1 { font-family: var(--font-display); font-size: 24px; font-weight: 600; margin: 0 0 4px; color: var(--text-primary); }
.lib-sub { font-size: 13.5px; color: var(--text-muted); margin: 0 0 18px; line-height: 1.6; }
.lib-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
.lib-card { background: var(--paper); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 18px; margin-bottom: 12px; }
.lib-input { width: 100%; min-height: 42px; padding: 9px 12px; font-size: 14px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--paper); color: var(--text-primary); }
.lib-input:focus { border-color: var(--brand); }
.lib-search { position: relative; }
.lib-search i { position: absolute; left: 13px; top: 50%; transform: translateY(-50%); color: var(--text-muted); font-size: 17px; }
.lib-search input { padding-left: 38px; }
.lib-filters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 10px; }
.lib-chips { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0 0; }
.lib-chip { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 7px 14px; font-size: 13px; font-weight: 600; border-radius: var(--radius-pill); border: 1px solid var(--border); background: var(--paper); color: var(--text-secondary); text-decoration: none; cursor: pointer; }
.lib-chip[aria-pressed="true"], .lib-chip[aria-current="page"] { background: var(--brand); border-color: var(--brand); color: #fff; }
.lib-btn { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 42px; padding: 9px 18px; font-size: 13.5px; font-weight: 600; border-radius: var(--radius-pill); border: 1px solid var(--border-strong); background: var(--paper); color: var(--text-primary); cursor: pointer; text-decoration: none; }
.lib-btn-primary { background: var(--brand); border-color: var(--brand); color: #fff; }
.lib-btn:disabled { opacity: .5; cursor: not-allowed; }
.lib-tag { font-size: 12px; font-weight: 600; padding: 4px 11px; border-radius: var(--radius-pill); background: var(--brand-light); color: var(--text-primary); }
.lib-tag-soft { background: var(--surface-1); color: var(--text-secondary); font-weight: 500; }
.lib-pill { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: var(--radius-pill); background: var(--surface-1); color: var(--text-secondary); white-space: nowrap; }
.lib-pill-warn { background: var(--highlight-light); color: var(--text-primary); }
.lib-pill-ok { background: var(--status-green-light); color: var(--status-green); }
.lib-pill-low { background: var(--alert-light); color: var(--alert); }
.lib-clip-top { display: flex; gap: 12px; align-items: flex-start; }
.lib-avatar { flex: none; width: 42px; height: 42px; border-radius: 50%; background: var(--accent); color: #fff; font-weight: 700; font-size: 14px; display: flex; align-items: center; justify-content: center; }
.lib-note { font-size: 14px; margin: 10px 0 12px; line-height: 1.6; border-left: 3px solid var(--accent); padding-left: 11px; }
.lib-step { display: flex; align-items: center; gap: 10px; font-size: 14.5px; font-weight: 600; margin: 0 0 12px; }
.lib-step span { width: 26px; height: 26px; border-radius: 50%; background: var(--brand); color: #fff; font-size: 13px; display: flex; align-items: center; justify-content: center; }
.lib-label { display: block; font-size: 13px; font-weight: 600; margin: 0 0 6px; }
.lib-marks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
.lib-marks > div { display: flex; gap: 8px; }
.lib-marks .lib-input { width: 84px; text-align: center; }
.lib-marks .lib-btn { flex: 1; }
.lib-group { font-size: 11.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--text-muted); margin: 14px 0 0; }
.lib-meter { height: 8px; border-radius: var(--radius-pill); background: var(--surface-1); overflow: hidden; }
.lib-meter div { height: 100%; border-radius: var(--radius-pill); background: linear-gradient(90deg, var(--brand), var(--accent)); }
.lib-row { display: grid; grid-template-columns: minmax(0, 1fr) 140px 150px; gap: 14px; align-items: center; padding: 12px 0; border-top: 1px solid var(--border); font-size: 13.5px; }
.lib-empty { text-align: center; padding: 36px 20px; color: var(--text-muted); font-size: 14px; }
.lib-empty i { display: block; font-size: 34px; color: var(--brand); margin-bottom: 8px; }
.lib-shelf { display: flex; align-items: center; gap: 8px; font-family: var(--font-display); font-size: 17px; font-weight: 600; margin: 18px 0 10px; }
.lib-shelf i { color: var(--accent); }
.lib-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
.lib-panel { margin-top: 10px; padding: 12px; background: var(--surface-0); border-radius: var(--radius-md); border: 1px solid var(--border); }
.lib-people { max-height: 220px; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 2px 10px; margin-top: 10px; }
.lib-people label { display: flex; gap: 8px; align-items: center; min-height: 32px; font-size: 13.5px; cursor: pointer; }
.lib-people small { color: var(--text-muted); }
.lib-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.lib-table-wrap { overflow-x: auto; }
.lib-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.lib-table th { text-align: left; font-size: 12px; font-weight: 600; color: var(--text-muted); padding: 0 10px 8px 0; }
.lib-table td { padding: 8px 10px 8px 0; border-top: 1px solid var(--border); vertical-align: top; }
@media (max-width: 640px) {
  .lib-card { padding: 14px; }
  .lib-filters { grid-template-columns: 1fr; }
  .lib-marks { grid-template-columns: 1fr; }
  .lib-row { grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; }
  .lib-row .lib-meter { grid-column: 1 / -1; order: 3; }
  .lib-save { width: 100%; }
}
`
