const STORAGE_KEY = 'network-switching-quiz-state-v4';
const state = {
  questions: [], stages: [], stageIndex: 0, queue: [], current: 0,
  correct: 0, retry: 0, checked: false, selected: new Set(),
  status: new Map(), failedByStage: {},
  settings: { randomQuestions: true, randomAnswers: false, onlyWrong: false }
};
const el = id => document.getElementById(id);

// Builds an element without parsing HTML: text is always inserted as text.
function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (name === 'className') node.className = value;
    else if (name === 'text') node.textContent = value;
    else node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const THEME_KEY = 'quiz-theme';

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const dark = theme === 'dark';
  const button = el('theme-toggle');
  button.setAttribute('aria-pressed', String(dark));
  button.querySelector('.theme-toggle-icon').textContent = dark ? '☀' : '☾';
  button.querySelector('.theme-toggle-label').textContent = dark ? 'Světlý režim' : 'Tmavý režim';
}

function initTheme() {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  el('theme-toggle').onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch {}
    applyTheme(next);
  };
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', event => {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch {}
    if (!saved) applyTheme(event.matches ? 'dark' : 'light');
  });
}

initTheme();

async function start() {
  const [questionsResponse, chaptersResponse] = await Promise.all([
    fetch('questions.json'),
    fetch('chapters.json')
  ]);
  if (!questionsResponse.ok || !chaptersResponse.ok) throw new Error('Soubor s otázkami nebo kapitolami není dostupný.');
  state.questions = await questionsResponse.json();
  state.stages = await chaptersResponse.json();
  restoreState();
  buildStageTabs();
  bindControls();
  if (state.queue.length) renderQuestion(); else loadStage(0);
}

function bindControls() {
  el('restart-button').onclick = () => loadStage(state.stageIndex);
  el('chapter-menu-button').onclick = toggleChapterMenu;
  el('check-button').onclick = checkAnswer;
  el('skip-button').onclick = () => markRetry(true);
  el('overview-button').onclick = showOverview;
  el('close-overview-button').onclick = closeOverview;
  el('next-stage-button').onclick = () => loadStage(state.stageIndex + 1);
  el('retry-errors-button').onclick = retryErrors;
  ['random-questions', 'random-answers', 'only-wrong'].forEach(id => {
    const setting = id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    el(id).checked = state.settings[setting];
    el(id).onchange = () => {
      state.settings[setting] = el(id).checked;
      saveState();
      if (setting === 'randomAnswers') renderQuestion();
      else loadStage(state.stageIndex);
    };
  });
}

function toggleChapterMenu() {
  const button = el('chapter-menu-button');
  const menu = el('stage-tabs');
  const expanded = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!expanded));
  menu.hidden = expanded;
}

function buildStageTabs() {
  const chapters = [];
  state.stages.forEach((stage, index) => {
    const title = stage.category;
    const existing = chapters[chapters.length - 1];
    if (!existing || existing.title !== title) chapters.push({ title, modules: [] });
    chapters[chapters.length - 1].modules.push({ stage, index });
  });
  el('stage-tabs').replaceChildren(...chapters.map((chapter, chapterIndex) =>
    h('section', { className: 'chapter-group', 'data-chapter': chapterIndex },
      h('button', { className: 'chapter-toggle', type: 'button', 'aria-expanded': 'false' },
        h('span', { text: chapter.title }),
        h('small', { text: `${chapter.modules.length} částí` }),
        h('span', { className: 'chapter-chevron', 'aria-hidden': 'true', text: '⌄' })
      ),
      h('div', { className: 'module-list', hidden: true },
        chapter.modules.map(({ stage, index }) =>
          h('button', { className: `stage-tab${stage.review ? ' review-stage' : ''}`, 'data-stage': index, type: 'button' },
            stage.review ? 'Opakovací test' : `Část ${stage.part}`,
            h('br'),
            h('small', { text: `${stage.indexes.length} otázek` })
          )
        )
      )
    )
  ));
  document.querySelectorAll('.chapter-toggle').forEach(button => {
    button.onclick = () => toggleChapter(button.closest('.chapter-group'));
  });
  document.querySelectorAll('.stage-tab').forEach(button => button.onclick = () => loadStage(Number(button.dataset.stage)));
  expandChapterForStage(state.stageIndex);
  updateTabs();
}

