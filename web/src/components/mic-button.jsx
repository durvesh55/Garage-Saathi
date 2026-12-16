import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './icons.jsx';
import { notify } from './ui.jsx';

const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
const LANGUAGES = [['hi-IN', 'हिंदी'], ['mr-IN', 'मराठी'], ['en-IN', 'English']];
const KEY = 'voice-language';

/**
 * Speak instead of typing. The browser turns speech into text (in Chrome this is done by
 * Google's service). Nothing shows on browsers that cannot do it.
 */
export function MicButton({ onText }) {
  const [listening, setListening] = useState(false);
  const [language, setLanguage] = useState(() => localStorage.getItem(KEY) ?? 'hi-IN');
  const session = useRef(null);
  useEffect(() => () => session.current?.abort(), []);
  if (!Recognition) return null;

  const start = () => {
    const recognition = new Recognition();
    recognition.lang = language;
    recognition.interimResults = false;
    recognition.onresult = (event) => onText([...event.results].map((r) => r[0].transcript).join(' ').trim());
    recognition.onerror = (event) => {
      if (event.error === 'aborted') return;
      notify(event.error === 'not-allowed' ? 'Allow the microphone to speak your note.' : 'Could not hear that. Try again.');
    };
    recognition.onend = () => setListening(false);
    session.current = recognition;
    recognition.start();
    setListening(true);
  };

  return (
    <div class="actions mic">
      <button type="button" aria-pressed={listening} onClick={() => (listening ? session.current.stop() : start())}>
        <Icon name="mic" />{listening ? 'Listening… tap to stop' : 'Speak'}
      </button>
      <select
        aria-label="Language you will speak" value={language}
        onChange={(e) => { setLanguage(e.currentTarget.value); localStorage.setItem(KEY, e.currentTarget.value); }}
      >
        {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
    </div>
  );
}

/** Adds spoken words after whatever is already typed. */
export const addWords = (before, words) => [before.trim(), words].filter(Boolean).join(', ').slice(0, 1000);
