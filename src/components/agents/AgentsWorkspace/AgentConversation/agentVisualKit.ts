export const AGENT_VISUAL_KIT_CSS = `
*,*::before,*::after{box-sizing:border-box}
body{font-family:var(--font-ui);line-height:1.5;padding:1rem}
h1,h2,h3,h4,p{margin:0 0 .75rem}
h1{font-size:1.5rem;font-weight:650}
h2{font-size:1.25rem;font-weight:650}
h3{font-size:1.05rem;font-weight:600}
a{color:var(--app-accent)}
.arc-muted{color:var(--app-muted)}
.arc-note{color:var(--app-muted);font-size:.833rem}
.arc-num{font-family:var(--font-code);font-variant-numeric:tabular-nums;text-align:right}
.arc-card,.arc-panel{background:var(--app-surface);border:1px solid var(--app-border);border-radius:.75rem;padding:1rem}
.arc-card+.arc-card{margin-top:.75rem}
.arc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(9rem,1fr));gap:.75rem}
.arc-row{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap}
.arc-stat{background:var(--app-surface);border:1px solid var(--app-border-subtle);border-radius:.625rem;padding:.875rem;display:flex;flex-direction:column;gap:.25rem;min-width:0}
.arc-stat-label{color:var(--app-muted);font-size:.75rem;text-transform:uppercase;letter-spacing:.04em}
.arc-stat-value{font-size:1.5rem;font-weight:650;line-height:1.15;font-variant-numeric:tabular-nums}
.arc-stat-delta{font-size:.75rem;font-weight:600;color:var(--app-secondary)}
.arc-stat-delta[data-tone="success"],.arc-badge[data-tone="success"]{color:var(--app-success)}
.arc-stat-delta[data-tone="warning"],.arc-badge[data-tone="warning"]{color:var(--app-warning)}
.arc-stat-delta[data-tone="error"],.arc-badge[data-tone="error"]{color:var(--app-error)}
.arc-stat-delta[data-tone="muted"],.arc-stat-delta[data-tone="accent"],.arc-badge[data-tone="muted"],.arc-badge[data-tone="accent"]{color:var(--app-accent)}
.arc-table{width:100%;border-collapse:collapse;font-size:.875rem}
.arc-table th,.arc-table td{padding:.5rem .625rem;border-bottom:1px solid var(--app-border-subtle);text-align:left;vertical-align:top}
.arc-table th{color:var(--app-muted);font-size:.75rem;font-weight:600;text-transform:uppercase;letter-spacing:.03em}
.arc-table tbody tr:hover{background:var(--app-hover)}
.arc-table tr:last-child td{border-bottom:0}
.arc-badge{display:inline-flex;align-items:center;gap:.25rem;padding:.125rem .5rem;border-radius:999px;font-size:.75rem;font-weight:600;line-height:1.4;background:var(--app-raised);border:1px solid var(--app-border-subtle);color:var(--app-secondary)}
.arc-badge[data-tone="success"]{background:color-mix(in srgb,var(--app-success) 14%,transparent);border-color:color-mix(in srgb,var(--app-success) 35%,transparent)}
.arc-badge[data-tone="warning"]{background:color-mix(in srgb,var(--app-warning) 16%,transparent);border-color:color-mix(in srgb,var(--app-warning) 35%,transparent)}
.arc-badge[data-tone="error"]{background:color-mix(in srgb,var(--app-error) 14%,transparent);border-color:color-mix(in srgb,var(--app-error) 35%,transparent)}
.arc-badge[data-tone="accent"]{background:color-mix(in srgb,var(--app-accent) 14%,transparent);border-color:color-mix(in srgb,var(--app-accent) 35%,transparent)}
.arc-callout{border-left:3px solid var(--app-accent);background:var(--app-raised);border-radius:.375rem;padding:.75rem .875rem;margin:.75rem 0;color:var(--app-secondary)}
.arc-callout[data-tone="success"]{border-left-color:var(--app-success)}
.arc-callout[data-tone="warning"]{border-left-color:var(--app-warning)}
.arc-callout[data-tone="error"]{border-left-color:var(--app-error)}
.arc-callout[data-tone="muted"]{border-left-color:var(--app-muted)}
.arc-progress{height:.5rem;background:var(--app-raised);border-radius:999px;overflow:hidden}
.arc-progress-bar{height:100%;background:var(--app-accent);border-radius:inherit;min-width:2px}
.arc-bars{display:flex;align-items:flex-end;gap:.375rem;height:8rem;padding-top:.5rem;border-bottom:1px solid var(--app-border)}
.arc-bar{flex:1 1 0;min-width:.5rem;background:var(--app-accent);border-radius:.25rem .25rem 0 0;opacity:.85}
.arc-bar:hover{opacity:1}
`.trim();
