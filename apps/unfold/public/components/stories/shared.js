/**
 * The Component Story Format default export of a shared component's stories. The style guide at `#design` and the
 * workbench both draw from it.
 * @param {string} name What the group is called.
 * @param {object} options
 * @param {string} options.about When to use these components, in one or two sentences.
 * @param {string[]} options.uses The components the stories show, by their export name.
 * @param {(args: object) => string} [options.render]
 * @param {boolean} [options.page] Draws a story over the full width, as a whole screen.
 * @returns {object}
 */
export const meta = (name, { about, uses, render = args => args.draw(), page = false }) => ({
  title: `Components/${name}`,
  render,
  args: {},
  parameters: { layout: page ? 'fullscreen' : 'padded', frame: page ? 'page' : 'panel', about, uses },
});

let written = 0;

/** A story drawn from one expression. A module lists its exports by name, so a story keeps the place it was written in. */
export const story = draw => ({ args: { draw }, parameters: { place: ++written } });

/** Unfold's own words at the lengths they really have. */
export const words = Object.freeze({
  short: 'Fix the login redirect',
  usual: 'Show the delivery date on the order confirmation',
  long: 'Keep the reservation when a customer changes the pick-up location while the payment is still being processed',
  sentence: 'The reviewer found a missing test. The agent is writing it now.',
  repository: 'acme/storefront-checkout-service',
});
