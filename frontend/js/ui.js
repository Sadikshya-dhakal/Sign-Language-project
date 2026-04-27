/**
 * ui.js — keyboard shortcuts only
 * Space = capture & predict
 */
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && document.activeElement.tagName !== 'INPUT') {
    e.preventDefault();
    const btn = document.getElementById('btn-capture');
    if (btn && !btn.disabled) btn.click();
  }
  if (e.code === 'Backspace' && document.activeElement.tagName !== 'INPUT') {
    e.preventDefault();
    document.getElementById('btn-delete')?.click();
  }
});