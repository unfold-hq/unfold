import type { FilmChapterId } from '../src/data/film-chapters.ts';
import type { Stage } from './film-stage.ts';

/** What happens in each chapter. A label that Unfold no longer shows stops the film, and the check that walks it. */
export const FILM_ROUTE: Record<FilmChapterId, (stage: Stage) => Promise<void>> = {
  stories: async (stage) => {
    const { page } = stage;
    await stage.open('refine/rf-0000000de300');
    await page.getByRole('heading', { name: '1 of 3 stories are approved' }).waitFor();
    await stage.hold(1900);
    await stage.click(page.getByText('Visits: give to a technician').first());
    await stage.scrollTo(page.getByText('Visits: give to a technician').first(), 130);
    await stage.hold(2300);
    await stage.click(page.getByRole('button', { name: 'Approve', exact: true }).first());
    await page.getByRole('heading', { name: '2 of 3 stories are approved' }).waitFor();
    await stage.hold(1300);
  },
  agents: async (stage) => {
    const { page } = stage;
    await stage.open('agents/team');
    const own = page.getByRole('button', { name: 'Strong builder' }).first();
    await own.waitFor();
    await stage.hold(1500);
    await stage.click(own);
    await stage.click(page.getByRole('button', { name: 'Put Strong builder here' }).first());
    await stage.hold(1500);
    await stage.scrollTo(page.getByText('Review', { exact: true }).first(), 110);
    await stage.hold(2000);
  },
  run: async (stage) => {
    const { page } = stage;
    await stage.open('sessions');
    await stage.click(page.getByRole('button', { name: 'Run the demonstration' }));
    await page.getByText('Your review is next', { exact: true }).waitFor();
    await stage.hold(1500);
    await stage.scrollTo(page.getByRole('tablist').first(), 78);
    await stage.click(page.getByRole('tab', { name: /Changes/ }));
    await stage.hold(2000);
    await stage.click(page.getByRole('tab', { name: /Checks/ }));
    await stage.hold(1800);
  },
  correct: async (stage) => {
    const { page } = stage;
    await stage.open('work/102');
    await page.getByText('The agent runs the same command again and again').waitFor();
    await stage.hold(2000);
    await stage.click(page.getByRole('button', { name: 'Correct it' }).first());
    await stage.type(
      page.getByLabel('What should it do instead?'),
      'Stop running the whole suite. Only the invoice total is wrong.',
    );
    await stage.hold(500);
    await stage.point(page.getByRole('button', { name: 'Stop and correct' }));
    await stage.hold(900);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  },
  answer: async (stage) => {
    const { page } = stage;
    await stage.open('work/111');
    await stage.click(page.getByRole('button', { name: 'Answer', exact: true }).first());
    await stage.hold(1500);
    await stage.type(
      page.getByLabel('Your answer'),
      'The 2023 figures are fine. Say so in the text.',
    );
    await stage.hold(400);
    await stage.point(page.getByRole('button', { name: 'Send answer' }));
    await stage.hold(1100);
  },
  review: async (stage) => {
    const { page } = stage;
    await stage.open('work/105');
    await page
      .getByRole('heading', { name: 'Round half-cent totals consistently' })
      .first()
      .waitFor();
    await stage.hold(1300);
    await stage.scrollTo(page.getByRole('heading', { name: 'Is it good?' }), 90);
    await stage.hold(2300);
    stage.poster();
    await stage.scrollTo(page.getByRole('heading', { name: 'Look here first' }), 90);
    await stage.hold(2300);
    await stage.scrollTo(page.getByRole('heading', { name: 'Words and amounts that change' }), 90);
    await stage.hold(2000);
  },
  results: async (stage) => {
    const { page } = stage;
    await stage.open('agents/results');
    const measure = (name: string) => page.getByRole('button', { name, exact: true });
    await measure('Right first time').waitFor();
    await stage.hold(900);
    await stage.scrollTo(measure('Right first time'), 90);
    await stage.hold(1500);
    await stage.click(measure('Time'));
    await stage.hold(1500);
    await stage.click(measure('Cost'));
    await stage.hold(2000);
  },
};
