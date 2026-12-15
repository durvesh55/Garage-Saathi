import { addMonths, istDate } from '../../../shared/dates.js';

const CHOICES = [[3, '3 months'], [6, '6 months'], [12, '1 year']];

/** Quick ways to fill in a service date. */
export const MonthPresets = ({ onPick }) => (
  <div class="actions" role="group" aria-label="Service due in">
    {CHOICES.map(([months, label]) => (
      <button key={months} type="button" onClick={() => onPick(addMonths(istDate(), months))}>In {label}</button>
    ))}
  </div>
);
