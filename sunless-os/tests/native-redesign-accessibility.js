// Async WKWebView body, not a standalone Node program. Use run_native.run with
// this filename and a fresh disposable store; native/main.swift expects {ok:true}.
// Example (from project root; launches the EXISTING bundled app):
// python3 -B -c 'import sys; sys.path.insert(0,"sunless-os/tests"); import run_native; run_native.run("native-redesign-accessibility.js")'
// The runner does not rebuild: results describe the bundled UI, not unbundled edits.
// No goals, bridge sends/receives, ledger fixtures, storage writes, or artifact opens.
// .focus() and .click() below test DOM focus and activation paths ONLY. No synthetic
// KeyboardEvent is used or represented as proof of native keyboard operation.
const $ = selector => document.querySelector(selector);
const assert = (value, message) => { if (!value) throw new Error(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const deadline = performance.now() + 14000;
const until = async (predicate, message) => {
  const end = Math.min(deadline, performance.now() + 4500);
  while (performance.now() < end) {
    if (predicate()) return;
    await wait(30);
  }
  throw new Error(message);
};
const checks = [], focusIndicators = [], deferredFocusIndicators = [];
const visible = node => {
  if (!node?.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  const style = getComputedStyle(node), rect = node.getBoundingClientRect();
  return style.display !== 'none' && style.visibility === 'visible' &&
    Number(style.opacity) > 0 && rect.width > 0 && rect.height > 0;
};
// This is a DOM name check, not the platform accessibility-name algorithm.
const name = node => {
  const ids = (node.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
  return (ids.length ? ids.map(id => document.getElementById(id)?.textContent || '').join(' ') :
    node.getAttribute('aria-label') || node.textContent || '').trim();
};
function button(node, label) {
  assert(node instanceof HTMLButtonElement, `${label}: expected a native button keyboard path`);
  assert(!node.disabled && node.tabIndex >= 0 && visible(node), `${label}: unavailable to sequential focus`);
  assert(name(node), `${label}: missing DOM accessible-name source`);
  assert(!node.querySelector('button,a[href],input,select,textarea,[tabindex="0"]'), `${label}: nested interactive control`);
}
async function focus(node, label) {
  assert(visible(node), `${label}: focus target is hidden or inert`);
  node.focus({preventScroll:true});
  await until(() => document.activeElement === node, `${label}: programmatic focus was lost`);
}
async function indicator(node, label) {
  await focus(node, label);
  // WebKit chooses :focus-visible from input modality. Never forge it with a
  // class, stylesheet rewrite, or synthetic key event. Report untested cases.
  if (!node.matches(':focus-visible')) { deferredFocusIndicators.push(label); return; }
  await until(() => {
    const style = getComputedStyle(node);
    return !['none','hidden'].includes(style.outlineStyle) && parseFloat(style.outlineWidth) >= 1 &&
      !['transparent','rgba(0, 0, 0, 0)'].includes(style.outlineColor);
  }, `${label}: focus-visible matched but no computed outline appeared`);
  focusIndicators.push(label);
}

await until(() => window.SunlessUI && window.SunlessCommand && window.SunlessQuickFind &&
  window.SunlessAtlas?.ready && window.SunlessCinema, 'Top-down public UI APIs or atlas artwork unavailable');
assert(document.body.classList.contains('topdown'), 'Expected the current top-down redesign');
assert(!document.querySelector('dialog[open]'), 'Start in a fresh isolated harness with no open dialog');
const ui = window.SunlessUI;
try {
// Normalize view-only state. Do not examine or replace the loaded work ledger.
ui.leaveWorkspace();
await until(() => visible($('.atlas-workspace[data-workspace="4"]')), 'Godgrave atlas control unavailable at native viewport');
const hubs = ui.getHubs();
assert(hubs.length === 6, 'Expected six public workspaces');
for (let id = 0; id < hubs.length; id++) {
  const atlas = $(`.atlas-workspace[data-workspace="${id}"]`);
  const rail = $(`#workspaceRail [data-room="${id}"]`);
  button(atlas, `Atlas ${hubs[id].name}`);
  button(rail, `Rail ${hubs[id].name}`);
  assert(name(atlas).includes(hubs[id].name) && name(rail).includes(hubs[id].name), 'Workspace name lost from control label');
}
const legacyRealm = $('#world > svg');
assert(legacyRealm?.getAttribute('aria-hidden') === 'true', 'Replaced realm SVG remains exposed');
assert([...legacyRealm.querySelectorAll('[tabindex]')].every(node => node.tabIndex < 0), 'Hidden legacy realm controls remain in tab order');
checks.push('Six atlas and rail destinations have named native buttons; replaced realm controls leave tab order');

const godgrave = $('.atlas-workspace[data-workspace="4"]');
await indicator(godgrave, 'Godgrave atlas button');
godgrave.click(); // Read-only navigation; NOT a simulated native Enter/Space press.
await until(() => ui.getWorkspace() === 4 && window.SunlessCinema.diagnostics.ready &&
  visible($('.film-actor[data-agent="3"]')), 'Godgrave room controls did not become available');
assert(document.activeElement === $('#backRealm'), 'Workspace entry did not focus Back to realm');
button($('#backRealm'), 'Back to realm');
const legacyRoom = $('#interior > svg');
assert(legacyRoom?.getAttribute('aria-hidden') === 'true', 'Replaced room SVG remains exposed');
assert([...legacyRoom.querySelectorAll('[tabindex]')].every(node => node.tabIndex < 0), 'Hidden legacy station controls remain in tab order');
checks.push('Workspace activation moves focus to Back; replaced room controls leave tab order');

const stations = [...document.querySelectorAll('.film-station')];
assert(stations.length === 3, 'Expected three inspectable Godgrave stations');
for (const [index, station] of stations.entries()) {
  const label = `Godgrave station ${index + 1}`;
  button(station, label);
  const descriptionIds = (station.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert(descriptionIds.length, `${label}: pointer cue lacks a description relationship`);
  const descriptions = descriptionIds.map(id => document.getElementById(id));
  assert(descriptions.every(node => node?.textContent.trim()), `${label}: missing descriptive text`);
  const cue = station.querySelector('.film-station-cue');
  assert(cue && descriptions.includes(cue), `${label}: hover information not linked to its keyboard control`);
  await indicator(station, label);
  if (station.matches(':focus-visible')) {
    await until(() => visible(cue) && Number(getComputedStyle(cue).opacity) > 0.9,
      `${label}: pointer cue did not appear on focus-visible`);
  }
  station.click();
  await until(() => !$('#panel').hidden && document.activeElement === $('#closePanel'), `${label}: inspection did not move focus to Close`);
  assert($('#panelContent h2')?.textContent.trim(), `${label}: inspection has no heading`);
  button($('#closePanel'), 'Close station inspection');
  $('#closePanel').click();
  assert($('#panel').hidden && document.activeElement === station, `${label}: closing inspection did not restore its opener`);
}
checks.push('Three station pointer cues have descriptions and focus-visible reveal checks when modality permits; inspection focus moves and returns');

const actor = $('.film-actor[data-agent="3"]');
button(actor, 'Fiend actor');
assert(name(actor).includes('Fiend'), 'Actor inspection button lost its identity');
await indicator(actor, 'Fiend actor');
actor.click();
await until(() => !$('#panel').hidden && document.activeElement === $('#closePanel'), 'Actor inspection did not focus Close');
assert($('#panelContent h2')?.textContent.trim() === 'Fiend', 'Actor button opened the wrong inspection');
$('#closePanel').click();
assert($('#panel').hidden && document.activeElement === actor, 'Actor inspection did not return focus to Fiend');
checks.push('Named actor inspection opens the intended details and restores opener focus');

const focusToggle = $('.film-focus-toggle'), stationGroup = $('.film-stations');
button(focusToggle, 'Focus view toggle');
await focus(focusToggle, 'Focus view toggle');
focusToggle.click();
assert(focusToggle.getAttribute('aria-pressed') === 'true' && stationGroup.inert, 'Focus view hides stations without removing keyboard access');
stations[0].focus({preventScroll:true});
assert(document.activeElement === focusToggle, 'An inert station stole focus in Focus view');
focusToggle.click();
assert(focusToggle.getAttribute('aria-pressed') === 'false' && !stationGroup.inert, 'Show controls did not restore stations');
await focus(stations[0], 'Station after Show controls');
checks.push('Focus view reports pressed state and makes hidden stations inert; Show controls restores focusability');

ui.leaveWorkspace();
await until(() => document.activeElement === godgrave && visible(godgrave), 'Returning to realm did not restore the Godgrave atlas button');
checks.push('Leaving the workspace restores the visible atlas destination');
window.SunlessCommand.open();
await until(() => document.activeElement === $('#workSearch') && visible($('#workSearch')), 'Command did not focus its search field');
assert($('#workSearch').labels?.length > 0, 'Command search is missing its label');
for (const filter of document.querySelectorAll('#workFilters button')) {
  button(filter, 'Work status filter');
  assert(['true','false'].includes(filter.getAttribute('aria-pressed')), 'Work status filter lacks pressed state');
}
const opener = $('#quickFindButton');
button(opener, 'Quick Find opener');
await indicator(opener, 'Quick Find opener');
opener.click();
await until(() => $('#quickFind').open && document.activeElement === $('#quickQuery'), 'Finder did not open and focus its combobox');
const query = $('#quickQuery'), dialog = $('#quickFind');
assert(dialog instanceof HTMLDialogElement && name(dialog), 'Finder must be a named native dialog');
assert(query.getAttribute('role') === 'combobox' && query.getAttribute('aria-expanded') === 'true', 'Finder combobox lacks expanded state');
assert(query.labels?.length > 0, 'Finder input lacks a label');
const list = document.getElementById(query.getAttribute('aria-controls'));
assert(list?.getAttribute('role') === 'listbox' && name(list), 'Finder combobox does not control a named listbox');
const selected = document.getElementById(query.getAttribute('aria-activedescendant'));
assert(selected && list.contains(selected) && selected.getAttribute('role') === 'option' &&
  selected.getAttribute('aria-selected') === 'true', 'Finder active descendant is not a selected result');
assert(list.querySelectorAll('[aria-selected="true"]').length === 1, 'Finder exposes multiple selected results');
assert($('#quickInstructions').textContent.includes('arrow keys') && $('#quickInstructions').textContent.includes('Enter'), 'Finder pointer-selectable options lack keyboard instructions');
assert($('#quickAnnouncement').getAttribute('aria-live') === 'polite', 'Finder result changes lack a live announcement');
await until(() => $('#quickAnnouncement').textContent.trim(), 'Finder opening did not announce result count');
button($('#quickClose'), 'Close finder');
$('#quickClose').click();
await until(() => !dialog.open && document.activeElement === opener, 'Closing finder did not restore its button opener');
assert(query.getAttribute('aria-expanded') === 'false' && !query.hasAttribute('aria-activedescendant'), 'Closed finder retained expanded/active-descendant state');
await focus($('#workSearch'), 'Command search before public finder API');
window.SunlessQuickFind.open();
await until(() => dialog.open && document.activeElement === query, 'Public finder API did not focus input');
window.SunlessQuickFind.close();
await until(() => !dialog.open && document.activeElement === $('#workSearch'), 'Public finder close did not restore original input');
checks.push('Command search and filters expose labels/state; finder modal, combobox, selected result, announcement and two opener-restoration paths');

// No state fixtures were needed: all interactions above are read-only navigation.
return {
  ok:true,
  checks,
  computedFocusOutlines:focusIndicators,
  focusVisibilityDeferredToNativeKeyboard:deferredFocusIndicators,
  nativeKeyboardEventsTested:false,
  fixtureRecordsInjected:0,
  ledgerWrites:0,
  limitations:[
    'Programmatic focus and click do not verify physical Tab/Shift-Tab order, Enter/Space activation, Escape, shortcuts, arrow navigation or modal focus trapping.',
    'When WebKit does not match :focus-visible, outline and station cue visibility checks are explicitly deferred; native keyboard testing remains required.',
    'Computed outlines do not establish contrast, occlusion, clipping or visual quality; no screen-reader/accessibility-tree audit was performed.',
    'Covers the default native desktop viewport, six realm destinations and Godgrave details; compact layouts, other room contents, live refresh focus and work-record drill-down are outside this test.',
    'No live records, goals, approvals or artifact actions are exercised. The existing app bundle must contain the intended redesign before a future native run.'
  ]
};
} finally {
  // The disposable harness starts fresh. Release dialogs and room animation on
  // success AND assertion failure; no fixture or application work state exists
  // to restore. Allow the dialog close handler to restore focus before leaving.
  window.SunlessQuickFind.close();
  await wait(50);
  ui.closePanel();
  ui.leaveWorkspace();
  window.SunlessCommand.hide();
  $('#viewRealm')?.focus({preventScroll:true});
}
