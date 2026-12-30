interface SignupAnswer {
  ok?: boolean;
  error?: string;
}

/** The code of what is wrong with a typed address, or nothing when it can be sent. */
export const addressError = ({
  valid,
  valueMissing,
}: Pick<ValidityState, 'valid' | 'valueMissing'>): '' | 'missing_email' | 'invalid_email' => {
  if (valid) return '';
  return valueMissing ? 'missing_email' : 'invalid_email';
};

const concernsAddress = (code: string): boolean => code.endsWith('_email');

async function send(form: HTMLFormElement, extra: Record<string, string> = {}): Promise<string> {
  const body = new URLSearchParams();
  for (const [name, value] of new FormData(form))
    if (typeof value === 'string') body.append(name, value);
  for (const [name, value] of Object.entries(extra)) body.set(name, value);
  const response = await fetch(form.action, {
    method: 'POST',
    headers: { accept: 'application/json' },
    body,
  }).catch(() => undefined);
  if (!response) return 'network';
  const answer = (await response.json().catch(() => ({}))) as SignupAnswer;
  return response.ok && answer.ok ? '' : (answer.error ?? 'unavailable');
}

const HAS_A_CURSOR = '(hover: hover) and (pointer: fine)';

/** Puts the cursor in the address field for somebody who follows a link to the form, except on a touch screen, where the keyboard would cover the words. */
function takeAddressAtOnce(email: HTMLInputElement): void {
  if (!matchMedia(HAS_A_CURSOR).matches) return;
  const focus = () => requestAnimationFrame(() => email.focus({ preventScroll: true }));
  for (const link of document.querySelectorAll('a[href$="#signup"]'))
    link.addEventListener('click', focus);
  if (location.hash === '#signup') focus();
}

/** Submits sign-up forms with fetch, says under the field what is wrong with an address, confirms inline and then asks one question unless the page already asked it; the plain POST keeps working without it. */
export function enhanceSignupForms(): void {
  for (const form of document.querySelectorAll<HTMLFormElement>('form[data-signup]')) {
    const panel = form.parentElement;
    const done = panel?.querySelector<HTMLElement>('[data-signup-done]');
    const error = form.querySelector<HTMLElement>('[data-signup-error]');
    const email = form.querySelector<HTMLInputElement>('input[name="email"]');
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const label = form.querySelector<HTMLElement>('[data-signup-label]');
    const interests = panel?.querySelectorAll<HTMLButtonElement>('[data-interest]') ?? [];
    const poll = panel?.querySelector<HTMLElement>('[data-interests]');
    const interest = form.querySelector<HTMLInputElement>('input[name="interest"]');
    const saved = panel?.querySelector<HTMLElement>('[data-interest-saved]');
    const idle = label?.textContent ?? '';

    const words = (code: string) =>
      form.dataset[`error${code.charAt(0).toUpperCase()}${code.slice(1)}`] ??
      form.dataset['errorUnavailable'] ??
      '';

    const report = (code: string) => {
      if (error) {
        error.textContent = code ? words(code) : '';
        error.hidden = !code;
      }
      email?.removeAttribute('aria-invalid');
      if (!concernsAddress(code)) return;
      email?.setAttribute('aria-invalid', 'true');
      email?.focus();
    };

    form.noValidate = true;
    if (email) takeAddressAtOnce(email);
    email?.addEventListener('input', () => {
      if (email.hasAttribute('aria-invalid') && email.validity.valid) report('');
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (submit?.getAttribute('aria-busy') === 'true') return;
      const mistake = email ? addressError(email.validity) : '';
      report(mistake);
      if (mistake) return;
      submit?.setAttribute('aria-busy', 'true');
      if (label) label.textContent = form.dataset['sending'] ?? idle;
      void send(form).then((code) => {
        submit?.removeAttribute('aria-busy');
        if (label) label.textContent = idle;
        report(code);
        if (code) return;
        form.hidden = true;
        if (!done) return;
        if (poll) poll.hidden = interest?.value !== '';
        done.hidden = false;
        done.focus();
      });
    });

    for (const button of interests)
      button.addEventListener('click', () => {
        for (const other of interests)
          other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
        void send(form, { interest: button.dataset['interest'] ?? '' }).then((code) => {
          if (saved)
            saved.textContent = code ? words(code) : (form.dataset['interestThanks'] ?? '');
        });
      });
  }
}
