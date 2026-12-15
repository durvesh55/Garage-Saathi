import { useTheme } from '../lib/theme.js';
import { Icon } from './icons.jsx';

/** Switches between light and dark colours. */
export function ThemeButton() {
  const [theme, toggle] = useTheme();
  const label = theme === 'dark' ? 'Light colours' : 'Dark colours';
  return (
    <button class="plain theme-button" aria-label={label} title={label} onClick={toggle}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  );
}