function toggleChapter(chapter) {
  const button = chapter.querySelector('.chapter-toggle');
  const modules = chapter.querySelector('.module-list');
  const expanded = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!expanded));
  modules.hidden = expanded;
  chapter.classList.toggle('expanded', !expanded);
}

function expandChapterForStage(stageIndex) {
  const tab = document.querySelector(`.stage-tab[data-stage="${stageIndex}"]`);
  if (!tab) return;
  const chapter = tab.closest('.chapter-group');
  if (chapter && chapter.querySelector('.module-list').hidden) toggleChapter(chapter);
}

function shuffle(items) {
  for (let index = items.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [items[index], items[randomIndex]] = [items[randomIndex], items[index]];
  }
  return items;
}

function loadStage(index, customQueue = null) {
  if (index >= state.stages.length) index = 0;
  state.stageIndex = index;
  const stage = state.stages[index];
  let indexes = customQueue || [...stage.indexes];
  if (!customQueue && state.settings.onlyWrong) {
    const failed = state.failedByStage[index] || [];
    if (failed.length) indexes = failed;
  }
  state.queue = state.settings.randomQuestions ? shuffle([...indexes]) : [...indexes];
  state.current = 0; state.correct = 0; state.retry = 0; state.status = new Map();
  el('quiz-view').hidden = false; el('complete-view').hidden = true; el('overview-view').hidden = true;
  expandChapterForStage(index);
  updateTabs(); saveState(); renderQuestion();
}

function restoreState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || !Array.isArray(saved.queue) || saved.queue.length === 0) return;
    Object.assign(state.settings, saved.settings || {});
    state.stageIndex = saved.stageIndex || 0;
    state.queue = saved.queue; state.current = Math.min(saved.current || 0, state.queue.length - 1);
    state.correct = saved.correct || 0; state.retry = saved.retry || 0;
    state.failedByStage = saved.failedByStage || {};
    state.status = new Map(Object.entries(saved.status || {}));
  } catch { localStorage.removeItem(STORAGE_KEY); }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    stageIndex: state.stageIndex, queue: state.queue, current: state.current,
    correct: state.correct, retry: state.retry, failedByStage: state.failedByStage,
    status: Object.fromEntries(state.status), settings: state.settings
  }));
  el('save-status').textContent = 'Uloženo automaticky';
}

function updateTabs() { document.querySelectorAll('.stage-tab').forEach((tab, index) => tab.classList.toggle('active', index === state.stageIndex)); }
function currentQuestion() { return state.questions[state.queue[state.current]]; }

function renderQuestion() {
  const question = currentQuestion();
  if (!question) return finishStage();
  state.checked = false; state.selected = new Set();
  el('question-number').textContent = `Otázka ${question.number} (${question.chapterNumber}. z ${question.chapter})`;
      el('question-type').textContent = question.ordering ? 'Seřaďte kroky do správného pořadí' : question.matching ? 'Přiřaďte správné dvojice' : question.multi ? 'Více správných odpovědí' : question.special ? 'Původní obrazová otázka' : 'Jedna správná odpověď';
  el('question-text').textContent = question.text;
  el('question-media').replaceChildren(...(isSafeImagePath(question.image) ? [h('img', { src: question.image, alt: '' })] : []));
  const choices = (question.options || []).map((text, originalIndex) => ({ text, originalIndex }));
  if (state.settings.randomAnswers) shuffle(choices);
  const matches = (question.matching || []).map((text, originalIndex) => ({ text, originalIndex }));
  if (state.settings.randomAnswers) shuffle(matches);
  const form = el('answer-form');
  form.replaceChildren(...renderAnswers(question, choices, matches));
  form.querySelectorAll('input').forEach(input => input.onchange = () => {
    if (question.multi) input.checked ? state.selected.add(Number(input.value)) : state.selected.delete(Number(input.value));
    else state.selected = new Set([Number(input.value)]);
    input.closest('label').classList.toggle('selected', input.checked);
  });
  form.querySelectorAll('select').forEach(select => select.onchange = () => select.closest('label').classList.remove('selected'));
  el('feedback').textContent = ''; el('feedback').className = 'feedback';
  el('explanation').textContent = ''; el('explanation').hidden = true;
  el('check-button').textContent = 'Zkontrolovat';
  el('correct-count').textContent = state.correct; el('retry-count').textContent = state.retry; updateProgress();
}

