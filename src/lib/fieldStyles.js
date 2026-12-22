// Shared input styling for task fields.
// Inputs sit on the portal surface colour (flips with light/dark via the CSS variables in
// tailwind.config.js) with a soft focus ring. Without an explicit background, dark mode let
// the browser paint its own taupe default behind textareas and date pickers.
export const FIELD_CLS = 'bg-surface text-slate-800 placeholder:text-slate-400 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20 transition-shadow'
