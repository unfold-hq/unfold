/**
 * The Component Story Format default export of a shared component's stories.
 * @param {string} name The group the component is listed under.
 * @param {(args: object) => string} render
 * @param {{ page?: boolean }} [options] `page` draws the story over the full width, as a whole screen.
 * @returns {object}
 */
export const meta = (name, render = args => args.draw(), { page = false } = {}) => ({
  title: `Components/${name}`,
  render,
  args: {},
  parameters: { layout: page ? 'fullscreen' : 'padded', frame: page ? 'page' : 'panel' },
});

/** A story drawn from one expression. */
export const story = draw => ({ args: { draw } });

/** Unfold's own words at the lengths they really have. */
export const words = Object.freeze({
  short: 'Fix the login redirect',
  usual: 'Show the delivery date on the order confirmation',
  long: 'Keep the reservation when a customer changes the pick-up location while the payment is still being processed',
  sentence: 'The reviewer found a missing test. The agent is writing it now.',
  repository: 'acme/storefront-checkout-service',
});