// Only allow local relative image paths (no javascript:, data:, or external hosts).
function isSafeImagePath(path) {
  return typeof path === 'string' && /^images\/[\w./-]+\.(svg|png|jpe?g|gif|webp)$/i.test(path) && !path.includes('..');
}

function renderAnswers(question, choices, matches) {
  if (question.ordering) {
    return choices.map(choice =>
      h('label', { className: 'answer-option ordering-option', 'data-index': choice.originalIndex },
        h('span', { text: choice.text }),
        h('select', { name: 'order', 'aria-label': 'Pořadí kroku' },
          h('option', { value: '', text: 'Pořadí' }),
          choices.map((_, index) => h('option', { value: index + 1, text: index + 1 }))
        )
      )
    );
  }
  if (question.matching) {
    return choices.map(choice =>
      h('label', { className: 'answer-option matching-option', 'data-index': choice.originalIndex },
        h('span', { text: choice.text }),
        h('select', { name: 'match', 'aria-label': 'Přiřazená odpověď' },
          h('option', { value: '', text: 'Vyberte odpověď' }),
          matches.map(match => h('option', { value: match.originalIndex, text: match.text }))
        )
      )
    );
  }
  if (choices.length) {
    return choices.map(choice =>
      h('label', { className: 'answer-option' },
        h('input', { type: question.multi ? 'checkbox' : 'radio', name: 'answer', value: choice.originalIndex }),
        h('span', { text: choice.text })
      )
    );
  }
  return [h('div', { className: 'special-note', text: 'Tato otázka je v dodaném zdroji uvedena jako obrazová/řadicí otázka bez ABCD variant.' })];
}

function updateProgress() {
  const total = state.queue.length;
  el('stage-label').textContent = `${state.stages[state.stageIndex].title} (${state.stageIndex + 1} z ${state.stages.length})`;
  el('progress-label').textContent = `${state.current} / ${total}`;
  el('progress-bar').style.width = `${state.current / total * 100}%`;
}

function checkAnswer() {
  if (state.checked) return nextQuestion();
  const question = currentQuestion();
  if (question.special) return markRetry(false);
  if (question.ordering) return checkOrderingAnswer(question);
  if (question.matching) return checkMatchingAnswer(question);
  const correct = state.selected.size === question.correct.length && question.correct.every(answer => state.selected.has(answer));
  el('answer-form').querySelectorAll('.answer-option').forEach(label => {
    const index = Number(label.querySelector('input').value);
    if (question.correct.includes(index)) label.classList.add('correct');
    else if (state.selected.has(index)) label.classList.add('incorrect');
  });
  if (correct) {
    state.checked = true; state.correct++; state.status.set(String(question.number), 'done');
    state.failedByStage[state.stageIndex] = (state.failedByStage[state.stageIndex] || []).filter(index => index !== state.queue[state.current]);
    el('feedback').textContent = 'Správně.'; el('feedback').className = 'feedback success';
    showExplanation(question);
    el('check-button').textContent = 'Další otázka';
  } else markRetry(false);
  el('correct-count').textContent = state.correct; el('retry-count').textContent = state.retry; saveState();
}

function checkOrderingAnswer(question) {
  const labels = [...el('answer-form').querySelectorAll('.ordering-option')];
  const values = labels.map(label => Number(label.querySelector('select').value) - 1);
  const complete = values.every(value => value >= 0) && new Set(values).size === question.options.length;
  const correct = complete && labels.every(label => Number(label.querySelector('select').value) - 1 === Number(label.dataset.index));
  labels.forEach(label => label.classList.add(correct || Number(label.querySelector('select').value) - 1 === Number(label.dataset.index) ? 'correct' : 'incorrect'));
  if (correct) {
    state.checked = true;
    state.correct++;
    state.status.set(String(question.number), 'done');
    el('feedback').textContent = 'Správně. Pořadí kroků sedí.';
    el('feedback').className = 'feedback success';
    showExplanation(question);
    el('check-button').textContent = 'Další otázka';
  } else {
    markRetry(false);
    el('feedback').textContent = complete ? 'Špatně. Správné pořadí je označeno zeleně.' : 'Vyberte každé pořadí právě jednou. Správné pořadí je označeno zeleně.';
  }
  el('correct-count').textContent = state.correct;
  el('retry-count').textContent = state.retry;
  saveState();
}

