import { DEMO_STEPS, stepAt } from './demo-steps.mjs';

let index = -1;
const $ = (id) => document.getElementById(id);
function render() {
  const step = stepAt(index);
  $('back').disabled = index <= 0;
  $('next').textContent = index < 0 ? 'Start walkthrough' : index >= DEMO_STEPS.length - 1 ? 'Restart walkthrough' : 'Next simulated step';
  $('step-counter').textContent = index < 0 ? 'Ready' : `STEP ${index + 1} OF ${DEMO_STEPS.length}`;
  $('progress-fill').style.width = index < 0 ? '0%' : `${((index + 1) / DEMO_STEPS.length) * 100}%`;
  if (!step) {
    $('step-badge').textContent = 'SAFE PREVIEW';
    $('step-title').textContent = 'See the sequence before connecting anything';
    $('step-body').textContent = 'Start the offline walkthrough to see where the quote, exact allowance, tagged conversion, settlement check and separate payout fit.';
    $('result').hidden = true;
    return;
  }
  $('step-badge').textContent = step.badge;
  $('step-title').textContent = step.title;
  $('step-body').textContent = step.body;
  $('result').hidden = index !== DEMO_STEPS.length - 1;
  $('result').textContent = 'Walkthrough complete. This was an offline illustration only—no live price, firm quote, transaction, wallet approval or contest activity.';
}
$('next').addEventListener('click', () => {
  index = index >= DEMO_STEPS.length - 1 ? 0 : index + 1;
  render();
});
$('back').addEventListener('click', () => { if (index > 0) index -= 1; render(); });
render();
