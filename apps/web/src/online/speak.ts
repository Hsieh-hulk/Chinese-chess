/** Reads a phrase aloud where the browser can. */
export function speak(text: string): void {
  if (!('speechSynthesis' in window)) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'zh-TW';
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}