function checkMatchingAnswer(question) {
  const labels = [...el('answer-form').querySelectorAll('.matching-option')];
  const selectedValues = labels.map(label => label.querySelector('select').value);
  const complete = selectedValues.every(value => value !== '') &&
    new Set(selectedValues).size === question.options.length;
  const correct = complete && labels.every((label, index) =>
    Number(selectedValues[index]) === Number(label.dataset.index)
  );
  labels.forEach((label, index) => label.classList.add(
    correct || (selectedValues[index] !== '' &&
      Number(selectedValues[index]) === Number(label.dataset.index)) ? 'correct' : 'incorrect'
  ));
  if (correct) {
    state.checked = true;
    state.correct++;
    state.status.set(String(question.number), 'done');
    el('feedback').textContent = 'Správně. Všechny dvojice jsou přiřazené.';
    el('feedback').className = 'feedback success';
    showExplanation(question);
    el('check-button').textContent = 'Další otázka';
  } else {
    markRetry(false);
    el('feedback').textContent = complete ? 'Špatně. Správné přiřazení je označeno zeleně.' : 'Vyberte každou odpověď právě jednou. Správné přiřazení je označeno zeleně.';
  }
  el('correct-count').textContent = state.correct;
  el('retry-count').textContent = state.retry;
  saveState();
}

function markRetry(skipped) {
  if (state.checked) return;
  const question = currentQuestion(); state.retry++; state.status.set(String(question.number), 'retry');
  const failures = new Set(state.failedByStage[state.stageIndex] || []);
  failures.add(state.queue[state.current]); state.failedByStage[state.stageIndex] = [...failures];
  state.queue.push(state.queue[state.current]);
  el('feedback').textContent = skipped ? 'Otázka se vrátí později.' : 'Špatně. Správná odpověď je označena zeleně.';
  el('feedback').className = 'feedback warning'; el('check-button').textContent = 'Další otázka';
  if (!skipped) showExplanation(question);
  el('retry-count').textContent = state.retry; state.checked = true; saveState();
  if (skipped) setTimeout(nextQuestion, 650);
}

function showExplanation(question) {
  if (!question.explanation) return;
  el('explanation').textContent = question.explanation;
  el('explanation').hidden = false;
}

function nextQuestion() { if (state.current < state.queue.length - 1) { state.current++; saveState(); renderQuestion(); } else finishStage(); }
function finishStage() {
  el('quiz-view').hidden = true; el('complete-view').hidden = false;
  el('complete-summary').textContent = `Správně bez opakování: ${state.correct}. Opakování: ${state.retry}.`;
  el('next-stage-button').textContent = state.stageIndex === state.stages.length - 1 ? 'Začít znovu' : 'Pokračovat na další kapitolu';
  el('retry-errors-button').hidden = !(state.failedByStage[state.stageIndex] || []).length; saveState();
}
function retryErrors() { const failed = state.failedByStage[state.stageIndex] || []; if (failed.length) loadStage(state.stageIndex, failed); }
function showOverview() { el('quiz-view').hidden = true; el('complete-view').hidden = true; el('overview-view').hidden = false; el('overview-grid').replaceChildren(...state.queue.map(index => { const question = state.questions[index]; return h('button', { className: `overview-item ${state.status.get(String(question.number)) || ''}`.trim(), type: 'button', text: question.number }); })); }
function closeOverview() { el('overview-view').hidden = true; el('quiz-view').hidden = false; }
start().catch(error => { document.body.replaceChildren(h('main', { className: 'app-shell' }, h('h1', { text: 'Data se nepodařilo načíst.' }), h('p', { text: error.message }))); });
