import { type Comfort, parseComfort } from '../core/comfort.ts';

const KEY = 'paintfall.comfort';
/** From when the game was called something else. Nobody should have to choose again. */
const OLD_KEY = 'whiteout.comfort';

/**
 * Shows the player's choice of comfort, tells `onChange` of it now and whenever it changes, and
 * remembers it. Browsers may keep nothing for a page, in which case it lasts until the page is closed.
 */
export function offerComfort(choices: HTMLElement, onChange: (comfort: Comfort) => void): void {
  const inputs = [...choices.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  const chosen = recall();
  for (const input of inputs) input.checked = input.value === chosen;
  onChange(chosen);
  choices.addEventListener('change', () => {
    const comfort = parseComfort(inputs.find((input) => input.checked)?.value);
    remember(comfort);
    onChange(comfort);
  });
}

function recall(): Comfort {
  try {
    return parseComfort(localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY));
  } catch {
    return 'off';
  }
}

function remember(comfort: Comfort): void {
  try {
    localStorage.setItem(KEY, comfort);
  } catch {
    // It still holds for this visit.
  }
}
