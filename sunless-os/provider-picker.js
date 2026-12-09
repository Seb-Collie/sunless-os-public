(function () {
  'use strict';

  var HELP = {
    auto: 'Sunless chooses the provider. For text-only work, it may send your prompt to Grok Build without sharing workspace files.',
    codex: 'Delegates to the selected workspaces.',
    'grok-build':
      'Only your prompt is sent to Grok Build. It returns text—no workspace files, tools, or delegation.',
  };
  var LABELS = { auto: 'Automatic', codex: 'Codex', 'grok-build': 'Grok Build' };
  var ORDER = ['auto', 'codex', 'grok-build'];
  var instances = new WeakMap();

  function normalize(value) {
    return value === 'grok-build' || value === 'codex' ? value : 'auto';
  }

  function mountPreview(form, setProvider, startOpen) {
    var goal = form.querySelector('#missionGoal');
    var workspaces = form.querySelector('fieldset');
    if (!goal || !workspaces) return null;
    workspaces.id = workspaces.id || 'spireWorkspaces';

    var root = document.createElement('details');
    root.id = 'spireDelegationPreview';
    root.className = 'spire-delegation-preview';
    root.open = startOpen;
    root.innerHTML = '<summary>Delegation preview <span class="spire-preview-provider"></span></summary>' +
      '<div class="spire-preview-content"><p class="spire-preview-permissions"></p>' +
      '<p class="spire-preview-workspaces"></p><p class="spire-preview-note"></p>' +
      '<button id="spireChooseCodex" type="button">Choose Codex</button></div>';
    goal.after(root);
    var mode = root.querySelector('.spire-preview-provider');
    var permissions = root.querySelector('.spire-preview-permissions');
    var destinations = root.querySelector('.spire-preview-workspaces');
    var note = root.querySelector('.spire-preview-note');
    var choose = root.querySelector('#spireChooseCodex');
    choose.setAttribute('aria-controls', workspaces.id);

    function render(provider) {
      var inputs = Array.from(workspaces.querySelectorAll('input[name="destination"]'));
      var name = function (input) { return input.closest('label')?.textContent.trim() || ''; };
      var selection = inputs.filter(function (input) { return input.checked; }).map(name).filter(Boolean);
      var defaults = inputs.map(name).filter(Boolean);
      mode.textContent = LABELS[provider];
      choose.hidden = provider === 'codex';
      if (provider === 'grok-build') {
        permissions.textContent = 'If you send, Grok Build receives your prompt only. It returns text without workspace files, tools or delegation.';
        destinations.textContent = 'Any saved Codex workspace selection stays in your draft. It is not sent to Grok Build.';
        note.textContent = 'Preview only. Nothing is sent here.';
      } else if (provider === 'codex') {
        permissions.textContent = 'If you send, Codex can use workspace tools and Sunless delegates to the selected workspaces. Existing approvals still apply.';
        destinations.textContent = selection.length ? 'Delegation destinations: ' + selection.join(', ') + '.'
          : 'No workspaces selected. Choose at least one below before sending. Explicit Codex does not use the default set.';
        note.textContent = 'Preview only. Nothing is sent here.';
      } else {
        permissions.textContent = 'If you send, Automatic may choose Grok Build (prompt only, no workspace tools) or Codex (workspace tools and delegation).';
        destinations.textContent = selection.length ? 'If Codex is chosen: ' + selection.join(', ') + '.'
          : 'No workspaces selected. If Automatic chooses Codex, it uses the default set: ' + defaults.join(', ') + '.';
        note.textContent = 'This preview does not choose or test a provider. Command records the actual choice when the runtime handles the goal.';
      }
    }
    choose.addEventListener('click', function (event) {
      if (!event.isTrusted || !root.open || !form.contains(root) || !setProvider('codex')) return;
      var target = workspaces.querySelector('input[name="destination"]') || root.querySelector('summary');
      target?.focus();
    });
    return { root: root, workspaces: workspaces, render: render };
  }

  function mount(form, options) {
    if (!form || typeof form.insertBefore !== 'function') {
      throw new TypeError('SunlessProviderPicker.mount requires a form element');
    }
    var opts = options && typeof options === 'object' ? options : {};
    var prior = instances.get(form);
    var previewWasOpen = prior?.preview?.root.open === true;
    if (prior) {
      prior.root.remove();
      if (prior.preview) {
        form.removeEventListener('input', prior.onWorkspaceInput);
        prior.preview.root.remove();
      }
    }

    var root = document.createElement('details');
    root.className = 'mission-provider';
    var summary = document.createElement('summary');
    summary.textContent = 'Provider override';
    root.appendChild(summary);
    root.open = normalize(opts.value) !== 'auto';
    var label = document.createElement('label');
    label.htmlFor = 'missionProvider';
    label.textContent = 'Provider';

    var select = document.createElement('select');
    select.id = 'missionProvider';
    select.name = 'provider';
    select.setAttribute('aria-describedby', 'missionProviderHelp');

    for (var i = 0; i < ORDER.length; i++) {
      var key = ORDER[i];
      var option = document.createElement('option');
      option.value = key;
      option.textContent = LABELS[key];
      select.appendChild(option);
    }

    var help = document.createElement('p');
    help.id = 'missionProviderHelp';
    help.className = 'muted';

    var current = normalize(opts.value);
    select.value = current;

    function setHelp(provider) {
      help.textContent = HELP[normalize(provider)];
    }

    setHelp(current);

    var userOnChange = typeof opts.onChange === 'function' ? opts.onChange : null;
    var preview = null;
    function setProvider(value) {
      var next = normalize(value);
      if (next === current) return false;
      current = next;
      select.value = next;
      setHelp(next);
      if (userOnChange) userOnChange(next);
      preview?.render(next);
      return true;
    }
    select.addEventListener('change', function () { setProvider(select.value); });

    root.appendChild(label);
    root.appendChild(select);
    root.appendChild(help);

    var goalLabel = form.querySelector('label[for="missionGoal"]');
    if (goalLabel) {
      form.insertBefore(root, goalLabel);
    } else {
      form.insertBefore(root, form.firstChild);
    }

    preview = mountPreview(form, setProvider, previewWasOpen);
    var onWorkspaceInput = function (event) {
      if (event.target === form || preview.workspaces.contains(event.target)) preview.render(current);
    };
    if (preview) {
      form.addEventListener('input', onWorkspaceInput);
      preview.render(current);
    }

    var api = Object.freeze({
      getValue: function () {
        return normalize(select.value);
      },
    });
    instances.set(form, { root: root, preview: preview, onWorkspaceInput: onWorkspaceInput });
    return api;
  }

  window.SunlessProviderPicker = Object.freeze({ mount: mount });
})();
