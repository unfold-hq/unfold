---
title: What if nobody reads the diff any more?
description: Agents write more code than people can read. Four things we expect to change, and what would prove us wrong.
published: 2026-12-30
moment: review
---

In December we merged more than 600 pull requests in our two projects, and agents wrote almost all of them. Nobody reads that much code line by line. So what does a review become?

This is what we expect. It's an opinion, and we say where we've measured something.

## You watch the change before you read it

If a ticket asks for a button, you want to see the button work. Unfold can already show a film of a change, with a jump to each thing the ticket asks for and the screen before and after. The repository's own CI makes that film, so it shows what a browser saw and not what the agent says about it.

A film doesn't show that data gets deleted or that a page is open to everyone. You still need the code for that, but fewer lines of it. We'd read what touches money, access and the database, and every test that changed.

## Several agents build the same ticket

If one more attempt costs a few hours on a computer that is on anyway, you can have three agents build the same thing and pick one. Ploeg can do this with up to six.

We expect that picking is easier than reviewing. When two solutions differ, they show you a question that the ticket didn't answer. We haven't tested that yet.

## Agents see each other's unfinished work

Now every agent works on a branch of its own, and you find out at the end that two of them clash. In a small test an agent adapted as soon as it [saw the patch of the other one](/articles/two-agents-change-the-same-file), while a warning did nothing.

If that holds in large projects, two agents can agree on a file before either of them is done. It also has a downside: a mistake by one agent reaches the others sooner.

## The ticket gets the review

One of our agents had to add a line with the VAT to an invoice. It raised the total by 9% instead. A film of that change shows a neat invoice, and only someone who knows what was asked sees that the amount is wrong.

So we think the work moves to the front. You spend less time on how the code looks, and more on writing down when something is done and what has to stay the same.

## A person still says yes

Someone decides that a change goes in, and answers for it afterwards. We don't see that moving to a model soon. When the agent repaired that invoice, [the tests, the agent and a second agent all approved a mistake](/articles/review-an-ai-agents-pull-request).

## What would prove us wrong

- People approve every film and look at nothing else. Then the film is a rubber stamp.
- Changes that were read less need more repairs in the weeks after. Then we have to read more again.
- Three agents make the same mistake in the same ticket. Then there is nothing to pick, and with three times the same model that could well happen.

We'll write it down here when we know more.
