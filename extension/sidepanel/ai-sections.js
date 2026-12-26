import { PROVIDER_TYPES, baseUrlFor, originPattern } from '../lib/ai/providers.js';
import { errorMessage } from '../lib/ai/errors.js';
import { SECTION_CHECKS, CHECK_TITLES } from '../lib/ai/section-checks.js';
import { packetsFor, runSections } from '../lib/ai/sections-run.js';
import { chevron } from './render.js';

function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(label, className, onClick) {
  const element = el('button', label, className);
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}

// The card "AI section check". Runs only on click and says where the data goes.
// page: { title, lang, names, sections: [{ id, level, heading, text }] }, taken from the collector's data.
// Everything from the AI is shown as plain text (textContent), never as HTML.
export function createAiSections({ t, settings, client, page, onJump }) {
  const { sections } = page;
  const all = sections.map((_, index) => index);
  const results = new Map(); // section number -> result (lib/ai/sections-result.js)
  let providers = [];
  let controller = null;

  const root = el('details', undefined, 'check ai');
  root.dataset.check = 'ai';
  const head = el('summary');
  const dot = el('span', undefined, 'dot');
  dot.setAttribute('aria-hidden', 'true');
  head.append(dot, el('span', t('ui_aiTitle'), 'name'), chevron());

  const controls = el('div', undefined, 'ai-controls');
  const select = el('select', undefined, 'ai-provider');
  select.setAttribute('aria-label', t('ui_aiProvider'));
  const run = button(t('ui_aiRun'), 'ai-run', () => {
    results.clear();
    start(all);
  });
  const cancel = button(t('ui_cancel'), 'ai-cancel', () => controller?.abort());
  cancel.hidden = true;
  controls.append(select, run, cancel);
  const note = el('p', undefined, 'ai-note');
  const empty = el('div', undefined, 'ai-empty');
  const error = el('div', undefined, 'ai-error');
  error.hidden = true;
  error.setAttribute('role', 'status');
  const output = el('div', undefined, 'ai-results');
  const content = el('div', undefined, 'content');
  content.append(el('p', t('ui_aiIntro'), 'explain'), controls, note, empty, error, output);
  root.append(head, content);

  const selected = () => providers.find((provider) => provider.id === select.value) ?? null;

  function updateNote() {
    const provider = selected();
    if (!provider) {
      note.textContent = '';
      return;
    }
    const packets = packetsFor(page, all);
    note.textContent = t('ui_aiSendsTo', [String(packets.flat().length), String(packets.length), provider.name, provider.model || '–']);
  }

  async function refresh() {
    const previous = select.value;
    providers = await settings.listProviders();
    const defaultId = await settings.getDefaultId();
    select.replaceChildren(...providers.map((provider) => {
      const option = el('option', provider.name);
      option.value = provider.id;
      return option;
    }));
    const wanted = [previous, defaultId].find((id) => providers.some((provider) => provider.id === id));
    if (wanted) select.value = wanted;
    const none = providers.length === 0;
    controls.hidden = none;
    note.hidden = none;
    empty.hidden = !none;
    if (none) {
      empty.replaceChildren(el('p', t('ui_aiNoProvider')), button(t('ui_openSettings'), '', () => chrome.runtime.openOptionsPage()));
    }
    updateNote();
  }

  function setBusy(busy) {
    run.disabled = busy;
    select.disabled = busy;
    if (!busy) run.textContent = t('ui_aiRun');
    cancel.hidden = !busy;
  }

  // indices: the sections to send again once the problem is solved.
  function showError(failure, provider, indices) {
    error.replaceChildren(el('p', errorMessage(t, failure, provider)));
    if (failure.code === 'noPermission') {
      error.append(button(t('ui_aiAllow'), '', async () => {
        const granted = await chrome.permissions.request({ origins: [originPattern(baseUrlFor(provider))] }).catch(() => false);
        if (granted) start(indices);
      }));
    }
    if (failure.code === 'noKey' || failure.code === 'badKey') {
      const form = el('form', undefined, 'ai-key');
      const input = el('input');
      input.type = 'password';
      input.autocomplete = 'off';
      input.placeholder = t('ui_aiKeyPlaceholder');
      input.setAttribute('aria-label', t('ui_aiKeyPlaceholder'));
      const apply = el('button', t('ui_aiKeyApply'));
      apply.type = 'submit';
      form.append(input, apply);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const key = input.value.trim();
        if (!key) return;
        await settings.setKey(provider.id, key);
        start(indices);
      });
      error.append(form);
    }
    error.hidden = false;
  }

  function copyButton(text) {
    const copy = button(t('ui_aiCopy'), 'copy', async () => {
      await navigator.clipboard.writeText(text).catch(() => {});
      copy.textContent = t('ui_aiCopied');
      setTimeout(() => { copy.textContent = t('ui_aiCopy'); }, 1500);
    });
    return copy;
  }

  // Gaps like "[place]" stand out: the owner has to fill them in.
  function textWithGaps(text) {
    const box = el('p', undefined, 'proposal');
    box.append(...text.split(/(\[[^\]]+\])/).filter(Boolean).map((part) => el('span', part, part.startsWith('[') ? 'gap' : '')));
    return box;
  }

  function suggestionBox({ heading, text, unknownNumbers }) {
    const box = el('div', undefined, 'ai-suggestion');
    if (heading) {
      const line = textWithGaps(heading.text);
      line.prepend(el('span', `H${heading.level}`, 'lvl'));
      box.append(el('h4', t('ui_aiSuggestHeading')), line, copyButton(heading.text));
    }
    if (text) box.append(el('h4', t('ui_aiSuggestText')), textWithGaps(text), copyButton(text));
    if (unknownNumbers.length) box.append(el('p', t('ui_aiUnknownNumbers', [unknownNumbers.join(', ')]), 'ai-numbers'));
    return box;
  }

  function sectionBox(index) {
    const { id, level, heading } = sections[index];
    const result = results.get(index);
    const box = el('div', undefined, 'ai-section');
    const jump = button(undefined, 'ai-jump', () => onJump(id));
    if (level !== null) jump.append(el('span', `H${level}`, 'lvl'));
    jump.append(el('span', heading || t('ui_aiNoHeading'), 'text'));
    box.append(jump);
    if (!result) return box;

    if (result.problems.length) {
      box.classList.add('has-findings', result.problems.some(({ level: weight }) => weight === 'problem') ? 'has-problems' : 'has-tips');
      const list = el('ul');
      for (const { check, level: weight, quote, why, missing } of result.problems) {
        const item = el('li', undefined, weight);
        const title = t(CHECK_TITLES[check]);
        item.append(el('strong', weight === 'tip' ? t('ui_aiTip', [title]) : title));
        if (quote) item.append(el('q', quote));
        item.append(el('p', why));
        if (missing.length) item.append(el('p', t('ui_aiMissing', [missing.join(', ')]), 'missing'));
        list.append(item);
      }
      box.append(list);
    }
    if (result.suggestion) box.append(suggestionBox(result.suggestion));
    const open = SECTION_CHECKS.filter((check) => result.checks[check] === 'unchecked');
    if (open.length && open.length < SECTION_CHECKS.length) {
      box.append(el('p', t('ui_aiUncheckedPoints', [open.map((check) => t(CHECK_TITLES[check])).join(', ')]), 'explain'));
    }
    if (result.truncated) box.append(el('p', t('ui_aiShortened'), 'explain'));
    return box;
  }

  function group(className, title, indices, open) {
    const box = el('details', undefined, className);
    box.open = open;
    box.append(el('summary', title), ...indices.map(sectionBox));
    return box;
  }

  function render() {
    const hasOpen = (index) => SECTION_CHECKS.some((check) => results.get(index).checks[check] === 'unchecked');
    const done = all.filter((index) => results.has(index));
    const pending = all.filter((index) => !results.has(index));
    const findings = done.filter((index) => results.get(index).problems.length);
    const problems = findings.filter((index) => results.get(index).problems.some(({ level }) => level === 'problem'));
    const tips = findings.filter((index) => !problems.includes(index));
    const unanswered = done.filter(hasOpen);
    const unchecked = all.filter((index) => pending.includes(index) || (unanswered.includes(index) && !findings.includes(index)));
    const fine = done.filter((index) => !findings.includes(index) && !unanswered.includes(index));

    root.className = `check ai${problems.length ? ' status-problem' : tips.length ? ' status-hint' : ''}`;
    if (!done.length) {
      output.replaceChildren();
      return;
    }
    const allFine = !findings.length && !unchecked.length;
    if (allFine) root.classList.add('status-ok');

    const summary = el('div', undefined, 'ai-summary');
    const badge = (key, count, level) => count && summary.append(el('span', t(key, [String(count)]), `badge level-${level}`));
    badge('ui_aiSummaryProblems', problems.length, 'problem');
    badge('ui_aiSummaryTips', tips.length, 'hint');
    badge('ui_aiSummaryOk', fine.length, 'ok');
    badge('ui_aiSummaryUnchecked', unchecked.length, 'unavailable');
    const parts = [summary, el('p', t('ui_aiDisclaimer'), 'explain')];
    if (allFine) parts.push(el('p', t('ui_aiAllGood'), 'ai-allgood'));
    parts.push(...problems.map(sectionBox), ...tips.map(sectionBox));
    if (unchecked.length) parts.push(group('ai-group ai-unchecked', t('ui_aiSummaryUnchecked', [String(unchecked.length)]), unchecked, true));
    if (fine.length) parts.push(group('ai-group ai-ok', t('ui_aiSummaryOk', [String(fine.length)]), fine, false));
    if (!controller && unanswered.length) parts.push(button(t('ui_aiRetry', [String(unanswered.length)]), 'ai-retry', () => start(unanswered)));
    if (!controller && pending.length) parts.push(button(t('ui_aiMore', [String(pending.length)]), 'ai-more', () => start(pending)));
    output.replaceChildren(...parts);
  }

  async function start(indices) {
    const provider = selected();
    // The controller is set before the first await, so a double click cannot start two (paid) runs.
    if (!provider || controller) return;
    controller = new AbortController();
    const { signal } = controller;
    error.hidden = true;
    setBusy(true);
    render();
    // The seconds of the current packet, so a slow model does not look like a frozen panel.
    let progress = null; // { number, total, since }
    const showProgress = () => {
      if (!progress) return;
      const seconds = Math.floor((Date.now() - progress.since) / 1000);
      run.textContent = t('ui_aiRunning', [String(progress.number), String(progress.total), String(seconds)]);
    };
    const ticker = setInterval(showProgress, 1000);
    try {
      if (!(await chrome.permissions.contains({ origins: [originPattern(baseUrlFor(provider))] }))) {
        showError({ code: 'noPermission' }, provider, indices);
        return;
      }
      const key = await settings.getKey(provider.id);
      if (PROVIDER_TYPES[provider.type]?.needsKey && !key) {
        showError({ code: 'noKey' }, provider, indices);
        return;
      }
      const outcome = await runSections({
        client, provider, key, page, indices, signal,
        onProgress: (number, total) => {
          progress = { number, total, since: Date.now() };
          showProgress();
        },
        onResults: (part) => {
          for (const [index, result] of part) {
            // A failed repetition must not replace what is already known.
            const failed = Object.values(result.checks).every((value) => value === 'unchecked' || value === 'na');
            if (!failed || !results.has(index)) results.set(index, result);
          }
          render();
        },
      });
      if (outcome.error) showError(outcome.error, provider, indices.filter((index) => !results.has(index)));
    } catch (failure) {
      showError(failure ?? {}, provider, indices);
    } finally {
      clearInterval(ticker);
      controller = null;
      setBusy(false);
      render();
    }
  }

  select.addEventListener('change', updateNote);
  refresh();

  return {
    element: root,
    refresh,
    cancel: () => controller?.abort(),
    csvData: () => ({ sections, results }),
  };
}
